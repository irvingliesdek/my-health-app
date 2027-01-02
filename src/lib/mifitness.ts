/**
 * Herkent een nacht uit Mi Fitness (Sleep > D) in tekst die met Live Text van
 * iOS uit een screenshot is gekopieerd.
 *
 * Anders dan bij Fitdays staat hier de WAARDE BOVEN het label, en heeft bijna
 * elke waarde een eigen vorm: een duur, een kloktijd, een percentage, een aantal
 * keer. Daarom:
 *
 * 1. Waarden komen in een wachtlijst. Een label pakt een waarde van zijn eigen
 *    soort die erboven stond. Dat klopt per kaartje (waarde, badge, label) en
 *    per rij (drie waarden, badges, drie labels).
 * 2. Alles vóór de kop (Sleep, datum, D W M) is de statusbalk. Daar staan een
 *    klok en een batterijpercentage, en die mogen nooit een waarde worden.
 * 3. Labels tellen alleen op een regel die verder vrijwel leeg is. In de vrije
 *    tekst ("Only 6hrs 25m of sleep ...") staan dezelfde woorden en getallen.
 * 4. Passen er twee waarden, of klopt een waarde niet met de rest, dan blijft
 *    het veld leeg met een melding. Er wordt niets uitgerekend of gegokt.
 */
import type { ISODate, Sleep } from '../types'
import { naPlakken, type NaPlakken } from './plakken'

export type BandVeld = 'hours' | 'asleep' | 'wake' | 'score' | 'deepPct' | 'awakenings'
export type BandWaarden = Partial<Pick<Sleep, BandVeld>>

export const BAND_VELDEN: { veld: BandVeld; naam: string }[] = [
  { veld: 'hours', naam: 'Slaapduur' },
  { veld: 'asleep', naam: 'In slaap gevallen' },
  { veld: 'wake', naam: 'Opgestaan' },
  { veld: 'score', naam: 'Slaapscore' },
  { veld: 'deepPct', naam: 'Diepe slaap' },
  { veld: 'awakenings', naam: 'Wakker' },
]
export const bandVeldNaam = (v: BandVeld) => BAND_VELDEN.find((f) => f.veld === v)!.naam

export type BandUitslag = {
  waarden: BandWaarden
  /** de datum die in de tekst staat */
  datum?: ISODate
  nietGevonden: BandVeld[]
  /** alleen bij velden die leeg bleven; nooit bij een ingevuld veld */
  waarschuwingen: BandWaarschuwing[]
}
export type BandWaarschuwing = { veld: BandVeld; tekst: string }

/** 6,41667 → "6 uur 25 min" */
export function duurTekst(uren: number): string {
  const min = Math.round(uren * 60)
  const u = Math.floor(min / 60)
  const m = min % 60
  return [u ? `${u} uur` : '', m || !u ? `${m} min` : ''].filter(Boolean).join(' ')
}

export function bandWaardeTekst(v: BandVeld, w: BandWaarden): string {
  if (v === 'hours') return duurTekst(w.hours!)
  if (v === 'deepPct') return `${String(w.deepPct).replace('.', ',')}%`
  if (v === 'awakenings') return `${w.awakenings} keer`
  if (v === 'score') return `${w.score} van 100`
  return w[v]!
}

type Soort = 'duur' | 'klok' | 'pct' | 'keer'
type LabelSoort = 'time' | 'asleep' | 'deep' | 'efficiency' | 'wakeups' | 'wake'
type Token = { op: number; eind: number } & (
  | { t: 'waarde'; soort: Soort; waarde: number }
  | { t: 'bereik'; van: number; tot: number }
  | { t: 'label'; label: LabelSoort }
)

const kaal = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/\ufeff/g, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ \t]+/g, ' ')

const leeg = (m: string) => m.replace(/[^\n]/g, ' ')

