/**
 * Controleert dat drankjes meetellen als vocht, naast de waterknoppen.
 *
 * Tot 1.26.0 telde alleen `day.waterMl`. Red Bull, Vitamin Well, bier en wijn
 * die je als item logt, telden niet mee, terwijl dat gemiddeld ruim een liter
 * per dag is. Het waterdoel en het waterinzicht keken daardoor naar ongeveer
 * de helft van wat je drinkt.
 *
 * Gebruik: npm run test-vocht
 */
import 'fake-indexeddb/auto'
import * as derive from '../src/lib/derive'
import { drankMl, mealVolume, volumeUitNaam, vochtMl } from '../src/lib/derive'
import { periodeDuiding } from '../src/lib/insights'
import { learnEffects } from '../src/lib/predict'
import { foodKey, hernoemItem, herstelSleutels, learnFromDay, type FoodItem } from '../src/lib/foods'
import { defaultProfile, emptyDay, type DayEntry, type Meal } from '../src/types'

let gezakt = 0
const eis = (wat: string, waar: boolean) => {
  console.log(`${waar ? 'ok  ' : 'FOUT'}  ${wat}`)
  if (!waar) gezakt++
}
let n = 0
const regel = (name: string, p: Partial<Meal> = {}): Meal => ({ id: `m${n++}`, name, kcal: 100, ...p })
const dag = (date: string, p: Partial<DayEntry> = {}): DayEntry => ({ ...emptyDay(date), ...p })

// 1. Volume uit de naam
eis('"Bier (fles 500 ml)" geeft 500', volumeUitNaam('Bier (fles 500 ml)') === 500)
eis('"Glas rode wijn (200 ml)" geeft 200', volumeUitNaam('Glas rode wijn (200 ml)') === 200)
eis('"Cola (fles 1,5 l)" geeft 1500', volumeUitNaam('Cola (fles 1,5 l)') === 1500)
eis('"Cola (fles 1.5 l)" geeft 1500', volumeUitNaam('Cola (fles 1.5 l)') === 1500)
eis('"Water (0,5 liter)" geeft 500', volumeUitNaam('Water (0,5 liter)') === 500)
eis('"Stëlz iced tea 0.0 (blikje 250 ml)" geeft 250, niet 0', volumeUitNaam('Stëlz iced tea 0.0 (blikje 250 ml)') === 250)
eis('"Tosti (2 sneetjes)" heeft geen volume', volumeUitNaam('Tosti (2 sneetjes)') === undefined)
eis('"Dubbele espresso met scheutje melk" heeft geen volume', volumeUitNaam('Dubbele espresso met scheutje melk') === undefined)
eis('"Patat" heeft geen volume', volumeUitNaam('Patat') === undefined)
eis('"Lasagne 5 lagen" is geen 5 liter', volumeUitNaam('Lasagne 5 lagen') === undefined)

// 2. Een ingevuld volume wint van de naam
eis('ingevuld volume wint van de naam', mealVolume(regel('Bier (fles 500 ml)', { volumeMl: 330 })) === 330)
eis('koffie zonder volume telt niet', mealVolume(regel('Koffie')) === 0)
eis('koffie met ingevuld volume telt wel', mealVolume(regel('Koffie', { volumeMl: 150 })) === 150)

// 3. Het aantal telt
eis('2× Bier (blik 330 ml) is 660', mealVolume(regel('Bier (blik 330 ml)', { qty: 2 })) === 660)

// 4. Daltotaal is water plus drankjes
const gewoon = dag('2026-09-10', {
  waterMl: 550,
  meals: [
    regel('Red Bull (blikje 250 ml)'),
    regel('Vitamin Well Reload (fles 500 ml)'),
    regel('Bier (blik 330 ml)'),
    regel('Tosti (2 sneetjes)'),
  ],
})
// Sinds 1.27.0 telt bier niet meer als vocht: alleen Red Bull en Vitamin Well.
eis('drankjes zonder alcohol: 250 + 500 = 750', drankMl(gewoon) === 750)
eis('vocht: 550 water + 750 drankjes = 1300', vochtMl(gewoon) === 1300)
eis('alleen drankjes, geen water: telt als drankjes', vochtMl(dag('2026-09-11', { meals: [regel('Cola (fles 500 ml)')] })) === 500)
eis('alleen bier, geen water: vocht onbekend', vochtMl(dag('2026-09-11', { meals: [regel('Bier (fles 500 ml)')] })) === undefined)
eis('alleen water telt gewoon', vochtMl(dag('2026-09-12', { waterMl: 1100 })) === 1100)

// 5. Lege dag is onbekend, geen 0
const leeg = dag('2026-09-13', { meals: [regel('Tosti (2 sneetjes)')] })
eis('dag zonder water en zonder drankjes is onbekend', vochtMl(leeg) === undefined)
eis('ook een helemaal lege dag is onbekend', vochtMl(dag('2026-09-14')) === undefined)
eis('waterMl 0 is wel een gelogde 0', vochtMl(dag('2026-09-15', { waterMl: 0 })) === 0)

