/**
 * Weekrapport (Inzichten, bovenaan): een week met bekende getallen levert die
 * getallen op, vakantiedagen tellen niet mee in de gemiddelden, vandaag telt
 * niet als volle dag, en zonder wegingen wordt er eerlijk niets gezegd.
 *
 * Gebruik: npm run test-weekrapport
 */
import { weekrapport } from '../src/lib/weekrapport'
import { defaultProfile, emptyDay, type DayEntry, type Meal } from '../src/types'

let gezakt = 0
const eis = (wat: string, waar: boolean, extra?: unknown) => {
  console.log(`${waar ? 'ok  ' : 'FOUT'}  ${wat}`)
  if (!waar) {
    gezakt++
    if (extra !== undefined) console.log('      ', JSON.stringify(extra))
  }
}
const ongeveer = (a: number | null | undefined, b: number, marge = 0.001) => a != null && Math.abs(a - b) < marge

let n = 0
const eten = (kcal: number, p: Partial<Meal> = {}): Meal => ({ id: `m${n++}`, name: 'Eten', kcal, ...p })
const dag = (date: string, p: Partial<DayEntry> = {}): DayEntry => ({ ...emptyDay(date), ...p })
const profiel = { ...defaultProfile, fluidGoalMl: 2300, waterGoalMl: 2000 }

// Week van maandag 30 november t/m zondag 6 december 2026; vandaag is maandag 7 december.
const MA = '2026-11-30'
const VANDAAG = '2026-12-07'
const datums = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']
const vorige = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']

/** Week ervoor: gemiddeld 80,0 kg. */
const vorigeWeek = vorige.map((d, i) => dag(d, { body: { weightKg: [80.2, 79.8, 80.0, 80.1, 79.9, 80.0, 80.0][i] } }))

/**
 * Deze week: gewicht gemiddeld 79,7 (−0,3), balans −500 elke dag (inname 2000,
 * verbranding 2500), water 2000 en een Red Bull van 250 ml (vocht 2250), op
 * woensdag twee bier (vinkje niet gezet: het drankje telt), op donderdag het
 * vinkje zonder drankje, voetbal op dinsdag (vinkje) en zaterdag (workout).
 */
function dezeWeek(): DayEntry[] {
  const gewichten = [79.9, 79.6, 79.8, 79.7, 79.6, 79.7, 79.6]
  return datums.map((d, i) => {
    const meals: Meal[] = [eten(2000), eten(110, { name: 'Red Bull (blik 250 ml)' })]
    meals[0].kcal = 2000 - 110
    if (i === 2) meals.push(eten(0, { name: 'Bier (fles 300 ml)', qty: 2 }))
    return dag(d, {
      restingKcal: 1800,
      activeKcal: 700,
      waterMl: 2000,
      meals,
      body: { weightKg: gewichten[i] },
      context: { football: i === 1 ? true : undefined, alcohol: i === 3 ? true : undefined },
      workouts: i === 5 ? [{ id: 'w', type: 'zaalvoetbal', minutes: 50 }] : [],
    })
  })
}

// 1. Een week met bekende data
{
  const r = weekrapport([...vorigeWeek, ...dezeWeek()], profiel, MA, VANDAAG)
  eis('zondag is maandag + 6', r.zondag === '2026-12-06')
  eis('zeven dagen geteld', r.dagen === 7, r.dagen)
  eis('gewicht: trend 80,0 → 79,7, verschil −0,3', r.gewicht.verschil != null && ongeveer(r.gewicht.verschil, -0.3, 0.006), r.gewicht)
  eis('gewicht: 7 en 7 wegingen', r.gewicht.wegingenNu === 7 && r.gewicht.wegingenVorige === 7)
  eis('balans: −500 per dag over 7 dagen', ongeveer(r.balans.gem, -500) && r.balans.dagen === 7, r.balans)
  eis('vocht: 2250 per dag (bier telt niet), doel 2300', ongeveer(r.vocht.gem, 2250) && r.vocht.dagen === 7 && r.vocht.doel === 2300, r.vocht)
  eis('water: 2000 per dag, doel 2000', ongeveer(r.water.gem, 2000) && r.water.doel === 2000, r.water)
  eis('alcohol: 2 dagen (drankje en vinkje)', r.alcohol.dagen === 2, r.alcohol)
  eis('alcohol: 2 drankjes, 1 dag zonder gelogd drankje', r.alcohol.drankjes === 2 && r.alcohol.dagenZonderGelogdDrankje === 1, r.alcohol)
  eis('voetbal: 2 dagen (vinkje en workout)', r.voetbal.dagen === 2, r.voetbal)
  eis('geen vakantiedagen', r.vakantiedagen === 0)
  // −500 × 7 / 7700 = −0,45 kg verwacht, −0,3 gemeten: binnen de marge
  eis('duiding: past bij elkaar', r.duiding.includes('past bij elkaar'), r.duiding)
  eis('duiding: noemt de balans', r.duiding.includes('−500 kcal'), r.duiding)
}