const UUR = '(?:hours?|hrs?|h|uren|uur|u)'
const MIN = '(?:minutes?|minuten|mins?|m)'
const DUUR = new RegExp(
  `(?<![\\d.,:])(?:(\\d{1,2}) ?${UUR}\\b\\.?(?:\\s*(\\d{1,2})\\s*${MIN}\\b)?|(\\d{1,3})\\s*(?:minutes?|minuten|mins?)\\b)`,
  'g',
)
const KLOK = '(\\d{1,2}):(\\d{2})(?!\\d|:)(?: ?([ap])\\.?m\\b)?'
const BEREIK = new RegExp(`(?<![\\d:])${KLOK} ?(?:-|–|—|~|→|to|tot) ?${KLOK}`, 'g')
const LOSSE_KLOK = new RegExp(`(?<![\\d:])${KLOK}`, 'g')
const PCT = /(?<![\d.,])(\d{1,3}(?:[.,]\d+)?) ?%/g
const KEER = /(?<![\d.,:])(\d{1,3}) ?(?:reps?|times?|keer|maal|x)\b/g

/** Volgorde telt: de langste en meest precieze naam eerst. */
const LABELS: [LabelSoort, RegExp][] = [
  ['efficiency', /\bsleep effic[a-z]*|\bslaapeffic[a-z]*/g],
  ['deep', /\bdeep sleep\b|\bdiepe slaap\b/g],
  ['asleep', /\bfell asleep\b|\bin slaap gevallen\b|\bingeslapen\b/g],
  ['wake', /\bwake[- ]?up time\b|\bwoke up\b|\bgot up\b|\bopgestaan\b|\bopstaantijd\b/g],
  ['wakeups', /\bwake[- ]?ups?\b|\bawakenings?\b|\b(?:aantal )?keer wakker\b|\bwakker geworden\b/g],
  ['time', /\bsleep time\b|\btime\b|\bslaaptijd\b|\bslaapduur\b|\btijd\b/g],
]

function minuten(u: string, m: string, ap: string | undefined): number | null {
  let uur = Number(u)
  const min = Number(m)
  if (ap) {
    if (uur < 1 || uur > 12) return null
    uur = (uur % 12) + (ap === 'p' ? 12 : 0)
  }
  return uur > 23 || min > 59 ? null : uur * 60 + min
}
const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/**
 * De Engelse app schrijft MM/DD/YYYY. Kan dat niet (eerste getal boven de 12) of
 * staan er streepjes of punten, dan is het DD-MM-YYYY.
 */
function leesDatum(tekst: string): { iso: ISODate; op: number; eind: number } | null {
  for (const m of tekst.matchAll(/(?<!\d)(\d{1,4})([-/.])(\d{1,2})\2(\d{4}|\d{1,2})(?!\d)/g)) {
    let j: number, mnd: number, d: number
    if (m[1].length === 4) [j, mnd, d] = [m[1], m[3], m[4]].map(Number)
    else if (m[4].length === 4 && m[1].length <= 2) {
      j = Number(m[4])
      const a = Number(m[1])
      const b = Number(m[3])
      ;[mnd, d] = m[2] === '/' && a <= 12 ? [a, b] : [b, a]
    } else continue
    const dt = new Date(Date.UTC(j, mnd - 1, d))
    if (dt.getUTCFullYear() !== j || dt.getUTCMonth() !== mnd - 1 || dt.getUTCDate() !== d) continue
    return { iso: dt.toISOString().slice(0, 10), op: m.index!, eind: m.index! + m[0].length }
  }
  return null
}

/** Woorden die naast de score op dezelfde regel mogen staan. */
const BIJ_SCORE = new Set([
  'good', 'fair', 'poor', 'bad', 'excellent', 'great', 'average', 'normal', 'okay', 'ok', 'score', 'sleep',
  'points', 'point', 'pts', 'goed', 'matig', 'slecht', 'uitstekend', 'redelijk', 'gemiddeld', 'normaal',
  'punten', 'slaapscore',
])