// en een lege dag trekt het gemiddelde in de duiding niet omlaag
const duiding = periodeDuiding(
  [
    dag('2026-09-01', { waterMl: 1000 }),
    dag('2026-09-02', { waterMl: 1000, meals: [regel('Cola (blik 330 ml)', { qty: 3 }), regel('Bier (blik 330 ml)', { qty: 2 })] }),
    dag('2026-09-03', { meals: [regel('Tosti (2 sneetjes)')] }),
    dag('2026-09-04', { waterMl: 1030 }),
  ],
  defaultProfile,
)
const vochtRegel = duiding.duidingen.find((d) => d.titel.startsWith('Vocht'))
eis('duiding rekent met het totaal zonder bier en negeert de lege dag (gem. 1.340 ml)', vochtRegel?.titel.includes('1.340') === true)

// 6. Volume gaat mee naar de itemlijst, sleutels blijven hetzelfde
const koffie: FoodItem = { key: foodKey('Koffie'), name: 'Koffie', kcal: 5, uses: 3, lastUsed: 10 }
const metVolume = learnFromDay(dag('2026-09-16', { meals: [regel('Koffie', { kcal: 5, volumeMl: 150 })] }), [koffie])
eis('learnFromDay neemt een ingevuld volume over', metVolume.find((f) => f.key === 'koffie')?.volumeMl === 150)
const zonder = learnFromDay(dag('2026-09-17', { meals: [regel('Koffie', { kcal: 5 })] }), metVolume)
eis('een regel zonder volume wist het volume van het item niet', zonder.find((f) => f.key === 'koffie')?.volumeMl === 150)
eis('nog steeds één koffie in de lijst', zonder.filter((f) => f.key === 'koffie').length === 1)
const hernoemd = hernoemItem(zonder, 'koffie', 'Koffie (150 ml)')
const nieuw = hernoemd.items.find((f) => f.key === foodKey('Koffie (150 ml)'))
eis('hernoemen past de sleutel aan en houdt het volume', nieuw?.volumeMl === 150 && hernoemd.weg.includes('koffie'))
const { items } = herstelSleutels([
  { ...koffie, key: 'oude sleutel', volumeMl: undefined, lastUsed: 20 },
  { ...koffie, volumeMl: 200, lastUsed: 5 },
])
eis('samenvoegen houdt het volume van de oudere als de recente er geen heeft', items.length === 1 && items[0].volumeMl === 200)

// 7. Alcohol (1.27.0): telt niet als vocht, wel apart.
// Via de namespace, zodat dit tegen de oude code als FOUT telt in plaats van bij
// de import te klappen.
const d = derive as Record<string, any>
const isAlc = (m: Partial<Meal> & { name: string }) =>
  typeof d.isAlcohol === 'function' ? d.isAlcohol(m) === true : false
const isGeenAlc = (m: Partial<Meal> & { name: string }) =>
  typeof d.isAlcohol === 'function' ? d.isAlcohol(m) === false : false
const alc = (day: DayEntry) =>
  typeof d.alcoholDrankjes === 'function' ? (d.alcoholDrankjes(day) as { ml: number; drankjes: number }) : null

for (const naam of [
  'Glas rode wijn (150 ml)',
  'Bier (blik 330 ml)',
  'Bier (fles 500 ml)',
  'Stëlz hard iced tea (blikje 250 ml)',
  'Whiskey cola',
  'Witte wijn',
  'Rosé',
  'Prosecco',
  'Liefmans',
  'Gin tonic',
  'Biertje',
]) eis(`"${naam}" is alcohol`, isAlc({ name: naam }))
eis('"Ste\u0308lz" met los puntje (NFD) is ook alcohol', isAlc({ name: 'Ste\u0308lz hard iced tea' }))

for (const naam of [
  'Bier 0.0 (blik 330 ml)',
  'Bier 0,0',
  'Alcoholvrij bier',
  'Stëlz iced tea 0.0 (blikje 250 ml)',
  'Red Bull (blikje 250 ml)',
  'Vitamin Well Reload (fles 500 ml)',
  'Water',
  'Wijnazijn',
  'Bierworst',
  'Garnalencocktail',
  'Begin van de dag',
  'Cavatappi',
]) eis(`"${naam}" is geen alcohol`, isGeenAlc({ name: naam }))

eis('expliciet alcohol: false wint van de naam', isGeenAlc({ name: 'Bier (blik 330 ml)', alcohol: false }))
eis('expliciet alcohol: true wint van de naam', isAlc({ name: 'Red Bull (blikje 250 ml)', alcohol: true }))

const mix = dag('2026-09-20', {
  waterMl: 550,
  meals: [regel('Red Bull (blikje 250 ml)'), regel('Bier (blik 330 ml)')],
})
eis('vocht sluit alcohol uit: 550 + Red Bull 250 + bier 330 = 800', vochtMl(mix) === 800)
const a1 = alc(mix)
eis('alcohol apart: 330 ml, 1 drankje', a1?.ml === 330 && a1?.drankjes === 1)
const a2 = alc(dag('2026-09-21', { meals: [regel('Bier (blik 330 ml)', { qty: 2 })] }))
eis('2× bier van 330: 660 ml alcohol, 2 drankjes', a2?.ml === 660 && a2?.drankjes === 2)
const a3 = alc(dag('2026-09-22', { meals: [regel('Whiskey cola'), regel('Bier (blik 330 ml)', { alcohol: false })] }))
eis('whiskey cola zonder volume telt als drankje met 0 ml; bier met vinkje uit telt niet', a3?.ml === 0 && a3?.drankjes === 1)

