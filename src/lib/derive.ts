import type { DayEntry, ISODate, Profile, Sleep } from '../types'

export const todayISO = (): ISODate => toISO(new Date())

export function toISO(d: Date): ISODate {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function shiftISO(date: ISODate, days: number): ISODate {
  const d = new Date(date + 'T12:00:00')
  d.setDate(d.getDate() + days)
  return toISO(d)
}

/**
 * De maandag van de week waar deze datum in valt. Weekdoelen lopen van maandag
 * tot en met zondag: op maandagochtend begin je weer op nul, in plaats van dat
 * de trainingen van vorige week meeschuiven in een venster van zeven dagen.
 */
export function weekStart(date: ISODate): ISODate {
  const d = new Date(date + 'T12:00:00')
  // getDay(): zondag = 0, dus zondag telt als de zevende dag van de vorige week.
  const offset = (d.getDay() + 6) % 7
  return shiftISO(date, -offset)
}

/** De dagen van de week (maandag t/m de datum zelf) waar deze dag in valt. */
export function weekDays(days: DayEntry[], date: ISODate): DayEntry[] {
  const start = weekStart(date)
  return days.filter((d) => d.date >= start && d.date <= date)
}

export function formatDate(date: ISODate): string {
  const d = new Date(date + 'T12:00:00')
  return d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
}

export function ageAt(profile: Profile, date: ISODate): number {
  const b = new Date(profile.birthDate + 'T12:00:00')
  const d = new Date(date + 'T12:00:00')
  let age = d.getFullYear() - b.getFullYear()
  const m = d.getMonth() - b.getMonth()
  if (m < 0 || (m === 0 && d.getDate() < b.getDate())) age--
  return age
}

/** Mifflin-St Jeor. Alleen bruikbaar als geslacht is ingevuld — anders null. */
export function estimatedBmr(profile: Profile, weightKg: number, date: ISODate): number | null {
  if (!profile.sex) return null
  const cm = profile.heightM * 100
  const age = ageAt(profile, date)
  const base = 10 * weightKg + 6.25 * cm - 5 * age
  return Math.round(profile.sex === 'male' ? base + 5 : base - 161)
}

/**
 * Zet een leeftijd terug om naar een geboortedatum, met behoud van dag en
 * maand. Zo blijft je leeftijd vanzelf kloppen zodra je jarig bent, in plaats
 * van te bevriezen op het getal dat je ooit invulde.
 */
export function birthDateForAge(current: ISODate, age: number): ISODate {
  const [, m, d] = current.split('-')
  const nu = new Date()
  const jarigGeweest =
    nu.getMonth() + 1 > Number(m) || (nu.getMonth() + 1 === Number(m) && nu.getDate() >= Number(d))
  const jaar = nu.getFullYear() - age - (jarigGeweest ? 0 : 1)
  return `${jaar}-${m}-${d}`
}

export const bmi = (profile: Profile, weightKg: number) =>
  weightKg / (profile.heightM * profile.heightM)

/** Calorieën van één regel: aantal × kcal per portie. */
export const mealKcal = (m: { qty?: number; kcal?: number }) => (m.kcal ?? 0) * (m.qty ?? 1)

export const intakeKcal = (day: DayEntry) =>
  day.meals.reduce((sum, m) => sum + mealKcal(m), 0)

/* ------------------------------- vocht ------------------------------- */

const getal = (t: string) => Number(t.replace(',', '.'))

/**
 * Het volume dat in een naam staat: "Bier (blik 330 ml)" geeft 330, "Cola
 * (fles 1,5 l)" geeft 1500, "33 cl" geeft 330. Geen volume in de naam geeft
 * undefined, en dat is bij eten ("Tosti (2 sneetjes)") precies de bedoeling.
 *
 * Dit gebeurt bij het rekenen en niet als migratie: zo tellen ook alle oude
 * dagen meteen mee, zonder dat er data wordt herschreven.
 */
export function volumeUitNaam(naam: string | undefined): number | undefined {
  if (!naam) return undefined
  const n = naam.normalize('NFC')
  // Eenheid moet los staan: "5 lagen" of "2 lekkere" is geen volume.
  const ml = n.match(/(\d+(?:[.,]\d+)?)\s*ml(?![a-z])/i)
  const cl = n.match(/(\d+(?:[.,]\d+)?)\s*cl(?![a-z])/i)
  const l = n.match(/(\d+(?:[.,]\d+)?)\s*(?:l|liter|liters|litre)(?![a-z])/i)
  const waarde = ml ? getal(ml[1]) : cl ? getal(cl[1]) * 10 : l ? getal(l[1]) * 1000 : NaN
  // Boven de vijf liter per portie is het geen drankje maar een tikfout.
  return waarde > 0 && waarde <= 5000 ? Math.round(waarde) : undefined
}

/** Volume per portie: een ingevuld volume wint altijd van de naam. */
export const volumePerPortie = (m: { name?: string; volumeMl?: number }) =>
  m.volumeMl != null && m.volumeMl > 0 ? m.volumeMl : volumeUitNaam(m.name)

/** Vocht van één regel: aantal × volume per portie, net als bij calorieën. */
export const mealVolume = (m: { name?: string; volumeMl?: number; qty?: number }) =>
  (volumePerPortie(m) ?? 0) * (m.qty ?? 1)

/* ------------------------------ alcohol ------------------------------ */

/**
 * Alcoholvrije varianten van een alcoholische drank. Die tellen gewoon als
 * vocht: "Bier 0.0" is geen bier in de zin van deze functie.
 */
const ALCOHOLVRIJ = /(?<!\d)0[.,]0(?!\d)|alcoholvrij|alcohol-?free|non-?alcoholic/i

/**
 * Woorden die een alcoholische drank aanduiden. `wijn` en `bier` mogen achter
 * een ander woord staan ("huiswijn", "witbier", "biertje"), maar er mag geen
 * ander woord achter komen: "wijnazijn" en "bierworst" zijn geen drankjes.
 * De rest moet als los woord beginnen, zodat "begin" geen gin is en
 * "garnalencocktail" geen cocktail.
 */
const ALCOHOL = new RegExp(
  [
    '(?:wijn|bier)(?:tje|tjes|en|s)?(?!\\p{L})',
    '(?<!\\p{L})(?:ros\u00e9|prosecco|champagne|cr\u00e9mant|sangria|gl\u00fchwein)',
    '(?<!\\p{L})(?:st[e\u00eb]lz|liefmans|hard (?:iced )?tea|hard seltzer)',
    '(?<!\\p{L})(?:whiske?y|rum|gin|vodka|tequila|jenever|cognac|baco|cava)(?!\\p{L})',
    '(?<!\\p{L})(?:cider|radler|likeur(?:tje)?|cocktail|aperol|spritz)',
  ].join('|'),
  'iu',
)

/**
 * Of een naam op een alcoholische drank wijst. Net als het volume gebeurt dit
 * bij het rekenen, zodat oude dagen meteen goed tellen.
 */
export function alcoholUitNaam(naam: string | undefined): boolean {
  if (!naam) return false
  const n = naam.normalize('NFC')
  if (ALCOHOLVRIJ.test(n)) return false
  return ALCOHOL.test(n)
}

/** Een ingevuld `alcohol` wint altijd van de naam, in beide richtingen. */
export const isAlcohol = (m: { name?: string; alcohol?: boolean }) =>
  m.alcohol != null ? m.alcohol : alcoholUitNaam(m.name)

/** Waar het oordeel vandaan komt, voor de uitleg bij Mijn items. */
export const alcoholBron = (m: { alcohol?: boolean }): 'zelf' | 'naam' =>
  m.alcohol != null ? 'zelf' : 'naam'

/**
 * Wat je deze dag als item dronk en als vocht telt (Red Bull, koffie met
 * volume), in ml. Alcohol valt erbuiten: dat drijft vocht af, en een glas
 * wijn levert netto vrijwel niets op.
 */
export const drankMl = (day: DayEntry) =>
  day.meals.reduce((sum, m) => sum + (isAlcohol(m) ? 0 : mealVolume(m)), 0)

/** Alcoholische drankjes van een dag, apart bijgehouden: ml en aantal. */
export function alcoholDrankjes(day: DayEntry): { ml: number; drankjes: number } {
  let ml = 0
  let drankjes = 0
  for (const m of day.meals) {
    if (!isAlcohol(m)) continue
    ml += mealVolume(m)
    drankjes += m.qty ?? 1
  }
  return { ml, drankjes }
}

/**
 * Was dit een alcoholdag? Het vinkje bij Context telt, maar een gelogd
 * alcoholisch drankje ook (zelfde afleiding als hierboven: `isAlcohol`, dus
 * "Bier 0.0" en "alcoholvrij" niet). Net als `voetbalDag` wordt dit afgeleid
 * en niet weggeschreven: dan tellen ook oude dagen mee waarop je een drankje
 * logde maar het vinkje vergat, en kunnen vinkje en drankjes elkaar niet
 * tegenspreken.
 *
 * Het vinkje blijft nodig voor dagen waarop je wel dronk maar het niet logde.
 */
export const alcoholDag = (day: DayEntry | undefined): boolean =>
  day != null && (day.context.alcohol === true || day.meals.some((m) => isAlcohol(m)))

/**
 * Het vocht van een dag: water uit de waterknoppen plus drankjes uit je items,
 * zonder alcohol. Dit is de enige plek waar vocht wordt opgeteld; trends,
 * inzichten en de samenvatting gebruiken allemaal deze functie.
 *
 * Een dag zonder water en zonder (alcoholvrije) drankjes is onbekend, geen 0 —
 * anders trekt elke lege dag het gemiddelde omlaag alsof je niets dronk.
 */
export function vochtMl(day: DayEntry): number | undefined {
  const drank = drankMl(day)
  if (day.waterMl == null && drank === 0) return undefined
  return (day.waterMl ?? 0) + drank
}

/** Eiwit telt net als calorieën per portie maal aantal. */
export const intakeProtein = (day: DayEntry) =>
  day.meals.reduce((sum, m) => sum + (m.proteinG ?? 0) * (m.qty ?? 1), 0)

export const burned = (day: DayEntry) => (day.restingKcal ?? 0) + (day.activeKcal ?? 0)

/**
 * Calorieën uit je zelf gelogde trainingen. Bewust NIET opgeteld bij `burned`:
 * je horloge rekent die inspanning al mee in je actieve calorieën, en twee keer
 * tellen maakt je balans onbruikbaar. Dit getal is er om mee te vergelijken —
 * of om over te nemen als je horloge niets heeft geleverd.
 */
export const workoutKcal = (day: DayEntry) =>
  day.workouts.reduce((sum, w) => sum + (w.kcal ?? 0), 0)

export const workoutMinutes = (day: DayEntry) =>
  day.workouts.reduce((sum, w) => sum + (w.minutes ?? 0), 0)

/**
 * Caloriebalans: verbrand − ingenomen. Negatief = tekort (afvallen).
 * Null zolang niet zowel verbranding als voeding bekend is — anders lieg je met een getal.
 */
export function balance(day: DayEntry): number | null {
  const out = burned(day)
  const inn = intakeKcal(day)
  if (out === 0 || inn === 0) return null
  return inn - out
}

/** Uren tussen de oude, met de hand ingevulde tijden Naar bed en Opgestaan, op de minuut. */
export function tijdInBed({ bedtime, wake }: Sleep): number | undefined {
  if (!bedtime || !wake) return undefined
  const [bh, bm] = bedtime.split(':').map(Number)
  const [wh, wm] = wake.split(':').map(Number)
  let mins = wh * 60 + wm - (bh * 60 + bm)
  if (mins <= 0) mins += 24 * 60
  return mins / 60
}

/**
 * Een vaste duur gaat voor op naar bed en opgestaan: de band meet echte
 * slaap, terwijl die twee tijden alleen zeggen hoe lang je in bed lag.
 */
export function sleepHours(day: DayEntry): number | undefined {
  if (day.sleep.hours != null) return day.sleep.hours
  const inBed = tijdInBed(day.sleep)
  return inBed == null ? undefined : Math.round(inBed * 10) / 10
}

/** De duur van deze nacht komt van de band (echte slaap), niet uit je tijden in bed. */
export const duurGemeten = (day: DayEntry): boolean =>
  day.sleep.source === 'band' && day.sleep.hours != null

/** Datum als 31-12-2026, voor in een lopende tekst. */
export const korteDatum = (date: ISODate) => date.split('-').reverse().join('-')

export type SlaapSoorten = {
  /** nachten met een door de band gemeten duur */
  band: DayEntry[]
  /** nachten met een andere duur: tijd in bed, of geïmporteerd */
  bed: DayEntry[]
  /** alleen gevuld als deze dagen beide soorten bevatten */
  overstap: string | null
}

/**
 * Splitst nachten in gemeten slaap en tijd in bed. Tijd in bed is altijd langer
 * dan echte slaap. Middel je ze door elkaar, dan lijkt je slaap te dalen op de
 * dag dat de band erbij kwam, terwijl er niets veranderde.
 */
export function slaapSoorten(days: DayEntry[]): SlaapSoorten {
  const metDuur = days.filter((d) => sleepHours(d) != null)
  const band = metDuur.filter(duurGemeten)
  const bed = metDuur.filter((d) => !duurGemeten(d))
  const gem = (ds: DayEntry[]) => nl(ds.reduce((s, d) => s + sleepHours(d)!, 0) / ds.length, 1)
  const n = (ds: DayEntry[]) => `${ds.length} ${ds.length === 1 ? 'nacht' : 'nachten'}`
  return {
    band,
    bed,
    overstap:
      band.length && bed.length
        ? `Eerste bandnacht: ${korteDatum(band[0].date)}. De band mat gemiddeld ${gem(band)} uur echte slaap (${n(band)}); ` +
          `de andere ${n(bed)} geven tijd in bed, gemiddeld ${gem(bed)} uur. Tijd in bed is altijd langer, ` +
          'dus dat verschil zegt niet dat je korter bent gaan slapen.'
        : null,
  }
}

/**
 * De nachten om een uitspraak over slaapduur op te baseren: altijd één soort.
 * Bandnachten zodra er genoeg zijn, anders de tijd in bed. Null als geen van
 * beide genoeg nachten heeft.
 */
export function slaapReeks(
  days: DayEntry[],
  minimaal: number,
): { nachten: DayEntry[]; gemeten: boolean; overstap: string | null } | null {
  const { band, bed, overstap } = slaapSoorten(days)
  if (band.length >= minimaal) return { nachten: band, gemeten: true, overstap }
  if (bed.length >= minimaal) return { nachten: bed, gemeten: false, overstap }
  return null
}

/**
 * Was dit een voetbaldag? Het vinkje in je context telt, maar een gelogde
 * wedstrijd of training ook — anders hangt het ervan af waar je het die dag
 * toevallig invulde.
 */
export const voetbalDag = (day: DayEntry | undefined): boolean =>
  day != null &&
  (day.context.football === true ||
    day.workouts.some((w) => w.type === 'zaalvoetbal' || w.type === 'training'))

/**
 * De dag ná zaalvoetbal, afgeleid uit gisteren. Bewust geen eigen vinkje: dat
 * zou je hetzelfde twee keer laten invullen, en bij een vergeten vinkje zouden
 * de twee elkaar tegenspreken. Dit is de dag waarop je vocht en glycogeen weer
 * aanvult — de terugslag na de dip.
 *
 * Sluit een voetbaldag níet uit. Speel je twee dagen achter elkaar, dan ben je
 * vandaag allebei: je vult nog aan van gisteren én je speelt vanavond weer. De
 * twee effecten werken dan tegen elkaar in en horen bij elkaar opgeteld te
 * worden, niet tegen elkaar weggestreept.
 */
export const naVoetbalDag = (days: DayEntry[], date: ISODate): boolean =>
  voetbalDag(days.find((d) => d.date === shiftISO(date, -1)))

/**
 * Aaneengesloten vakantieblokken, oudste eerst. Een vakantie is geen losse dag
 * maar een periode: pas als je weet waar hij begon en eindigde kun je zeggen
 * wat de weegschaal erna eigenlijk laat zien.
 *
 * Losse dagen ertussen die niet zijn aangevinkt breken het blok niet, zolang
 * het gat klein is — je vergeet op vakantie nu eenmaal een vinkje, en daar mag
 * een reis niet in tweeën door vallen.
 */
export function vakantieBlokken(days: DayEntry[]): { van: ISODate; tot: ISODate; dagen: number }[] {
  const vakantie = days.filter((d) => d.context.holiday === true).map((d) => d.date).sort()
  const blokken: { van: ISODate; tot: ISODate; dagen: number }[] = []
  for (const datum of vakantie) {
    const laatste = blokken[blokken.length - 1]
    const gat =
      laatste == null
        ? Infinity
        : (new Date(datum + 'T12:00:00').getTime() -
            new Date(laatste.tot + 'T12:00:00').getTime()) /
          86_400_000
    if (gat <= 2) laatste.tot = datum
    else blokken.push({ van: datum, tot: datum, dagen: 0 })
  }
  return blokken.map((b) => ({
    ...b,
    dagen:
      (new Date(b.tot + 'T12:00:00').getTime() - new Date(b.van + 'T12:00:00').getTime()) /
        86_400_000 +
      1,
  }))
}

/** Alleen nuchtere ochtendwegingen tellen mee — avondwegingen vervuilen de trend. */
export const weighIns = (days: DayEntry[]) =>
  days.filter((d) => d.body.weightKg != null && d.body.fasted !== false)

/** 7-daags voortschrijdend gemiddelde over de beschikbare wegingen. */
export function weightTrend(days: DayEntry[]): { date: ISODate; value: number }[] {
  const points = weighIns(days).map((d) => ({ date: d.date, weight: d.body.weightKg! }))
  return points.map((p, i) => {
    const window = points.slice(Math.max(0, i - 6), i + 1)
    const avg = window.reduce((s, w) => s + w.weight, 0) / window.length
    return { date: p.date, value: Math.round(avg * 100) / 100 }
  })
}

export function trendDelta(days: DayEntry[], span = 7): number | null {
  const t = weightTrend(days)
  if (t.length < 2) return null
  const last = t[t.length - 1]
  const prev = t[Math.max(0, t.length - 1 - span)]
  if (last.date === prev.date) return null
  return Math.round((last.value - prev.value) * 100) / 100
}

/** Verschil met de vorige weging (dagcontrast) — ruis, maar wel wat je op de weegschaal ziet. */
export function dayDelta(days: DayEntry[], date: ISODate): number | null {
  const points = weighIns(days)
  const idx = points.findIndex((d) => d.date === date)
  if (idx < 1) return null
  return Math.round((points[idx].body.weightKg! - points[idx - 1].body.weightKg!) * 100) / 100
}

/** Nederlandse notatie: komma als decimaalteken. */
export const nl = (n: number, digits = 1) =>
  n.toLocaleString('nl-NL', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export const fmt = (n: number | null | undefined, digits = 0, unit = '') =>
  n == null || Number.isNaN(n) ? '—' : `${nl(n, digits)}${unit ? ' ' + unit : ''}`

export const signed = (n: number | null | undefined, digits = 1, unit = '') =>
  n == null ? '—' : `${n > 0 ? '+' : ''}${nl(n, digits)}${unit ? ' ' + unit : ''}`

/**
 * Een typefout in je gewicht (787 in plaats van 78,7) verpest je trend en je
 * voorgestelde caloriedoel, en valt niet meteen op. Dit waarschuwt zonder tegen
 * te houden — soms klopt een grote sprong gewoon.
 */
export function weightWarning(
  days: DayEntry[],
  date: ISODate,
  weightKg: number | undefined,
): string | null {
  if (weightKg == null) return null
  if (weightKg < 30 || weightKg > 300) {
    return 'Dat lijkt geen gewicht in kilo\'s. Controleer of je de komma goed hebt gezet.'
  }

  const eerder = weighIns(days).filter((d) => d.date < date)
  const vorige = eerder[eerder.length - 1]
  if (!vorige?.body.weightKg) return null

  const verschil = weightKg - vorige.body.weightKg
  const dagen = Math.max(
    1,
    Math.round(
      (new Date(date + 'T12:00:00').getTime() -
        new Date(vorige.date + 'T12:00:00').getTime()) /
        86_400_000,
    ),
  )
  // Ruim twee kilo per dag verschil is fysiologisch vrijwel onmogelijk.
  if (Math.abs(verschil) > 2 * dagen) {
    return `${signed(verschil, 1, 'kg')} ten opzichte van je vorige weging (${nl(
      vorige.body.weightKg,
      1,
    )} kg op ${vorige.date}). Klopt dat, of staat de komma verkeerd?`
  }
  return null
}

/** Minuten sinds middernacht; 'HH:MM' -> getal, ongeldig -> null. */
export function minutesOfDay(time: string | undefined): number | null {
  if (!time) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!m) return null
  const u = Number(m[1])
  const min = Number(m[2])
  return u > 23 || min > 59 ? null : u * 60 + min
}

export type Dagdeel = 'ochtend' | 'middag' | 'avond'

export const DAGDEEL_LABELS: Record<Dagdeel, string> = {
  ochtend: 'Ochtend',
  middag: 'Middag',
  avond: 'Avond',
}

/**
 * Het dagdeel volgt uit het tijdstip dat je al invult — een apart labelveld zou
 * je hetzelfde twee keer laten opgeven. Zonder tijd is er dus ook geen dagdeel.
 *
 * De avond loopt door tot vier uur 's nachts: een biertje om half een hoort bij
 * de avond ervoor, niet bij de ochtend erna.
 */
export function dagdeel(time: string | undefined): Dagdeel | null {
  const m = minutesOfDay(time)
  if (m == null) return null
  if (m >= 4 * 60 && m < 12 * 60) return 'ochtend'
  if (m < 17 * 60 + 30 && m >= 12 * 60) return 'middag'
  return 'avond'
}

/** Het laatste tijdstip waarop je die dag iets at of dronk. */
export function lastMealMinutes(day: DayEntry): number | null {
  const tijden = day.meals.map((m) => minutesOfDay(m.time)).filter((x): x is number => x != null)
  return tijden.length ? Math.max(...tijden) : null
}

export const nowTime = () => {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * Alles wat uit je weegschaalgegevens af te leiden is. Een percentage en de
 * bijbehorende massa zijn twee kanten van dezelfde meting, dus als je er één
 * invult kennen we de ander ook — zo hoef je alleen over te typen wat Fitdays
 * je toont.
 */
export function derivedBody(body: DayEntry['body'], profile: Profile) {
  const w = body.weightKg
  if (w == null || w <= 0) return null

  const paar = (pct: number | undefined, kg: number | undefined) => ({
    pct: pct ?? (kg != null ? (kg / w) * 100 : undefined),
    kg: kg ?? (pct != null ? (w * pct) / 100 : undefined),
    afgeleid: pct == null || kg == null,
  })

  const vet = paar(body.bodyFatPct, body.fatMassKg)
  const vocht = paar(body.waterPct, body.waterMassKg)
  const eiwit = paar(body.proteinPct, undefined)

  const vetvrij = vet.kg != null ? w - vet.kg : undefined
  // Vetvrije massa afgezet tegen je lengte, net als BMI maar dan zonder het vet
  // mee te tellen. Dit is het getal dat laat zien of je spiermassa vasthoudt.
  const ffmi = vetvrij != null ? vetvrij / (profile.heightM * profile.heightM) : undefined

  return { vet, vocht, eiwit, vetvrij, ffmi, bmi: bmi(profile, w) }
}

/* --------------------------- welke dagen tellen mee --------------------------- */

/** Een dag waarop jij zelf iets hebt bijgehouden, los van een import. */
export const zelfGelogd = (d: DayEntry) =>
  d.meals.length > 0 ||
  d.workouts.length > 0 ||
  d.waterMl != null ||
  d.restingKcal != null ||
  d.sleep.bedtime != null ||
  d.sleep.hours != null ||
  d.sleep.score != null

/**
 * De periode waarin je daadwerkelijk logt, gerekend vanaf de eerste dag dat je
 * zelf iets invulde.
 *
 * Een geïmporteerde weeggeschiedenis is prima data voor je gewichtstrend, maar
 * zegt niets over hoe compleet je bijhoudt. Zonder dit onderscheid rekt elke
 * noemer op tot honderden dagen en wordt "0% volledig gelogd" het antwoord.
 */
export function logPeriode(days: DayEntry[]): DayEntry[] {
  const eerste = days.find(zelfGelogd)
  return eerste ? days.filter((d) => d.date >= eerste.date) : []
}

/** Weken tussen de eerste en laatste dag, minimaal één. */
export function wekenSpan(days: DayEntry[]): number {
  if (days.length < 2) return 1
  const eerste = new Date(days[0].date + 'T12:00:00').getTime()
  const laatste = new Date(days[days.length - 1].date + 'T12:00:00').getTime()
  return Math.max((laatste - eerste) / 86_400_000 / 7, 1)
}

/**
 * De dagen binnen de laatste n kalenderdagen, geteld vanaf je laatste dag —
 * niet de laatste n records. Bij een lijst met gaten scheelt dat sterk.
 */
export function laatsteDagen<T extends { date: ISODate }>(rijen: T[], n: number): T[] {
  if (rijen.length === 0) return []
  const eind = new Date(rijen[rijen.length - 1].date + 'T12:00:00').getTime()
  const grens = eind - n * 86_400_000
  return rijen.filter((r) => new Date(r.date + 'T12:00:00').getTime() >= grens)
}

/**
 * De dagen die je hebt afgesloten. Vandaag telt niet mee in gemiddelden over
 * calorieen, water of beweging: die vul je gedurende de dag aan, dus om drie
 * uur 's middags staat er per definitie nog geen hele dag -- en een half
 * dagverbruik in een gemiddelde trekt dat gemiddelde omlaag alsof je die dag
 * echt minder verbruikte.
 *
 * Wegingen zijn de uitzondering en gaan hier niet doorheen: die zijn 's
 * ochtends al af.
 */
export const afgeslotenDagen = (days: DayEntry[], vandaag: ISODate = todayISO()) =>
  days.filter((d) => d.date < vandaag)

/**
 * Ondergrens waaronder een rustverbranding geen hele dag kan zijn. Wie
 * gedurende de dag bijwerkt, leest halverwege een deel af -- dat cijfer is
 * juist op dat moment, maar het is geen dagtotaal.
 */
export const heleDagVerbranding = (day: DayEntry, bmr: number | null) =>
  (day.restingKcal ?? 0) >= (bmr ? bmr * 0.7 : 800)

/**
 * Zaterdag of zondag, voor de dag die je bekijkt. Net als weekStart om 12:00
 * lokale tijd geparsed: new Date('YYYY-MM-DD') is UTC middernacht en valt ten
 * westen van Greenwich op de vorige dag.
 */
export function weekendDag(date: ISODate): boolean {
  const g = new Date(date + 'T12:00:00').getDay()
  return g === 0 || g === 6
}