export function parseMiFitness(invoer: string): BandUitslag {
  const waarden: BandWaarden = {}
  const waarschuwingen: BandWaarschuwing[] = []
  const twijfel = (veld: BandVeld, tekst: string) => {
    if (!waarschuwingen.some((w) => w.tekst === tekst)) waarschuwingen.push({ veld, tekst })
  }
  // Twijfel over opgestaan wordt pas onderaan gewogen: een andere plek op het
  // scherm (de grafiek) kan uitsluitsel geven. `opties` zijn de tijden waar het
  // tussen ging.
  const wakeTwijfel: { tekst: string; opties: number[] }[] = []

  // ---------- opschonen; posities blijven gelijk, zodat volgorde telt ----------
  let s = kaal(invoer)
  const datum = leesDatum(s)
  if (datum) s = s.slice(0, datum.op) + leeg(s.slice(datum.op, datum.eind)) + s.slice(datum.eind)
  // Andere datums (bijvoorbeeld onder de grafiek) zijn nooit een waarde.
  s = s.replace(/(?<!\d)\d{1,4}([-/.])\d{1,2}\1\d{1,4}(?!\d)/g, leeg)
  // "Higher than 61% of peers": weg voordat het een diepe slaap of score lijkt.
  let peersEind = -1
  s = s.replace(
    /\b(?:higher|better|more|lower|hoger|beter|meer|lager)\s+(?:than|dan)\s+\d{1,3}\s*%?(?:\s*(?:of|van)(?:\s+(?:your|je|de|alle|other|andere))*(?:\s+[a-z]+)?)?|\d{1,3}\s*%\s*(?:of|van)(?:\s+(?:your|je|de|alle|other|andere))*(?:\s+[a-z]+)?/g,
    (m, op: number) => {
      if (peersEind < 0) peersEind = op + m.length
      return leeg(m)
    },
  )

  // ---------- waar houdt de statusbalk op? ----------
  const titel = /^ ?(?:[<‹←] ?)?(?:sleep|slaap)\b/m.exec(s)
  const dwm = /^ ?d\s+w\s+m\b/m.exec(s)
  const koppen = [
    titel && titel.index + titel[0].length,
    dwm && dwm.index + dwm[0].length,
    datum && datum.eind,
    peersEind > 0 ? peersEind : null,
  ].filter((x): x is number => x != null)
  const begin = koppen.length ? Math.min(...koppen) : null

  // ---------- tokens ----------
  const tokens: Token[] = []
  let rest = s
  const pak = (re: RegExp, maak: (m: RegExpMatchArray, op: number, eind: number) => Token | null) => {
    for (const m of rest.matchAll(re)) {
      const op = m.index!
      const tok = maak(m, op, op + m[0].length)
      if (tok) tokens.push(tok)
      rest = rest.slice(0, op) + leeg(m[0]) + rest.slice(op + m[0].length)
    }
  }
  pak(BEREIK, (m, op, eind) => {
    const van = minuten(m[1], m[2], m[3])
    const tot = minuten(m[4], m[5], m[6])
    return van == null || tot == null ? null : { t: 'bereik', van, tot, op, eind }
  })
  pak(LOSSE_KLOK, (m, op, eind) => {
    const waarde = minuten(m[1], m[2], m[3])
    return waarde == null ? null : { t: 'waarde', soort: 'klok', waarde, op, eind }
  })
  pak(DUUR, (m, op, eind) => {
    const u = m[1] == null ? 0 : Number(m[1])
    const min = Number(m[2] ?? m[3] ?? 0)
    // Half gelezen: "6 hrs 25" zonder eenheid, of "G hrs 25 mins". Dan zou er
    // 6 uur of 25 minuten staan, en dat is niet wat er op het scherm stond.
    const half =
      (m[1] != null && m[2] == null && /^\s*\d{1,2} ?(?:$|\n|[a-z])/.test(s.slice(eind)) && !/^\s*\d{1,2} ?(?:reps?|times?|keer|maal|x)\b/.test(s.slice(eind))) ||
      (m[1] == null && new RegExp(`${UUR}\\.?\\s*$`).test(s.slice(0, op)) && /\S ?(?:hours?|hrs?|uren|uur)\.?\s*$/.test(s.slice(0, op)))
    const ok = !half && (m[1] == null || min < 60)
    return { t: 'waarde', soort: 'duur', waarde: ok ? u * 60 + min : NaN, op, eind }
  })
  pak(PCT, (m, op, eind) => ({ t: 'waarde', soort: 'pct', waarde: Number(m[1].replace(',', '.')), op, eind }))
  // Vóór de aantallen: "keer wakker" is een label, "2 keer" een waarde. De
  // aantallen lezen uit `s`, zodat "2 keer wakker" allebei oplevert.
  const voorLabels = rest
  for (const [label, re] of LABELS) {
    // "2 times": het woord hoort bij het aantal, "time" matcht hier niet door \b.
    pak(re, (_m, op, eind) => ({ t: 'label', label, op, eind }))
  }
  for (const m of voorLabels.matchAll(KEER))
    tokens.push({ t: 'waarde', soort: 'keer', waarde: Number(m[1]), op: m.index!, eind: m.index! + m[0].length })

  // Een label telt alleen op een regel met hooguit een paar andere woorden (een
  // badge). In een lopende zin is "deep sleep" gewoon tekst.
  const regelRest = (op: number) => {
    const van = rest.lastIndexOf('\n', op - 1) + 1
    const tot = rest.indexOf('\n', op)
    return rest.slice(van, tot < 0 ? undefined : tot)
  }
  const inhoud = tokens
    .filter((t) => t.t !== 'label' || (regelRest(t.op).match(/[a-z]{2,}/g) ?? []).length <= 4)
    .sort((a, b) => a.op - b.op)

  // Zonder herkenbare kop is niet te zeggen welke klok de statusbalk is. Dan
  // telt alles pas vanaf de eerste duur, want die staat vooraan in het raster.
  const eersteDuur = inhoud.find((t) => t.t === 'waarde' && t.soort === 'duur')
  const start = begin ?? eersteDuur?.op ?? Infinity
  const na = inhoud.filter((t) => t.op >= start)

  // ---------- labels aan waarden koppelen ----------
  const wacht: Extract<Token, { t: 'waarde' }>[] = []
  const gevonden: Partial<Record<LabelSoort, number>> = {}
  const gezien = new Set<LabelSoort>()
  const SOORT: Record<LabelSoort, Soort> = {
    time: 'duur', asleep: 'klok', deep: 'pct', efficiency: 'pct', wakeups: 'keer', wake: 'klok',
  }
  const VELD: Record<LabelSoort, BandVeld | null> = {
    time: 'hours', asleep: 'asleep', deep: 'deepPct', efficiency: null, wakeups: 'awakenings', wake: 'wake',
  }
  for (const t of na) {
    if (t.t === 'waarde') wacht.push(t)
    if (t.t !== 'label' || gezien.has(t.label)) continue
    const past = wacht.filter(
      (w) =>
        w.soort === SOORT[t.label] &&
        // Diepe slaap boven 60% bestaat niet; dat is dan de efficiëntie.
        (t.label !== 'deep' || w.waarde <= 60) &&
        (t.label !== 'efficiency' || w.waarde > 60) &&
        // De inslaaptijd staat twee keer op het scherm: in het raster en onder de
        // grafiek. Die tweede blijft in de wachtlijst staan, maar is nooit het
        // moment van opstaan.
        (t.label !== 'wake' || w.waarde !== gevonden.asleep),
    )
    if (past.length === 0) {
      // Kloktijd op dezelfde regel achter het label: "Woke up 07:13".
      if (t.label !== 'wake') continue
      const volgende = na.find((x) => x.op >= t.eind && x.t === 'waarde' && x.soort === 'klok')
      if (volgende?.t === 'waarde' && !s.slice(t.eind, volgende.op).includes('\n')) {
        gevonden.wake = volgende.waarde
        gezien.add('wake')
      }
      continue
    }
    gezien.add(t.label)
    if (new Set(past.map((w) => w.waarde)).size > 1) {
      const veld = VELD[t.label]
      const tekst = veld && `${bandVeldNaam(veld)}: meer dan één waarde past hierbij, niet ingevuld.`
      if (veld === 'wake') wakeTwijfel.push({ tekst: tekst!, opties: past.map((w) => w.waarde) })
      else if (veld) twijfel(veld, tekst!)
      continue
    }
    gevonden[t.label] = past[0].waarde
    for (const w of past) wacht.splice(wacht.indexOf(w), 1)
  }

  // ---------- duur ----------
  // Dezelfde duur staat nog eens onder het kopje Sleep, vlak boven "Source:".
  const bron = /\b(?:source|bron) ?:/.exec(s)
  const bijBron = bron
    ? na.filter((t) => t.t === 'waarde' && t.soort === 'duur' && t.eind <= bron.index && !s.slice(t.eind, bron.index).trim())[0]
    : undefined
  const onder = bijBron?.t === 'waarde' ? bijBron.waarde : undefined
  let duur = gevonden.time
  if (duur != null && Number.isNaN(duur)) duur = undefined
  if (duur != null && onder != null && !Number.isNaN(onder) && onder !== duur) {
    twijfel('hours', `Slaapduur: twee verschillende waarden (${duurTekst(duur / 60)} en ${duurTekst(onder / 60)}), niet ingevuld.`)
    duur = undefined
  } else if (duur == null && !gezien.has('time') && onder != null && !Number.isNaN(onder)) {
    duur = onder
  } else if (duur == null && (gezien.has('time') || Number.isNaN(onder))) {
    twijfel('hours', 'Slaapduur is maar half leesbaar, niet ingevuld.')
  }
  if (duur != null && (duur < 10 || duur > 16 * 60)) {
    twijfel('hours', `Slaapduur ${duurTekst(duur / 60)} kan niet kloppen, niet ingevuld.`)
    duur = undefined
  }
  if (duur != null) waarden.hours = Math.round((duur / 60) * 1e5) / 1e5

  if (gevonden.asleep != null) waarden.asleep = hhmm(gevonden.asleep)
  if (gevonden.deep != null) waarden.deepPct = gevonden.deep
  if (gevonden.wakeups != null) {
    if (gevonden.wakeups <= 50) waarden.awakenings = gevonden.wakeups
    else twijfel('awakenings', `Wakker ${gevonden.wakeups} keer kan niet kloppen, niet ingevuld.`)
  }

  // ---------- opgestaan: alleen een tijd die er echt staat ----------
  const inslaap = gevonden.asleep
  const past = (van: number, tot: number) => {
    const span = (tot - van + 1440) % 1440
    // De tijd tussen inslapen en opstaan is minstens de slaapduur, plus hooguit
    // twee uur wakker liggen. Een uurstreepje van de grafiek valt daar meestal buiten.
    return duur != null ? span >= duur - 2 && span <= duur + 120 : span >= 120 && span <= 14 * 60
  }
  const kandidaten: number[] = []
  if (gevonden.wake != null) {
    if (inslaap == null ? true : past(inslaap, gevonden.wake)) kandidaten.push(gevonden.wake)
    else
      wakeTwijfel.push({
        tekst: `Opgestaan ${hhmm(gevonden.wake)} past niet bij de rest, niet ingevuld.`,
        opties: [gevonden.wake],
      })
  }
  for (const t of na) {
    if (t.t !== 'bereik') continue
    const klopt = inslaap != null ? t.van === inslaap && past(t.van, t.tot) : duur != null && past(t.van, t.tot)
    if (klopt) kandidaten.push(t.tot)
    else
      wakeTwijfel.push({
        tekst: `Opgestaan: "${hhmm(t.van)} - ${hhmm(t.tot)}" past niet bij de rest, niet ingevuld.`,
        opties: [t.tot],
      })
  }
  // Begin- en eindtijd los onder de grafiek: precies twee tijden, en de eerste
  // is het inslaapmoment. Staan er meer, dan zijn het uurstreepjes.
  const legenda = /\bdeep\s+light\s+rem\b|\bdiep\s+licht\s+rem\b/.exec(s)
  const grafiek = Math.max(bron?.index ?? -1, legenda?.index ?? -1)
  if (grafiek >= 0 && inslaap != null) {
    const los = na.filter((t) => t.op > grafiek && t.t === 'waarde' && t.soort === 'klok') as { waarde: number }[]
    if (los.length === 2 && los[0].waarde === inslaap && past(inslaap, los[1].waarde)) kandidaten.push(los[1].waarde)
  }
  const wakker = [...new Set(kandidaten)]
  // Invullen mag alleen als geen enkele andere plek iets anders zegt. Anders blijft
  // het veld leeg mét melding: "niet ingevuld" bij een ingevuld veld is onzin.
  if (wakker.length === 1 && wakeTwijfel.every((t) => t.opties.includes(wakker[0]))) waarden.wake = hhmm(wakker[0])
  else for (const t of wakeTwijfel) twijfel('wake', t.tekst)
  if (wakker.length > 1) twijfel('wake', `Opgestaan: twee tijden gevonden (${wakker.map(hhmm).join(' en ')}), niet ingevuld.`)

  // ---------- score: het losse getal tussen de kop en het raster ----------
  // Alleen onder de datum of D W M: hoger op het scherm is een los getal de batterij.
  const scoreVan = Math.max(datum?.eind ?? -1, dwm ? dwm.index + dwm[0].length : -1)
  if (scoreVan >= 0) {
    const raster = na.find((t) => t.op >= scoreVan)?.op ?? s.length
    const zone = rest.slice(scoreVan, raster).replace(/\/ ?100\b/g, leeg)
    const scores = new Set<number>()
    for (const regel of zone.split('\n')) {
      const getallen = regel.match(/\d+(?:[.,]\d+)?/g) ?? []
      const woorden = regel.match(/[a-z]+/g) ?? []
      if (woorden.every((w) => BIJ_SCORE.has(w)) && !/[%:]/.test(regel)) getallen.forEach((g) => scores.add(Number(g.replace(',', '.'))))
    }
    const lijst = [...scores]
    if (lijst.length === 1 && Number.isInteger(lijst[0]) && lijst[0] >= 1 && lijst[0] <= 100) waarden.score = lijst[0]
    else if (lijst.length) twijfel('score', `Slaapscore: niet zeker welk getal het is (${lijst.join(', ')}), niet ingevuld.`)
  }

  return {
    waarden,
    ...(datum ? { datum: datum.iso } : {}),
    nietGevonden: BAND_VELDEN.map((f) => f.veld).filter((v) => waarden[v] == null),
    waarschuwingen,
  }
}

