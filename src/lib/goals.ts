import type { DayEntry, Profile } from '../types'
import {
  burned,
  afgeslotenDagen,
  estimatedBmr,
  intakeKcal,
  logPeriode,
  wekenSpan,
  sleepHours,
  slaapReeks,
  weighIns,
  vochtMl,
  weightTrend,
  workoutMinutes,
} from './derive'

const KCAL_PER_KG = 7700
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
const round = (n: number, step: number) => Math.round(n / step) * step

export type Suggestion = {
  key: 'calories' | 'fluid' | 'exercise' | 'strength'
  label: string
  value: number
  unit: string
  current: number
  /** waarom dit getal — altijd tonen, anders is het een getal uit het niets */
  why: string
  /** 'gemeten' weegt zwaarder dan 'geschat': het komt uit je eigen data */
  basis: 'gemeten' | 'geschat'
}

export type SleepNote = { average: number; text: string }

/**
 * Je werkelijke dagverbruik, teruggerekend uit wat je at en wat je gewicht deed.
 * Dit is nauwkeuriger dan welke formule dan ook, want het verrekent alles wat
 * een formule niet weet — maar het heeft wel een paar weken data nodig.
 */
function measuredTdee(days: DayEntry[]): number | null {
  const withIntake = days.filter((d) => intakeKcal(d) > 0)
  const trend = weightTrend(days)
  if (withIntake.length < 14 || trend.length < 8) return null

  const first = trend[0]
  const last = trend[trend.length - 1]
  const dagen =
    (new Date(last.date + 'T12:00:00').getTime() - new Date(first.date + 'T12:00:00').getTime()) /
    86_400_000
  if (dagen < 14) return null

  const perDagKg = (last.value - first.value) / dagen
  return Math.round(mean(withIntake.map(intakeKcal)) - perDagKg * KCAL_PER_KG)
}

/**
 * Terugval: wat je horloge de afgelopen dagen aan verbranding rapporteerde.
 *
 * Alleen hele dagen tellen mee. Een dag zonder rustverbranding, een dag die je
 * halverwege hebt afgelezen en een tikfout als "1 kcal" zijn alle drie geen
 * dagverbruik. Zonder deze zeef zakt het gemiddelde tot ver onder je
 * basaalverbruik en stelt de app een gevaarlijk laag caloriedoel voor -- dus
 * bij twijfel geven we liever niets terug dan een te laag getal.
 */
function watchTdee(days: DayEntry[], bmr: number | null): number | null {
  const ondergrens = bmr ? bmr * 0.7 : 800
  const heleDagen = days.filter((d) => (d.restingKcal ?? 0) >= ondergrens)
  return heleDagen.length >= 5 ? Math.round(mean(heleDagen.map(burned))) : null
}