// Het vinkje gaat mee naar de itemlijst en verandert niets aan sleutels of samenvoegen.
const bier: FoodItem = { key: foodKey('Bier 0.0'), name: 'Bier 0.0', kcal: 70, uses: 1, lastUsed: 1 }
const geleerd = learnFromDay(dag('2026-09-23', { meals: [regel('Bier 0.0', { kcal: 70, alcohol: true })] }), [bier])
const geleerdItem = geleerd.find((f) => f.key === foodKey('Bier 0.0')) as (FoodItem & { alcohol?: boolean }) | undefined
eis('learnFromDay neemt een gezet alcohol-vinkje over', geleerdItem?.alcohol === true && geleerd.length === 1)
const weer = learnFromDay(dag('2026-09-24', { meals: [regel('Bier 0.0', { kcal: 70 })] }), geleerd)
eis('een regel zonder vinkje wist het vinkje van het item niet', (weer[0] as { alcohol?: boolean }).alcohol === true)
const samen = herstelSleutels([
  { ...bier, key: 'oud', lastUsed: 20 },
  { ...bier, alcohol: false, lastUsed: 5 } as FoodItem,
])
eis('samenvoegen houdt het vinkje van de oudere als de recente er geen heeft', samen.items.length === 1 && (samen.items[0] as { alcohol?: boolean }).alcohol === false)

// Vochtdoel standaard 2300, waterdoel blijft een eigen veld.
eis('vochtdoel staat standaard op 2300', (defaultProfile as Record<string, unknown>).fluidGoalMl === 2300)

// 8. Alcoholdag (1.28.0): een gelogd alcoholisch drankje zet het vinkje Alcohol
// vanzelf aan, afgeleid zoals `voetbalDag`. Tot 1.27.0 telde alleen
// `context.alcohol`, dus een vergeten vinkje haalde de dag uit `learnEffects`.
const isAlcDag = (day: DayEntry) =>
  typeof d.alcoholDag === 'function' && d.alcoholDag(day) === true
const isGeenAlcDag = (day: DayEntry) =>
  typeof d.alcoholDag === 'function' && d.alcoholDag(day) === false
eis(
  'dag met "Glas rode wijn (150 ml)" en zonder vinkje is een alcoholdag',
  isAlcDag(dag('2026-10-01', { meals: [regel('Glas rode wijn (150 ml)')] })),
)
eis(
  'dag met alleen "Bier 0.0 (blik 330 ml)" is geen alcoholdag',
  isGeenAlcDag(dag('2026-10-02', { meals: [regel('Bier 0.0 (blik 330 ml)')] })),
)
const metVinkje = dag('2026-10-03')
metVinkje.context = { ...metVinkje.context, alcohol: true }
eis('dag met het vinkje en zonder drankje is een alcoholdag', isAlcDag(metVinkje))
eis('lege dag zonder vinkje is geen alcoholdag', isGeenAlcDag(dag('2026-10-04')))
eis(
  'bier met alcohol-vinkje uit op de regel is geen alcoholdag',
  isGeenAlcDag(dag('2026-10-05', { meals: [regel('Bier (blik 330 ml)', { alcohol: false })] })),
)

// learnEffects: 60 dagen rond 80 kg, elke vijfde dag een glas wijn gelogd
// zonder vinkje, en de ochtend erna 0,6 kg zwaarder. De factor alcohol moet
// die dagen zien.
{
  const reeks: DayEntry[] = []
  const start = new Date('2026-06-01T12:00:00Z')
  for (let i = 0; i < 60; i++) {
    const datum = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
    const drinkt = i % 5 === 2
    const naDrinken = i % 5 === 3
    // kleine vaste ruis, zodat de regressie een standaardfout heeft
    const ruis = [0.1, -0.15, 0.05, -0.05, 0.12, -0.08, 0.02][i % 7]
    const dg = dag(datum, { meals: drinkt ? [regel('Glas rode wijn (150 ml)')] : [] })
    dg.body = { ...dg.body, weightKg: Math.round((80 + ruis + (naDrinken ? 0.6 : 0)) * 100) / 100 }
    reeks.push(dg)
  }
  const effecten = learnEffects(reeks, reeks[reeks.length - 1].date)
  const alcEffect = effecten.find((e) => e.key === 'alcohol')
  eis(
    `learnEffects ziet een gelogd drankje als alcohol (${alcEffect ? `${alcEffect.kg} kg over ${alcEffect.days} dagen` : 'niet gevonden'})`,
    alcEffect != null && alcEffect.kg > 0.3 && alcEffect.days >= 10,
  )
}

console.log(gezakt === 0 ? '\nAlles goed.' : `\n${gezakt} controle(s) gezakt.`)
process.exit(gezakt === 0 ? 0 : 1)