export const naKlembordBand = (tekst: string | null): NaPlakken<BandUitslag> => naPlakken(tekst, parseMiFitness)

/**
 * Zet een herkende nacht in de slaap van een dag. Wat er niet in stond blijft
 * zoals het was. `source` hoort bij de duur: alleen een herkende duur maakt hem
 * gemeten, anders zou een oude tijd in bed ineens als meting gelden.
 */
export const metBand = (sleep: Sleep, waarden: BandWaarden): Sleep => ({
  ...sleep,
  ...waarden,
  ...(waarden.hours != null ? { source: 'band' as const } : {}),
})

// ---------- twee screenshots ----------
// Het slaapscherm past niet op één screenshot: de score staat bovenaan, de
// opstaantijd onder de grafiek. Er komen dus twee plakbeurten, in elke volgorde,
// met of zonder tussendoor op te slaan.

export type Botsing = { veld: BandVeld; was: string; wordt: string }

/**
 * Velden die al een andere waarde hadden. Vergeleken wordt wat je op het scherm
 * ziet, zodat een afronding in de duur geen tegenspraak lijkt.
 */
export function botsingen(oud: BandWaarden, nieuw: BandWaarden): Botsing[] {
  return BAND_VELDEN.flatMap(({ veld }) => {
    if (oud[veld] == null || nieuw[veld] == null) return []
    const was = bandWaardeTekst(veld, oud)
    const wordt = bandWaardeTekst(veld, nieuw)
    return was === wordt ? [] : [{ veld, was, wordt }]
  })
}