export function suggestGoals(alleDagen: DayEntry[], profile: Profile) {
  const suggestions: Suggestion[] = []
  // Vandaag is halverwege en zou elk daggemiddelde omlaag trekken. Voor de
  // gewichtstrend gebruiken we wel alles: de weging van vanochtend is af.
  const days = afgeslotenDagen(alleDagen)
  const laatste = weighIns(alleDagen).slice(-1)[0]?.body.weightKg
  const trend = weightTrend(alleDagen)
  const huidig = trend.length ? trend[trend.length - 1].value : laatste

  // ---------- calorie-inname ----------
  const gemeten = measuredTdee(days)
  const bmr = huidig ? estimatedBmr(profile, huidig, days[days.length - 1]?.date ?? '') : null
  const horloge = watchTdee(days, bmr)
  const formule = bmr ? Math.round(bmr * 1.45) : null

  const tdee = gemeten ?? horloge ?? formule
  const basis: 'gemeten' | 'geschat' = gemeten ? 'gemeten' : 'geschat'

  if (tdee && huidig) {
    const teGaan = huidig - profile.targetWeightKg
    // Een half pond per week is een tempo dat je volhoudt en dat je spiermassa spaart.
    const gewenstTekort = teGaan > 0.5 ? 550 : 0
    const ondergrens = bmr ?? Math.round(tdee * 0.75)
    const doel = Math.max(round(tdee - gewenstTekort, 50), ondergrens)

    const bron =
      basis === 'gemeten'
        ? `Teruggerekend uit wat je at en wat je gewicht deed: je verbruikt ongeveer ${tdee} kcal per dag.`
        : horloge
          ? `Gebaseerd op wat je horloge rapporteerde: gemiddeld ${tdee} kcal per dag. Dit wordt nauwkeuriger zodra je twee weken je voeding logt.`
          : `Geschat uit je lengte, gewicht en leeftijd: ongeveer ${tdee} kcal per dag. Dit wordt nauwkeuriger zodra je een paar weken logt.`

    const richting =
      gewenstTekort === 0
        ? 'Je zit op of onder je streefgewicht, dus dit is een onderhoudsdoel.'
        : doel === ondergrens
          ? `Een groter tekort zou je onder je basaalverbruik brengen, dus hier ligt de bodem. Verwacht ongeveer ${((tdee - doel) * 7 / KCAL_PER_KG).toFixed(2).replace('.', ',')} kg per week.`
          : 'Met dit tekort verlies je ongeveer 0,5 kg per week — snel genoeg om iets te zien, langzaam genoeg om je spiermassa te sparen.'

    suggestions.push({
      key: 'calories',
      label: 'Caloriedoel',
      value: doel,
      unit: 'kcal',
      current: profile.calorieGoalKcal,
      why: `${bron} ${richting}`,
      basis,
    })
  }

  // ---------- water ----------
  if (huidig) {
    const gelogd = logPeriode(days)
    const beweegdagen = gelogd.filter((d) => (d.exerciseMin ?? 0) >= 30).length
    const opslag = beweegdagen / Math.max(gelogd.length, 1) > 0.4 ? 300 : 0
    const doel = round(huidig * 35 + opslag, 100)
    // Wat je nu drinkt, water en drankjes samen, over afgesloten gelogde dagen.
    // Het doel zelf volgt uit je gewicht; dit zet het in perspectief.
    const vocht = logPeriode(afgeslotenDagen(days))
      .map(vochtMl)
      .filter((w): w is number => w != null)
    const nu =
      vocht.length >= 3
        ? ` Je drinkt nu gemiddeld ${Math.round(vocht.reduce((a, b) => a + b, 0) / vocht.length).toLocaleString('nl-NL')} ml vocht, water plus drankjes zonder alcohol (over ${vocht.length} dagen).`
        : ''
    suggestions.push({
      key: 'fluid',
      label: 'Vochtdoel',
      value: doel,
      unit: 'ml',
      current: profile.fluidGoalMl,
      why:
        `Ongeveer 35 ml vocht per kilo lichaamsgewicht, water plus drankjes zonder alcohol${opslag ? ', plus 300 ml omdat je vaak 30 minuten of meer beweegt' : ''}.${nu} ` +
        'Een richtlijn, geen wet — bij warm weer of zware training mag het meer zijn.',
      basis: 'geschat',
    })
  }

  // ---------- beweegminuten ----------
  // Alleen de periode dat je zelf logt, en gedeeld door de weken die daar
  // echt tussen zitten. Anders deelt een geimporteerde geschiedenis vier
  // getrainde dagen door een jaar, en luidt de uitkomst "2 minuten per week".
  const periode = logPeriode(days)
  const weken = wekenSpan(periode)
  const minutenPerWeek = Math.round(
    periode.reduce((sum, d) => sum + Math.max(workoutMinutes(d), d.exerciseMin ?? 0), 0) / weken,
  )
  if (periode.length >= 7) {
    // De richtlijn is 150 minuten. Haal je dat al, dan is een klein stapje
    // zinvoller dan een rond getal dat ver boven je huidige gewoonte ligt.
    const doel =
      minutenPerWeek < 150 ? 150 : round(Math.min(minutenPerWeek * 1.1, minutenPerWeek + 60), 15)
    suggestions.push({
      key: 'exercise',
      label: 'Beweegdoel',
      value: doel,
      unit: 'min/week',
      current: profile.exerciseGoalWeek,
      why:
        minutenPerWeek < 150
          ? `Je zit nu op ongeveer ${minutenPerWeek} minuten per week. De gangbare richtlijn is 150 minuten matige inspanning; dat is het eerste doel om te halen.`
          : `Je haalt nu ongeveer ${minutenPerWeek} minuten per week, ruim boven de richtlijn van 150. Een stapje erbij is realistischer dan een groot rond getal.`,
      basis: 'gemeten',
    })
  }

  // ---------- krachttraining ----------
  const krachtDagen = periode.filter((d) =>
    d.workouts.some((w) => w.type === 'krachttraining'),
  ).length
  if (periode.length >= 7) {
    const perWeek = Math.round((krachtDagen / weken) * 10) / 10
    const doel = perWeek < 2 ? 2 : Math.min(Math.ceil(perWeek), 4)
    suggestions.push({
      key: 'strength',
      label: 'Krachttraining',
      value: doel,
      unit: 'keer/week',
      current: profile.strengthGoalWeek,
      why:
        perWeek < 2
          ? `Je doet nu ongeveer ${nfLocal(perWeek)} keer per week krachttraining. Twee keer is de gangbare ondergrens om je spiermassa te behouden terwijl je afvalt — dit is de belangrijkste rem op spierverlies.`
          : `Je doet nu ongeveer ${nfLocal(perWeek)} keer per week krachttraining. Dat is voldoende om je spiermassa te beschermen tijdens een tekort.`,
      basis: 'gemeten',
    })
  }

  return suggestions
}