// 2. Balans −400, maar trend staat stil: verbranding overschat
{
  const week = dezeWeek().map((d) => ({ ...d, activeKcal: 600, body: { weightKg: 80.0 } }))
  const r = weekrapport([...vorigeWeek, ...week], profiel, MA, VANDAAG)
  eis('stilstaande trend: verschil 0', r.gewicht.verschil === 0, r.gewicht)
  eis('balans −400', ongeveer(r.balans.gem, -400), r.balans)
  eis(
    'duiding: verbranding waarschijnlijk overschat',
    r.duiding.includes('trend staat stil') && r.duiding.includes('overschat'),
    r.duiding,
  )
}

// 2b. Trend daalt veel harder dan de balans verklaart: vocht, geen conclusie
{
  const week = dezeWeek().map((d) => ({ ...d, activeKcal: 500, body: { weightKg: 79.0 } }))
  const r = weekrapport([...vorigeWeek, ...week], profiel, MA, VANDAAG)
  eis('balans −300, trend −1,0', ongeveer(r.balans.gem, -300) && ongeveer(r.gewicht.verschil, -1), r)
  eis('duiding: meer dan de balans verklaart', r.duiding.includes('trend daalt 1,0 kg') && r.duiding.includes('vocht'), r.duiding)
}

// 3. Vakantiedagen tellen niet mee in de gemiddelden
{
  const week = dezeWeek().map((d, i) =>
    i >= 5
      ? { ...d, waterMl: 500, activeKcal: 0, restingKcal: 1800, meals: [eten(3500)], context: { ...d.context, holiday: true } }
      : d,
  )
  const r = weekrapport([...vorigeWeek, ...week], profiel, MA, VANDAAG)
  eis('twee vakantiedagen', r.vakantiedagen === 2, r.vakantiedagen)
  eis('balans alleen over de vijf gewone dagen: −500', ongeveer(r.balans.gem, -500) && r.balans.dagen === 5, r.balans)
  eis('water alleen over de vijf gewone dagen: 2000', ongeveer(r.water.gem, 2000) && r.water.dagen === 5, r.water)
  eis('vocht alleen over de vijf gewone dagen: 2250', ongeveer(r.vocht.gem, 2250) && r.vocht.dagen === 5, r.vocht)
  eis('voetbal op vakantie telt wel (zaterdag)', r.voetbal.dagen === 2, r.voetbal)
  eis('duiding noemt de vakantiedagen', r.duiding.includes('2 vakantiedagen niet meegeteld'), r.duiding)
}

// 4. Geen wegingen: eerlijk zeggen dat er niets te zeggen valt
{
  const week = dezeWeek().map((d) => ({ ...d, body: {} }))
  const r = weekrapport(week, profiel, MA, VANDAAG)
  eis('geen trendverschil', r.gewicht.verschil == null && r.gewicht.wegingenNu === 0, r.gewicht)
  eis('duiding: te weinig wegingen', r.duiding.startsWith('Te weinig nuchtere wegingen'), r.duiding)
  eis('balans wordt wel gegeven', ongeveer(r.balans.gem, -500))

  const leeg = weekrapport([], profiel, MA, VANDAAG)
  eis('lege week: nul dagen, niets te zeggen', leeg.dagen === 0 && leeg.balans.gem == null && leeg.duiding.startsWith('Te weinig'), leeg)
}

// 5. Twee wegingen in een week is te weinig; avondwegingen tellen niet
{
  const week = dezeWeek().map((d, i) => ({ ...d, body: i < 2 ? d.body : { weightKg: 78, fasted: false } }))
  const r = weekrapport([...vorigeWeek, ...week], profiel, MA, VANDAAG)
  eis('twee nuchtere wegingen: geen trendverschil', r.gewicht.verschil == null && r.gewicht.wegingenNu === 2, r.gewicht)
}

// 6. Vandaag telt niet als volle dag
{
  // Lopende week: vandaag is zondag 6 december, met een halve dag (nog weinig verbranding).
  const week = dezeWeek()
  week[6] = { ...week[6], restingKcal: 900, activeKcal: 100, waterMl: 400, meals: [eten(1200)] }
  const r = weekrapport([...vorigeWeek, ...week], profiel, MA, '2026-12-06')
  eis('zes afgesloten dagen', r.dagen === 6, r.dagen)
  eis('balans zonder vandaag: −500 over 6 dagen', ongeveer(r.balans.gem, -500) && r.balans.dagen === 6, r.balans)
  eis('water zonder vandaag: 2000', ongeveer(r.water.gem, 2000) && r.water.dagen === 6, r.water)
}

// 7. Verwijderde dagen tellen nergens mee
{
  const week = dezeWeek()
  week[0] = { ...week[0], deleted: true }
  const r = weekrapport([...vorigeWeek, ...week], profiel, MA, VANDAAG)
  eis('verwijderde dag niet geteld', r.dagen === 6 && r.gewicht.wegingenNu === 6, r)
}

console.log(gezakt ? `\n${gezakt} test(s) gezakt` : '\nalles ok')
process.exit(gezakt ? 1 : 0)
