/**
 * Weekrapport: de afgelopen week (maandag t/m zondag) in een paar getallen.
 *
 * Bewust weinig: gewichtstrend, balans, vocht, alcohol en voetbal, en één
 * regel die trend en balans naast elkaar legt. Geen losse wegingen, geen
 * aanmoediging.
 *
 * Wat meetelt:
 * - Gewicht: het gemiddelde van de nuchtere ochtendwegingen (`weighIns`) in
 *   deze week tegen dat van de week ervoor, dus het 7-daags gemiddelde aan het
 *   eind van elke week. Per kalenderweek en niet per zeven wegingen: anders
 *   schuift bij een week met gaten de vorige week mee. Minder dan drie wegingen
 *   in een van de twee weken is te weinig: dan geen getal.
 * - Balans, vocht en water: gemiddelden over de afgesloten dagen (vandaag is
 *   een halve dag) zonder vakantiedagen, alleen over dagen waarop het bekend
 *   is, met het aantal dagen erbij.
 * - Alcohol en voetbal: tellingen over de hele week, vakantie inbegrepen: die
 *   dagen gebeurden gewoon. Wegingen op vakantie tellen ook mee; de weegschaal
 *   meet je lichaam, of je nu thuis bent of niet.
 */
import type { DayEntry, ISODate, Profile } from '../types'
import {
  alcoholDag,
  alcoholDrankjes,
  balance,
  nl,
  shiftISO,
  todayISO,
  vochtMl,
  voetbalDag,
  weighIns,
} from './derive'

/** Kcal in een kilo lichaamsvet (een halve kilo is 3850). */
export const KCAL_PER_KG = 7700
/** Minimaal aantal nuchtere wegingen per week voor een trendverschil. */
export const MIN_WEGINGEN = 3
/** Minimaal aantal dagen met balans om balans en trend te vergelijken. */
export const MIN_BALANSDAGEN = 4
/**
 * Hoeveel gemeten en verwachte weekverandering mogen verschillen voor ze
 * 'passen'. Een weekgemiddelde schuift door vocht en glycogeen al snel een paar
 * ons; kleiner dan dit is geen uitspraak waard. Eerst 0,4, maar dan gold een
 * balans van −400 per dag (−0,36 kg verwacht) met een stilstaande trend nog als
 * 'past bij elkaar', en dat is precies het geval dat het rapport moet zien.
 */
export const MARGE_KG = 0.25

export type Gemiddelde = { gem: number | null; dagen: number }

export type Weekrapport = {
  maandag: ISODate
  zondag: ISODate
  /** afgesloten dagen in de week waarvan er een entry is */
  dagen: number
  vakantiedagen: number
  gewicht:
    | { verschil: number; nu: number; vorige: number; wegingenNu: number; wegingenVorige: number }
    | { verschil: null; wegingenNu: number; wegingenVorige: number }
  balans: Gemiddelde
  vocht: Gemiddelde & { doel: number }
  water: Gemiddelde & { doel: number }
  alcohol: { dagen: number; drankjes: number; dagenZonderGelogdDrankje: number }
  voetbal: { dagen: number }
  duiding: string
}

const gemiddelde = (xs: number[]): Gemiddelde => ({
  gem: xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null,
  dagen: xs.length,
})