const nfLocal = (n: number) => n.toLocaleString('nl-NL')

/** Zoveel nachten met een bandscore zijn nodig voor een gemiddelde. */
export const MIN_SCORENACHTEN = 8

/**
 * Slaapduur en bandscore in één alinea.
 *
 * Hier stond "op je goede nachten sliep je X uur, dat is jouw omslagpunt", op
 * basis van het eigen cijfer. Met de bandscore is dat een cirkelredenering: die
 * telt de slaapduur vermoedelijk zelf al mee, dus lange nachten scoren per
 * definitie hoger. Daarom alleen het gemiddelde en de spreiding, zonder een
 * persoonlijk ideaal eruit te halen. Oude eigen cijfers (1-5) doen niet mee.
 */
export function sleepNote(days: DayEntry[]): SleepNote | null {
  const reeks = slaapReeks(days, 5)
  if (!reeks) return null

  const gemiddeld = Math.round(mean(reeks.nachten.map((d) => sleepHours(d)!)) * 10) / 10
  const duur = reeks.gemeten
    ? `Je slaapt gemiddeld ${nfLocal(gemiddeld)} uur, gemeten door je band over ${reeks.nachten.length} nachten.`
    : `Je ligt gemiddeld ${nfLocal(gemiddeld)} uur in bed, over ${reeks.nachten.length} nachten zonder bandmeting.`

  const scores = days.map((d) => d.sleep.score).filter((x): x is number => x != null)
  const nog = MIN_SCORENACHTEN - scores.length
  const score =
    nog <= 0
      ? `Je slaapscore is gemiddeld ${Math.round(mean(scores))} van 100 over ${scores.length} nachten, van ${Math.min(
          ...scores,
        )} tot ${Math.max(...scores)}. Die score telt je slaapduur vermoedelijk zelf al mee, dus hij zegt niet hoeveel uur jij nodig hebt.`
      : `Nog ${nog} ${nog === 1 ? 'nacht' : 'nachten'} met een slaapscore van je band, dan staat hier ook je gemiddelde score.`

  return {
    average: gemiddeld,
    text: [duur, 'De algemene richtlijn is 7 tot 9 uur slaap.', score, reeks.overstap].filter(Boolean).join(' '),
  }
}
