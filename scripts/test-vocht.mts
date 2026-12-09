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
import { drankMl, mealVolume, volumeUitNaam, vochtMl } from '../src/lib/derive'
import { periodeDuiding } from '../src/lib/insights'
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
eis('drankjes: 250 + 500 + 330 = 1080', drankMl(gewoon) === 1080)
eis('vocht: 550 water + 1080 drankjes = 1630', vochtMl(gewoon) === 1630)
eis('alleen drankjes, geen water: telt als drankjes', vochtMl(dag('2026-09-11', { meals: [regel('Bier (fles 500 ml)')] })) === 500)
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
    dag('2026-09-02', { waterMl: 1000, meals: [regel('Bier (blik 330 ml)', { qty: 3 })] }),
    dag('2026-09-03', { meals: [regel('Tosti (2 sneetjes)')] }),
    dag('2026-09-04', { waterMl: 1030 }),
  ],
  defaultProfile,
)
const vochtRegel = duiding.duidingen.find((d) => d.titel.startsWith('Vocht'))
eis('duiding rekent met het totaal en negeert de lege dag (gem. 1.340 ml)', vochtRegel?.titel.includes('1.340') === true)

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

console.log(gezakt === 0 ? '\nAlles goed.' : `\n${gezakt} controle(s) gezakt.`)
process.exit(gezakt === 0 ? 0 : 1)