/** Wat er geplakt is maar nog niet opgeslagen; kan uit meer plakbeurten komen. */
export type Plakstand = BandUitslag & {
  /** waar twee plakbeurten elkaar tegenspreken; de laatste waarde geldt */
  onderling: Botsing[]
  melding?: string
}

const nl = (d: ISODate) => d.split('-').reverse().join('-')

/** Voegt een nieuwe plakbeurt toe aan wat er al klaarstond. */
export function voegPlakToe(oud: Plakstand | null, nieuw: BandUitslag): Plakstand {
  if (!oud || !Object.keys(oud.waarden).length) return { ...nieuw, onderling: [] }
  if (!Object.keys(nieuw.waarden).length)
    return { ...oud, melding: 'In de laatste tekst is geen nacht herkend. Wat je eerder plakte staat hieronder nog.' }
  if (oud.datum && nieuw.datum && oud.datum !== nieuw.datum)
    return {
      ...nieuw,
      onderling: [],
      melding: `De vorige plakbeurt was van ${nl(oud.datum)}, deze is van ${nl(nieuw.datum)}. Ze zijn niet samengevoegd, en de vorige is niet opgeslagen.`,
    }
  const waarden = { ...oud.waarden, ...nieuw.waarden }
  const nu = botsingen(oud.waarden, nieuw.waarden)
  const datum = nieuw.datum ?? oud.datum
  return {
    waarden,
    ...(datum ? { datum } : {}),
    nietGevonden: BAND_VELDEN.map((f) => f.veld).filter((v) => waarden[v] == null),
    // Wat het ene screenshot openliet, kan het andere duidelijk tonen.
    waarschuwingen: [...oud.waarschuwingen, ...nieuw.waarschuwingen].filter(
      (w, i, alle) => waarden[w.veld] == null && alle.findIndex((x) => x.tekst === w.tekst) === i,
    ),
    onderling: [...oud.onderling.filter((b) => !nu.some((n) => n.veld === b.veld)), ...nu],
  }
}