const kg = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${nl(Math.abs(n), 1)} kg`
const kcal = (n: number) =>
  `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n / 10) * 10).toLocaleString('nl-NL')} kcal`

function trendTekst(v: number): string {
  if (Math.abs(v) < 0.15) return 'je trend staat stil'
  return v < 0 ? `je trend daalt ${kg(Math.abs(v)).slice(1)}` : `je trend stijgt ${kg(v).slice(1)}`
}

function maakDuiding(r: Omit<Weekrapport, 'duiding'>): string {
  const vakantie =
    r.vakantiedagen > 0
      ? ` ${r.vakantiedagen} vakantiedag${r.vakantiedagen === 1 ? '' : 'en'} niet meegeteld in de gemiddelden.`
      : ''
  const g = r.gewicht
  if (g.verschil == null && r.balans.dagen < MIN_BALANSDAGEN)
    return `Te weinig wegingen en te weinig dagen met inname én verbranding om iets over deze week te zeggen.${vakantie}`
  if (g.verschil == null)
    return `Te weinig nuchtere wegingen (deze week ${g.wegingenNu}, de week ervoor ${g.wegingenVorige}; minimaal ${MIN_WEGINGEN} per week) om de balans aan de trend te toetsen.${vakantie}`
  if (r.balans.dagen < MIN_BALANSDAGEN || r.balans.gem == null)
    return `${cap(trendTekst(g.verschil))}, maar met ${r.balans.dagen} dag${r.balans.dagen === 1 ? '' : 'en'} met inname én verbranding is er geen balans om dat mee te vergelijken.${vakantie}`

  const verwacht = (r.balans.gem * 7) / KCAL_PER_KG
  const verschil = g.verschil - verwacht
  const balans = `je balans zegt ${kcal(r.balans.gem)} per dag (${kg(verwacht)} per week)`
  if (Math.abs(verschil) <= MARGE_KG)
    return `${cap(balans)} en ${trendTekst(g.verschil)}: dat past bij elkaar.${vakantie}`
  if (verschil > 0)
    return `${cap(balans)}, maar ${trendTekst(g.verschil)}: je verbranding wordt waarschijnlijk overschat, of er is eten niet gelogd.${vakantie}`
  return `${cap(balans)}, maar ${trendTekst(g.verschil)}: meer dan de balans verklaart, waarschijnlijk vocht en glycogeen. Kijk volgende week of het blijft.${vakantie}`
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * @param maandag de maandag van de week waarover het rapport gaat
 * @param vandaag telt niet mee in de gemiddelden (halve dag)
 */
export function weekrapport(
  days: DayEntry[],
  profile: Profile,
  maandag: ISODate,
  vandaag: ISODate = todayISO(),
): Weekrapport {
  const zondag = shiftISO(maandag, 6)
  const levend = days.filter((d) => !d.deleted)
  const week = levend.filter((d) => d.date >= maandag && d.date <= zondag && d.date < vandaag)
  const telt = week.filter((d) => d.context.holiday !== true)

  // Gewicht: kalenderweek tegen de kalenderweek ervoor.
  const vorigeMaandag = shiftISO(maandag, -7)
  const wegingen = weighIns(levend)
  const nuW = wegingen.filter((d) => d.date >= maandag && d.date <= zondag).map((d) => d.body.weightKg!)
  const vorW = wegingen
    .filter((d) => d.date >= vorigeMaandag && d.date < maandag)
    .map((d) => d.body.weightKg!)
  const gemNu = gemiddelde(nuW).gem
  const gemVor = gemiddelde(vorW).gem
  const gewicht: Weekrapport['gewicht'] =
    nuW.length >= MIN_WEGINGEN && vorW.length >= MIN_WEGINGEN && gemNu != null && gemVor != null
      ? {
          verschil: Math.round((gemNu - gemVor) * 100) / 100,
          nu: Math.round(gemNu * 100) / 100,
          vorige: Math.round(gemVor * 100) / 100,
          wegingenNu: nuW.length,
          wegingenVorige: vorW.length,
        }
      : { verschil: null, wegingenNu: nuW.length, wegingenVorige: vorW.length }

  const balans = gemiddelde(telt.map(balance).filter((b): b is number => b != null))
  const vocht = gemiddelde(telt.map(vochtMl).filter((v): v is number => v != null))
  const water = gemiddelde(telt.map((d) => d.waterMl).filter((v): v is number => v != null))

  const alcoholDagen = week.filter((d) => alcoholDag(d))
  const drankjesPerDag = alcoholDagen.map((d) => alcoholDrankjes(d).drankjes)

  const r: Omit<Weekrapport, 'duiding'> = {
    maandag,
    zondag,
    dagen: week.length,
    vakantiedagen: week.length - telt.length,
    gewicht,
    balans,
    vocht: { ...vocht, doel: profile.fluidGoalMl },
    water: { ...water, doel: profile.waterGoalMl },
    alcohol: {
      dagen: alcoholDagen.length,
      drankjes: drankjesPerDag.reduce((s, n) => s + n, 0),
      dagenZonderGelogdDrankje: drankjesPerDag.filter((n) => n === 0).length,
    },
    voetbal: { dagen: week.filter((d) => voetbalDag(d)).length },
  }
  return { ...r, duiding: maakDuiding(r) }
}
