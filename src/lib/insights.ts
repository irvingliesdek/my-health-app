import type { DayEntry, Profile } from '../types'
import {
  afgeslotenDagen,
  burned,
  laatsteDagen,
  logPeriode,
  wekenSpan,
  lastMealMinutes,
  intakeKcal,
  intakeProtein,
  sleepHours,
  slaapReeks,
  shiftISO,
  vakantieBlokken,
  weighIns,
  vochtMl,
  weightTrend,
  workoutMinutes,
  alcoholDag,
} from './derive'

export type Insight = {
  tag: 'positive' | 'warning' | 'neutral'
  tagText: string
  title: string
  body: string
}

export type Section = { title: string; insights: Insight[] }

/** Ongeveer 7700 kcal per kilo lichaamsvet — de standaard vuistregel. */
const KCAL_PER_KG = 7700

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
const stdev = (xs: number[]) => {
  const m = mean(xs)
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)))
}
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d
const nf = (n: number, d = 1) => round(n, d).toLocaleString('nl-NL')
const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`


/** Bedtijden na middernacht doortellen, zodat 00:30 naast 23:45 valt en niet 23 uur ervan af. */
function bedtimeMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  const mins = h * 60 + m
  return mins < 12 * 60 ? mins + 24 * 60 : mins
}

/** kg per week, uit de helling van het voortschrijdend gemiddelde. */
/**
 * Het tempo van je huidige lijn, niet van je hele geschiedenis. Over een
 * geimporteerde weeggeschiedenis van meer dan een jaar middelt elke beweging
 * zichzelf weg en luidt de uitkomst "je gewicht staat stil", ook als je al
 * weken daalt.
 */
const TREND_VENSTER_DAGEN = 42

function trendSlopePerWeek(days: DayEntry[]): number | null {
  const t = laatsteDagen(weightTrend(days), TREND_VENSTER_DAGEN)
  if (t.length < 4) return null
  const first = t[0]
  const last = t[t.length - 1]
  const spanDays =
    (new Date(last.date + 'T12:00:00').getTime() - new Date(first.date + 'T12:00:00').getTime()) /
    86_400_000
  if (spanDays < 7) return null
  return ((last.value - first.value) / spanDays) * 7
}

export function generateInsights(days: DayEntry[], profile: Profile): Section[] {
  return [
    { title: 'Gewicht', insights: weightInsights(days, profile) },
    { title: 'Energie en voeding', insights: nutritionInsights(days) },
    { title: 'Gewoontes', insights: habitInsights(days, profile) },
  ].filter((sec) => sec.insights.length > 0)
}

/* ------------------------------ gewicht ------------------------------ */

function weightInsights(days: DayEntry[], profile: Profile): Insight[] {
  const out: Insight[] = []
  const trend = weightTrend(days)
  if (trend.length < 2) return out

  const current = trend[trend.length - 1].value
  const slope = trendSlopePerWeek(days)
  const toGo = current - profile.targetWeightKg

  if (slope != null && Math.abs(slope) >= 0.1) {
    const losing = slope < 0
    const helping = losing === toGo > 0
    out.push({
      tag: helping ? 'positive' : 'warning',
      tagText: 'Trend',
      title: `${losing ? '−' : '+'}${nf(Math.abs(slope), 2)} kg per week`,
      body: `Je voortschrijdend gemiddelde staat op ${nf(current, 1)} kg en ${
        losing ? 'daalt' : 'stijgt'
      } gestaag. Dat is de lijn om op te sturen — losse wegingen schommelen makkelijk een kilo door vocht en darminhoud.`,
    })

    if (helping && Math.abs(toGo) > 0.3) {
      const weeks = Math.abs(toGo / slope)
      if (weeks < 130) {
        const eta = new Date()
        eta.setDate(eta.getDate() + Math.round(weeks * 7))
        out.push({
          tag: 'neutral',
          tagText: 'Prognose',
          title: `Streefgewicht rond ${eta.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })}`,
          body: `Nog ${nf(Math.abs(toGo), 1)} kg te gaan. Op dit tempo is dat ongeveer ${s(
            Math.round(weeks),
            'week',
            'weken',
          )}. Een rechte lijn doortrekken is optimistisch — het tempo zakt bijna altijd naarmate je dichterbij komt.`,
        })
      }
    }

    if (!helping) {
      out.push({
        tag: 'warning',
        tagText: 'Richting',
        title: 'De trend loopt de verkeerde kant op',
        body: `Je zit ${nf(Math.abs(toGo), 1)} kg ${
          toGo > 0 ? 'boven' : 'onder'
        } je streefgewicht en beweegt daar verder vandaan. Kijk naar je caloriebalans hieronder voordat je aan je training sleutelt — dat is meestal waar het zit.`,
      })
    }
  } else if (slope != null && laatsteDagen(trend, TREND_VENSTER_DAGEN).length >= 10) {
    out.push({
      tag: 'neutral',
      tagText: 'Stabiel',
      title: 'Je gewicht staat stil',
      body: `Minder dan 0,1 kg verandering per week over ${s(
        laatsteDagen(trend, TREND_VENSTER_DAGEN).length,
        'weging',
        'wegingen',
      )} in de afgelopen zes weken. Prima als dat je doel is; wil je wél bewegen, dan is een kleiner of groter calorieverschil de knop.`,
    })
  }

  // vetmassa vs vetvrije massa — het punt van de hele exercitie
  const comp = laatsteDagen(
    weighIns(days).filter((d) => d.body.fatMassKg != null && d.body.weightKg != null),
    90,
  )
  if (comp.length >= 4) {
    const half = Math.max(1, Math.floor(comp.length / 3))
    const early = comp.slice(0, half)
    const late = comp.slice(-half)
    const fatΔ = mean(late.map((d) => d.body.fatMassKg!)) - mean(early.map((d) => d.body.fatMassKg!))
    const leanΔ =
      mean(late.map((d) => d.body.weightKg! - d.body.fatMassKg!)) -
      mean(early.map((d) => d.body.weightKg! - d.body.fatMassKg!))

    if (Math.abs(fatΔ) >= 0.3 || Math.abs(leanΔ) >= 0.3) {
      const goodCut = fatΔ < -0.2 && leanΔ > -0.3
      out.push({
        tag: goodCut ? 'positive' : leanΔ < -0.5 ? 'warning' : 'neutral',
        tagText: 'Samenstelling',
        title: goodCut
          ? 'Je verliest vet, geen spier'
          : leanΔ < -0.5
            ? 'Je verliest ook vetvrije massa'
            : `Vetmassa ${fatΔ < 0 ? '−' : '+'}${nf(Math.abs(fatΔ), 1)} kg`,
        body: `Vetmassa ${fatΔ < 0 ? 'daalde' : 'steeg'} met ${nf(
          Math.abs(fatΔ),
          1,
        )} kg, vetvrije massa ${leanΔ < 0 ? 'daalde' : 'steeg'} met ${nf(Math.abs(leanΔ), 1)} kg.${
          goodCut
            ? ' Dit is precies wat je wilt zien: het gewicht dat verdwijnt is vet.'
            : leanΔ < -0.5
              ? ' Meer eiwit en krachttraining remmen dat af. Een te groot calorietekort versnelt het juist.'
              : ' Let op: bio-impedantie-weegschalen zijn hier onnauwkeurig — kijk naar de richting over weken, niet naar losse metingen.'
        }`,
      })
    }
  }

  const vakantie = vakantieInzicht(days)
  if (vakantie) out.unshift(vakantie)

  return out
}

/**
 * De eerste wegingen na een vakantie. Hier gaat het bijna altijd mis in je
 * hoofd: je stapt terug op de weegschaal, ziet twee kilo, en trekt een conclusie
 * over tien dagen die je niet verdient.
 *
 * Wat er werkelijk staat is grotendeels glycogeen en het water dat eraan
 * vastzit, plus zout uit restaurantkost. Dat loopt in dagen weer weg. Daarom
 * rekent dit inzicht de bovengrens uit van wat er echt vet kán zijn — bij een
 * fors overschot van 1000 kcal per dag is dat ruwweg een ons per vier dagen —
 * en zet dat naast wat de weegschaal aanwijst.
 *
 * Verschijnt alleen in het venster waarin het nodig is: de eerste week na
 * thuiskomst. Daarna is het vocht weg en spreekt je trend weer voor zichzelf.
 */
function vakantieInzicht(days: DayEntry[]): Insight | null {
  const blok = vakantieBlokken(days).slice(-1)[0]
  if (!blok) return null

  const wegingen = weighIns(days)
  const laatste = wegingen[wegingen.length - 1]
  if (!laatste || laatste.date <= blok.tot) return null

  const dagenTerug =
    (new Date(laatste.date + 'T12:00:00').getTime() - new Date(blok.tot + 'T12:00:00').getTime()) /
    86_400_000
  if (dagenTerug > 8) return null

  const ervoor = wegingen.filter((d) => d.date < blok.van).slice(-5)
  if (ervoor.length < 2) return null
  const basis = mean(ervoor.map((d) => d.body.weightKg!))
  const verschil = laatste.body.weightKg! - basis
  const maxVet = (blok.dagen * 1000) / KCAL_PER_KG
  const weg = s(Math.round(blok.dagen), 'dag', 'dagen')

  if (verschil <= 0.2) {
    return {
      tag: 'positive',
      tagText: 'Na de vakantie',
      title: `${nf(verschil, 1)} kg ten opzichte van voor je vertrek`,
      body: `Gemeten tegen je gemiddelde van de ${s(ervoor.length, 'weging', 'wegingen')} voor ${blok.van}. Na ${weg} weg is dat een prima uitkomst — en je eerste weging thuis ligt meestal nog aan de hoge kant door zout en glycogeen, dus dit wordt eerder beter dan slechter.`,
    }
  }

  return {
    tag: 'neutral',
    tagText: 'Na de vakantie',
    title: `+${nf(verschil, 1)} kg ten opzichte van voor je vertrek`,
    body: `Lees dit nog niet als vet. In ${weg} kan er bij een fors overschot van 1000 kcal per dag hooguit ${nf(maxVet, 1)} kg vet bij zijn gekomen; de rest is glycogeen, zout en het water dat daaraan vastzit. Dat loopt er in ongeveer een week weer af zodra je weer gewoon eet en drinkt. Weeg dus door, maar trek pas een conclusie als je zeven dagen thuis bent — dan zegt je trendlijn wat er echt is blijven hangen.`,
  }
}

/* --------------------------- energie en voeding --------------------------- */

function nutritionInsights(days: DayEntry[]): Insight[] {
  const out: Insight[] = []

  // Vandaag is nog niet af: die dag hoort niet in een daggemiddelde.
  const afgerond = afgeslotenDagen(days)
  const fullDays = afgerond.filter((d) => burned(d) > 0 && intakeKcal(d) > 0)
  if (fullDays.length >= 3) {
    const balances = fullDays.map((d) => intakeKcal(d) - burned(d))
    const avg = mean(balances)
    const perWeek = (avg * 7) / KCAL_PER_KG
    out.push({
      tag: Math.abs(avg) < 100 ? 'neutral' : avg < 0 ? 'positive' : 'warning',
      tagText: 'Balans',
      title: `Gemiddeld ${avg < 0 ? '−' : '+'}${Math.abs(Math.round(avg))} kcal per dag`,
      body: `Over ${s(fullDays.length, 'volledig gelogde dag', 'volledig gelogde dagen')}. Dat komt ruwweg neer op ${nf(
        Math.abs(perWeek),
        2,
      )} kg ${perWeek < 0 ? 'verlies' : 'aankomst'} per week.`,
    })

    const slope = trendSlopePerWeek(days)
    if (slope != null && Math.abs(perWeek) > 0.05) {
      const gap = slope - perWeek
      if (Math.abs(gap) > 0.25) {
        out.push({
          tag: 'warning',
          tagText: 'Discrepantie',
          title: 'Je balans en je weegschaal vertellen niet hetzelfde',
          body: `Je caloriebalans voorspelt ${nf(perWeek, 2)} kg per week, je gemeten trend doet ${nf(
            slope,
            2,
          )} kg. Meestal betekent dit dat er porties onder- of overschat worden, of dat er dagen niet volledig gelogd zijn. De weegschaal heeft vrijwel altijd gelijk.`,
        })
      }
    }
  }

  const intakeDays = afgerond.filter((d) => intakeKcal(d) > 0)
  if (intakeDays.length >= 5) {
    const kcals = intakeDays.map(intakeKcal)
    const spread = stdev(kcals)
    out.push({
      tag: spread > 500 ? 'warning' : 'neutral',
      tagText: 'Inname',
      title: `Gemiddeld ${Math.round(mean(kcals))} kcal per dag`,
      body:
        spread > 500
          ? `Je dagen lopen sterk uiteen — van ${Math.round(Math.min(...kcals))} tot ${Math.round(
              Math.max(...kcals),
            )} kcal. Grote uitschieters maken het lastig te zien of je gemiddelde klopt; een gelijkmatiger week is makkelijker te sturen.`
          : `Redelijk constant over ${s(intakeDays.length, 'gelogde dag', 'gelogde dagen')} — dat maakt de balans hierboven betrouwbaarder.`,
    })
  }

  // eiwit is naast krachttraining de belangrijkste rem op spierverlies
  const eiwitDagen = afgerond.filter((d) => intakeProtein(d) > 0)
  const gewicht = weighIns(days).slice(-1)[0]?.body.weightKg
  if (eiwitDagen.length >= 3 && gewicht) {
    const gemiddeld = mean(eiwitDagen.map(intakeProtein))
    const perKg = gemiddeld / gewicht
    const laag = perKg < 1.6
    out.push({
      tag: laag ? 'warning' : 'positive',
      tagText: 'Eiwit',
      title: `${Math.round(gemiddeld)} g per dag — ${nf(perKg, 1)} g per kilo`,
      body: laag
        ? `Aan de lage kant terwijl je in een tekort zit. Voor spierbehoud wordt 1,6 tot 2,2 g per kilo aangehouden; voor jou is dat ${Math.round(
            gewicht * 1.6,
          )} tot ${Math.round(gewicht * 2.2)} g per dag. Dit is samen met krachttraining de belangrijkste rem op spierverlies.`
        : 'Ruim voldoende voor spierbehoud tijdens een tekort. Dit is waarschijnlijk waarom je vetvrije massa het goed houdt.',
    })
  }

  return out
}

/* ------------------------------ gewoontes ------------------------------ */

function habitInsights(days: DayEntry[], profile: Profile): Insight[] {
  const out: Insight[] = []

  const afgerond = afgeslotenDagen(days)
  // Water (alleen de waterknoppen) tegen het waterdoel.
  const water = afgerond.map((d) => d.waterMl).filter((w): w is number => w != null)
  if (water.length >= 5) {
    const hits = water.filter((w) => w >= profile.waterGoalMl).length
    const pct = Math.round((hits / water.length) * 100)
    out.push({
      tag: pct >= 70 ? 'positive' : 'warning',
      tagText: 'Water',
      title: `Waterdoel gehaald op ${hits} van ${water.length} dagen`,
      body: `Gemiddeld ${Math.round(mean(water)).toLocaleString('nl-NL')} ml water per dag, alleen water; ${pct}% van je dagen op of boven je waterdoel van ${profile.waterGoalMl.toLocaleString('nl-NL')} ml.`,
    })
  }

  // Vocht (water plus drankjes zonder alcohol) tegen het vochtdoel.
  const vocht = afgerond.map(vochtMl).filter((w): w is number => w != null)
  if (vocht.length >= 5) {
    const hits = vocht.filter((w) => w >= profile.fluidGoalMl).length
    const pct = Math.round((hits / vocht.length) * 100)
    out.push({
      tag: pct >= 70 ? 'positive' : 'warning',
      tagText: 'Vocht',
      title: `Vochtdoel gehaald op ${hits} van ${vocht.length} dagen`,
      body: `Gemiddeld ${Math.round(mean(vocht)).toLocaleString('nl-NL')} ml vocht per dag, water plus drankjes zonder alcohol; ${pct}% van je dagen op of boven je vochtdoel van ${profile.fluidGoalMl.toLocaleString('nl-NL')} ml.`,
    })
  }

  const slaap = slaapReeks(days, 5)
  if (slaap) {
    const hours = slaap.nachten.map((d) => sleepHours(d)!)
    const avg = mean(hours)
    const short = hours.filter((h) => h < 7).length
    out.push({
      tag: avg >= 7 ? 'positive' : 'warning',
      tagText: 'Slaap',
      title: `Gemiddeld ${nf(avg, 1)} uur ${slaap.gemeten ? 'slaap' : 'in bed'}`,
      body:
        `${s(short, 'nacht', 'nachten')} onder de 7 uur, over ${s(hours.length, 'nacht', 'nachten')} ` +
        (slaap.gemeten ? 'gemeten door je band.' : 'zonder bandmeting (tijd in bed).') +
        (slaap.overstap ? ` ${slaap.overstap}` : ''),
    })
  }

  // Regelmaat op inslaaptijden zodra de band er genoeg heeft, anders op de tijd
  // van naar bed gaan. Nooit door elkaar: tussen die twee zit elke avond een
  // wisselende tijd, en dat zou als onregelmaat meetellen.
  const inslaap = days.map((d) => d.sleep.asleep).filter((b): b is string => !!b)
  const naarBed = days.map((d) => d.sleep.bedtime).filter((b): b is string => !!b)
  const opInslaap = inslaap.length >= 7
  const bedtimes = opInslaap ? inslaap : naarBed
  if (bedtimes.length >= 7) {
    const sd = stdev(bedtimes.map(bedtimeMinutes))
    const bron = opInslaap
      ? `Gerekend op het inslaapmoment van je band, over ${bedtimes.length} nachten.`
      : `Gerekend op de tijd dat je naar bed ging, over ${bedtimes.length} nachten.`
    out.push({
      tag: sd <= 45 ? 'positive' : 'neutral',
      tagText: 'Regelmaat',
      title:
        sd <= 45
          ? opInslaap
            ? 'Je valt consequent rond hetzelfde tijdstip in slaap'
            : 'Je gaat consequent rond hetzelfde tijdstip naar bed'
          : `Je ${opInslaap ? 'inslaaptijd' : 'bedtijd'} varieert ruim ${Math.round(sd)} minuten`,
      body: `${bron} ${
        sd <= 45
          ? 'Regelmaat hangt sterker samen met gewicht en energie dan slaapduur alleen. Dit is goed nieuws.'
          : 'Een vaste bedtijd doet vaak meer dan een half uur extra slaap. Dit is de goedkoopste aanpassing in de lijst.'
      }`,
    })
  }

  // slaap versus inname: vergelijk de kortste en langste nachten. Binnen één
  // soort duur, anders zijn de kortste nachten vanzelf de bandnachten en
  // vergelijk je twee periodes in plaats van kort en lang slapen.
  const metInname = slaapReeks(days.filter((d) => intakeKcal(d) > 0), 8)
  const pairs = (metInname?.nachten ?? [])
    .map((d) => ({ sleep: sleepHours(d), kcal: intakeKcal(d) }))
    .filter((p): p is { sleep: number; kcal: number } => p.sleep != null && p.kcal > 0)
  if (pairs.length >= 8) {
    const sorted = [...pairs].sort((a, b) => a.sleep - b.sleep)
    const n = Math.max(3, Math.floor(sorted.length / 3))
    const worst = sorted.slice(0, n)
    const best = sorted.slice(-n)
    const diff = mean(worst.map((p) => p.kcal)) - mean(best.map((p) => p.kcal))
    if (Math.abs(diff) >= 150) {
      out.push({
        tag: diff > 0 ? 'warning' : 'neutral',
        tagText: 'Patroon',
        title: `Na korte nachten eet je ${Math.abs(Math.round(diff))} kcal ${diff > 0 ? 'meer' : 'minder'}`,
        body: `Op je ${n} kortste nachten (gemiddeld ${nf(
          mean(worst.map((p) => p.sleep)),
          1,
        )} uur) at je ${Math.round(mean(worst.map((p) => p.kcal)))} kcal, op je ${n} langste (${nf(
          mean(best.map((p) => p.sleep)),
          1,
        )} uur) ${Math.round(mean(best.map((p) => p.kcal)))} kcal. Een verband, geen bewijs van oorzaak — maar wel iets om op te letten.${
          metInname?.overstap ? ` Alleen nachten ${metInname.gemeten ? 'met' : 'zonder'} bandmeting vergeleken.` : ''
        }`,
      })
    }
  }

  // alcohol en de weging van de dag erna
  const alcoholDays = days.filter((d) => alcoholDag(d))
  if (alcoholDays.length >= 3) {
    const after: number[] = []
    const normal: number[] = []
    for (let i = 1; i < days.length; i++) {
      const w = days[i].body.weightKg
      const prevW = days[i - 1].body.weightKg
      if (w == null || prevW == null || days[i].body.fasted === false) continue
      ;(alcoholDag(days[i - 1]) ? after : normal).push(w - prevW)
    }
    if (after.length >= 3 && normal.length >= 3) {
      const diff = mean(after) - mean(normal)
      if (Math.abs(diff) >= 0.2) {
        out.push({
          tag: 'neutral',
          tagText: 'Alcohol',
          title: `Ochtend na alcohol: ${diff > 0 ? '+' : '−'}${nf(Math.abs(diff), 2)} kg extra`,
          body: `Gemeten over ${s(after.length, 'dag', 'dagen')}. Dit is vrijwel zeker vocht, geen vet — maar het verklaart wel waarom je trend na een weekend lijkt te stagneren.`,
        })
      }
    }
  }

  const move = days.filter((d) => d.exerciseMin != null)
  if (move.length >= 5) {
    // Niet het gemiddelde van de ingevulde dagen maal zeven: dat doet alsof je
    // elke dag beweegminuten logt, en maakt van drie ingevulde sportdagen een
    // torenhoog weekcijfer. Het totaal gedeeld door de weken die je overspant.
    const span = wekenSpan(move)
    const weekly = Math.round(move.reduce((a, d) => a + d.exerciseMin!, 0) / span)
    out.push({
      tag: weekly >= 150 ? 'positive' : 'neutral',
      tagText: 'Beweging',
      title: `Ongeveer ${weekly} minuten per week`,
      body:
        `Gemeten over ${Math.round(span * 7)} dagen, waarvan je er ${move.length} invulde ` +
        `(${move[0].date} tot ${move[move.length - 1].date}). ` +
        (weekly >= 150
          ? 'Boven de 150 minuten die als richtlijn wordt aangehouden.'
          : 'De gangbare richtlijn is 150 minuten per week. Je zit daar nu onder.'),
    })
  }

  // krachttraining is de knop die bepaalt of je spiermassa behoudt tijdens een tekort
  const metTraining = days.filter((d) => d.workouts.length > 0)
  if (metTraining.length >= 5) {
    const span = wekenSpan(metTraining)
    const kracht = metTraining.filter((d) =>
      d.workouts.some((w) => w.type === 'krachttraining'),
    ).length
    const perWeek = Math.round((kracht / span) * 10) / 10
    out.push({
      tag: perWeek >= 2 ? 'positive' : 'warning',
      tagText: 'Krachttraining',
      title: `${nf(perWeek, 1)} keer per week`,
      body:
        `${s(kracht, 'krachtsessie', 'krachtsessies')} in de ${Math.round(span * 7)} dagen ` +
        `tussen je eerste en laatste gelogde training (${metTraining[0].date} tot ` +
        `${metTraining[metTraining.length - 1].date}). ` +
        (perWeek >= 2
          ? 'Twee of meer krachtsessies per week is wat je spiermassa beschermt terwijl je afvalt. Dit is waarschijnlijk waarom je vetvrije massa het goed houdt.'
          : 'Bij afvallen is dit de belangrijkste rem op spierverlies. Twee keer per week is de gangbare ondergrens; met minder verlies je eerder ook vetvrije massa.'),
    })
  }

  // vocht na een zware sessie verklaart een sprong op de weegschaal
  const naKracht: number[] = []
  const naRust: number[] = []
  for (let i = 1; i < days.length; i++) {
    const w = days[i].body.weightKg
    const vorige = days[i - 1].body.weightKg
    if (w == null || vorige == null || days[i].body.fasted === false) continue
    const zwaar = days[i - 1].workouts.some((x) => x.type === 'krachttraining')
    ;(zwaar ? naKracht : naRust).push(w - vorige)
  }
  if (naKracht.length >= 3 && naRust.length >= 3) {
    const verschil = mean(naKracht) - mean(naRust)
    if (verschil >= 0.2) {
      out.push({
        tag: 'neutral',
        tagText: 'Vocht',
        title: `Ochtend na krachttraining: +${nf(verschil, 2)} kg extra`,
        body: `Gemeten over ${s(naKracht.length, 'dag', 'dagen')}. Dat is vocht dat je spieren vasthouden om te herstellen, geen vet. Schrik dus niet van de weegschaal de dag na een zware sessie — kijk naar je trend.`,
      })
    }
  }

  const metMinuten = days.filter((d) => workoutMinutes(d) > 0)
  if (metMinuten.length >= 4) {
    const span = wekenSpan(metMinuten)
    const totaal = metMinuten.reduce((a, d) => a + workoutMinutes(d), 0)
    const perWeek = Math.round(totaal / span)
    out.push({
      tag: perWeek >= 150 ? 'positive' : 'neutral',
      tagText: 'Trainingsduur',
      title: `${perWeek} minuten per week gelogd`,
      body:
        `${totaal} minuten over ${s(metMinuten.length, 'trainingsdag', 'trainingsdagen')}, verspreid ` +
        `over ${Math.round(span * 7)} dagen (${metMinuten[0].date} tot ${metMinuten[metMinuten.length - 1].date}). ` +
        (perWeek >= 150
          ? 'Boven de richtlijn van 150 minuten matige inspanning per week.'
          : 'De gangbare richtlijn is 150 minuten per week. Dit telt alleen wat je zelf logt — losse beweging zit in je beweegminuten.'),
    })
  }

  const laatEten = laatEtenInzicht(days)
  if (laatEten) out.push(laatEten)

  // Hoe compleet log je eigenlijk? Alleen over de periode dat je zelf logt --
  // een geimporteerde weeggeschiedenis meetellen zou hier altijd 0% opleveren.
  // Vakantiedagen tellen niet mee: op vakantie is er vaak geen weegschaal en
  // geen tijd om te loggen. Dat als nalatigheid opschrijven is oneerlijk, en het
  // maakt het cijfer bovendien onbruikbaar om je gewone weken aan af te meten.
  const periode = logPeriode(afgerond).filter((d) => d.context.holiday !== true)
  const vakantiedagen = logPeriode(afgerond).filter((d) => d.context.holiday === true).length
  if (periode.length >= 7) {
    const complete = periode.filter(
      (d) => d.body.weightKg != null && intakeKcal(d) > 0 && burned(d) > 0,
    ).length
    const pct = Math.round((complete / periode.length) * 100)
    if (pct < 70) {
      out.push({
        tag: 'warning',
        tagText: 'Volledigheid',
        title: `${pct}% van je dagen is volledig gelogd`,
        body:
          `${complete} van ${periode.length} dagen sinds je begon met loggen hebben gewicht, voeding én verbranding. De verbanden hierboven worden pas betrouwbaar als dat richting de 80% gaat — met gaten weet je niet of een patroon echt is of een meetfout.` +
          (vakantiedagen > 0
            ? ` ${s(vakantiedagen, 'vakantiedag telt', 'vakantiedagen tellen')} hier niet in mee.`
            : ''),
      })
    }
  }

  return out
}

/** Na dit tijdstip telt je laatste maaltijd als laat (21:30). */
const LAAT_ETEN = 21 * 60 + 30
/**
 * Hoeveel punten de bandscore minstens moet verschillen. De score loopt tot 100,
 * maar nachten liggen in de praktijk dicht bij elkaar, dus vijf punten is al een
 * merkbaar verschil. De oude grens (0,5 op een cijfer van 1 tot 5) omrekenen zou
 * 12,5 punten geven; dat is een andere schaal en geen vertaling.
 */
export const MIN_SCOREVERSCHIL = 5

/**
 * Laat eten tegenover de bandscore van de nacht erna.
 *
 * De nacht van een dag is de nacht die eraan voorafging: Mi Fitness zet hem op
 * de datum waarop je wakker werd, en je plakt hem die ochtend. De maaltijd die
 * erbij hoort is dus die van gisteravond.
 *
 * Oude eigen cijfers (1-5) doen niet mee. Naast de vijf punten moet het verschil
 * ook twee keer zijn eigen standaardfout zijn: met drie nachten in een groep
 * haalt toeval vijf punten makkelijk. Minder dan acht nachten: niets.
 */
export function laatEtenInzicht(days: DayEntry[]): Insight | null {
  const opDatum = new Map(days.map((d) => [d.date, d]))
  const laat: number[] = []
  const vroeg: number[] = []
  for (const d of days) {
    const gisteren = opDatum.get(shiftISO(d.date, -1))
    const laatste = gisteren ? lastMealMinutes(gisteren) : null
    if (d.sleep.score == null || laatste == null) continue
    ;(laatste >= LAAT_ETEN ? laat : vroeg).push(d.sleep.score)
  }
  if (laat.length + vroeg.length < 8 || laat.length < 3 || vroeg.length < 3) return null
  const verschil = mean(laat) - mean(vroeg)
  // Steekproefvariantie per groep (n-1), anders is de fout bij drie nachten te klein.
  const fout = Math.sqrt(stdev(laat) ** 2 / (laat.length - 1) + stdev(vroeg) ** 2 / (vroeg.length - 1))
  if (Math.abs(verschil) < MIN_SCOREVERSCHIL || Math.abs(verschil) < 2 * fout) return null
  return {
    tag: verschil < 0 ? 'warning' : 'neutral',
    tagText: 'Laat eten',
    title: verschil < 0 ? 'Na laat eten is je slaapscore lager' : 'Laat eten lijkt je slaapscore niet te drukken',
    body:
      `Na ${s(laat.length, 'avond', 'avonden')} met eten na 21:30 gaf je band die nacht gemiddeld ${Math.round(mean(laat))} van 100, ` +
      `tegen ${Math.round(mean(vroeg))} na ${s(vroeg.length, 'avond', 'avonden')} met een vroegere laatste maaltijd. ` +
      'De score telt vermoedelijk ook je slaapduur mee, dus later naar bed gaan kan dit deels verklaren. Een verband, geen bewijs.',
  }
}

/* ------------------------ duiding bij de gemiddelden ------------------------ */

export type PeriodeDuiding = { titel: string; tekst: string; toon: Insight['tag'] }

/**
 * Uitleg bij de kale gemiddelden op Trends. Drie regels, over de periode dat je
 * werkelijk logt -- niet over alle dagen in de app, want daar zit een
 * geimporteerde weeggeschiedenis van honderden dagen in zonder voeding, water
 * of slaap. En zonder vandaag, want een lopend dagtotaal is geen hele dag.
 */
export function periodeDuiding(
  dagen: DayEntry[],
  profile: Profile,
): { periode: string; duidingen: PeriodeDuiding[] } {
  const gelogd = logPeriode(afgeslotenDagen(dagen))
  const weken = wekenSpan(gelogd)
  const duidingen: PeriodeDuiding[] = []

  const periode =
    gelogd.length === 0
      ? 'Nog geen gelogde dagen in deze periode.'
      : `Gerekend over ${s(gelogd.length, 'gelogde dag', 'gelogde dagen')} sinds ${
          gelogd[0].date.split('-').reverse().join('-')
        }, vandaag niet meegeteld omdat die nog loopt.`

  // ---------- slaap ----------
  const reeks = slaapReeks(gelogd, 3)
  if (reeks) {
    const slaap = reeks.nachten.map((d) => sleepHours(d)!)
    const gem = mean(slaap)
    const kort = slaap.filter((h) => h < 7).length
    duidingen.push({
      titel: `Slaap: gemiddeld ${nf(gem, 1)} uur${reeks.gemeten ? '' : ' in bed'}`,
      toon: gem >= 7 ? 'positive' : 'warning',
      tekst:
        (gem >= 7
          ? `Boven de richtlijn van zeven uur, op ${s(slaap.length, 'nacht', 'nachten')}. Dat is de basis waar je herstel en je eetlust op draaien.`
          : `${kort} van de ${slaap.length} nachten onder de zeven uur. Kort slapen verhoogt je eetlust en verlaagt je herstel — maar het is niet altijd een knop waar je vrij aan kunt draaien. Waar het wel kan helpt een vast tijdstip van naar bed gaan meer dan een uur extra in het weekend.`) +
        (reeks.gemeten ? ' Gemeten door je band.' : '') +
        (reeks.overstap ? ` ${reeks.overstap}` : ''),
    })
  }

  // ---------- water ----------
  const water = gelogd.map(vochtMl).filter((w): w is number => w != null)
  if (water.length >= 3) {
    const gem = mean(water)
    const doel = profile.fluidGoalMl
    const gehaald = water.filter((w) => w >= doel).length
    duidingen.push({
      titel: `Vocht, water plus drankjes zonder alcohol: gemiddeld ${Math.round(gem).toLocaleString('nl-NL')} ml`,
      toon: gem >= doel * 0.9 ? 'positive' : 'warning',
      tekst: `Vochtdoel gehaald op ${gehaald} van de ${s(water.length, 'gelogde dag', 'gelogde dagen')} (vochtdoel ${doel.toLocaleString('nl-NL')} ml). ${
        gem >= doel * 0.9
          ? 'Genoeg drinken houdt je wegingen ook rustiger: een deel van je dagschommeling is simpelweg vochtbalans.'
          : 'Te weinig drinken maakt je weegschaal grilliger — vocht is verreweg de grootste bron van dagverschillen — en op een zaalvoetbaldag heb je meer nodig dan op een kantoordag.'
      }`,
    })
  }

  // ---------- balans en verbranding ----------
  const heleDagen = gelogd.filter((d) => burned(d) > 0 && intakeKcal(d) > 0)
  if (heleDagen.length >= 3) {
    const balansen = heleDagen.map((d) => intakeKcal(d) - burned(d))
    const gem = mean(balansen)
    const perWeek = (gem * 7) / KCAL_PER_KG
    const verbrand = mean(heleDagen.map(burned))
    duidingen.push({
      titel: `Caloriebalans: gemiddeld ${gem < 0 ? '−' : '+'}${Math.abs(Math.round(gem))} kcal per dag`,
      toon: Math.abs(gem) < 100 ? 'neutral' : gem < 0 ? 'positive' : 'warning',
      tekst: `Over ${s(heleDagen.length, 'dag', 'dagen')} waarop zowel je voeding als je verbranding compleet is — dat is de enige set waarop dit iets betekent. Je verbrandde daarop gemiddeld ${Math.round(
        verbrand,
      ).toLocaleString('nl-NL')} kcal. Bij dit tempo hoort ongeveer ${nf(Math.abs(perWeek), 2)} kg ${
        perWeek < 0 ? 'verlies' : 'aankomst'
      } per week. Zegt je weegschaal iets anders, geloof dan de weegschaal: porties worden vaker onderschat dan overschat.`,
    })
  } else if (gelogd.length >= 5) {
    duidingen.push({
      titel: 'Caloriebalans: nog niet te zeggen',
      toon: 'neutral',
      tekst: `Een balans vraagt dagen waarop zowel je voeding als je verbranding volledig is ingevuld; dat zijn er nu ${heleDagen.length}. Vanaf een dag of vijf komt hier een cijfer met een tempo per week te staan.`,
    })
  }

  // ---------- weken, alleen als context bij het bovenstaande ----------
  if (duidingen.length && gelogd.length >= 7) {
    const minuten = Math.round(
      gelogd.reduce((sum, d) => sum + Math.max(workoutMinutes(d), d.exerciseMin ?? 0), 0) / weken,
    )
    duidingen.push({
      titel: `Beweging: ongeveer ${minuten} minuten per week`,
      toon: minuten >= profile.exerciseGoalWeek ? 'positive' : 'warning',
      tekst: `Gerekend over ${nf(weken, 1)} ${weken < 2 ? 'week' : 'weken'} sinds je eerste gelogde dag, tegen een doel van ${profile.exerciseGoalWeek} minuten.`,
    })
  }

  return { periode, duidingen }
}