/** Waar staat wat er nog ontbreekt? `sleep` is de nacht zoals die (straks) is opgeslagen. */
export function plakHints(sleep: Sleep, twijfel: BandWaarschuwing[] = []): string[] {
  // Bij twijfel stond het er wél, alleen onduidelijk. Dan helpt "scrol verder" niet.
  const mist = (v: BandVeld) => sleep[v] == null && !twijfel.some((w) => w.veld === v)
  const hints = [
    ...(mist('wake')
      ? ['De opstaantijd ontbreekt nog. Die staat onder de grafiek: scrol in Mi Fitness verder naar beneden, maak een tweede screenshot en plak dat hier ook.']
      : []),
    ...(mist('score')
      ? ['De slaapscore ontbreekt nog. Die staat bovenaan het slaapscherm: scrol naar boven, maak daar een screenshot en plak dat hier ook.']
      : []),
  ]
  return hints.length ? [...hints, 'Een volgend screenshot vult aan en wist niets.'] : []
}

/**
 * Wist de meting. De opstaantijd gaat mee, want die komt ook uit Mi Fitness en is
 * niet met de hand te verbeteren. Alleen naast een oude bedtijd blijft hij staan:
 * dan hoort hij bij de tijden die vroeger zijn ingevuld. Een oud eigen cijfer blijft.
 */
export function zonderBand(sleep: Sleep): Sleep {
  const { hours, source, wake, asleep: _a, score: _s, deepPct: _d, awakenings: _w, ...rest } = sleep
  return {
    ...rest,
    ...(rest.bedtime && wake != null ? { wake } : {}),
    // Een duur die niet van de band komt is geen meting en blijft.
    ...(source !== 'band' && hours != null ? { hours } : {}),
  }
}

/** Staat er iets van de band bij deze nacht? */
export const heeftBand = (s: Sleep) =>
  s.source === 'band' || s.asleep != null || s.score != null || s.deepPct != null || s.awakenings != null
