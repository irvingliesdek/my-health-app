/**
 * Herkenning van een geplakte nacht uit Mi Fitness, en wat de app ermee doet:
 * opslaan, wissen, samenvoegen, syncen en de inzichten.
 *
 * Alle waarden zijn verzonnen; deze repo is openbaar.
 *
 * Gebruik: npm run test-mifitness
 */
import 'fake-indexeddb/auto'
import { getDatabase, ref, set } from 'firebase/database'
import { initializeApp } from 'firebase/app'
import { botsingen, heeftBand, duurTekst, metBand, naKlembordBand, parseMiFitness, plakHints, voegPlakToe, zonderBand, type BandUitslag, type BandWaarden } from '../src/lib/mifitness'
import { duurGemeten, sleepHours, slaapReeks, slaapSoorten } from '../src/lib/derive'
import { exportAll, getDay, importAll, mergeDay, putDay } from '../src/lib/db'
import { zonderUndefined } from '../src/lib/firebase'
import { generateInsights, laatEtenInzicht, periodeDuiding } from '../src/lib/insights'
import { sleepNote } from '../src/lib/goals'
import { claudeSummary } from '../src/lib/share'
import { defaultProfile, emptyDay, normalizeDay, type DayEntry, type Sleep } from '../src/types'

let gezakt = 0
const eis = (wat: string, waar: boolean, extra?: unknown) => {
  console.log(`${waar ? 'ok  ' : 'FOUT'}  ${wat}`)
  if (!waar) {
    gezakt++
    if (extra !== undefined) console.log('      ', JSON.stringify(extra))
  }
}
const UUR = Math.round((385 / 60) * 1e5) / 1e5

// ---------------------------------------------------------------- teksten
const KOP = ['07:41', '88', 'Sleep', '12/31/2026', 'D W M', 'Good', 'Higher than 61% of peers', '77']
const VOET = [
  'Good overall sleep quality last night but with 2 concerns worth noting',
  'Only 6hrs 25m of sleep, i.e. not quite enough More >',
  'Sleep', '6 hrs 25 mins', 'Source: Xiaomi Smart Band 11 Active', 'Deep Light REM Wake-ups',
]
const KAART: [string, string, string][] = [
  ['6 hrs 25 mins', 'Slightly low', 'Time >'],
  ['00:42', 'Late', 'Fell asleep >'],
  ['24%', '', 'Deep sleep >'],
  ['2 rep', '', 'Wake-ups >'],
  ['97%', '', 'Sleep efficiency >'],
]
const tekst = (raster: string[], kop = KOP, voet = VOET) => [...kop, ...raster, ...voet].join('\n')
const perKaartje = (k = KAART) => k.flatMap((r) => r.filter(Boolean))
const perRij = (k = KAART, eenRegel = false) => {
  const uit: string[] = []
  for (let i = 0; i < k.length; i += 3) {
    const rij = k.slice(i, i + 3)
    for (const kol of [0, 1, 2]) {
      const cellen = rij.map((r) => r[kol]).filter(Boolean)
      if (cellen.length) uit.push(...(eenRegel ? [cellen.join(' ')] : cellen))
    }
  }
  return uit
}
const ALLES: BandWaarden = { hours: UUR, asleep: '00:42', score: 77, deepPct: 24, awakenings: 2 }
const gelijk = (a: BandWaarden, b: BandWaarden) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
const controleer = (naam: string, t: string, verwacht: BandWaarden = ALLES) => {
  const u = parseMiFitness(t)
  eis(naam, gelijk(u.waarden, verwacht) && u.datum === '2026-12-31', u)
  return u
}

controleer('per kaartje', tekst(perKaartje()))
controleer('per rij', tekst(perRij()))
controleer('per rij, elke rij op één regel', tekst(perRij(KAART, true)))
const zonderBadge = KAART.map(([w, , l]) => [w, '', l] as [string, string, string])
controleer('zonder badges, per kaartje', tekst(perKaartje(zonderBadge)))
controleer('zonder badges, per rij', tekst(perRij(zonderBadge)))
const andereBadge = KAART.map(([w, , l]) => [w, 'Needs attention', l] as [string, string, string])
controleer('andere badges, per kaartje', tekst(perKaartje(andereBadge)))
controleer('andere badges, per rij op één regel', tekst(perRij(andereBadge, true)))
controleer('alle waarden eerst, dan alle labels', tekst([...KAART.map((k) => k[0]), ...KAART.map((k) => k[2])]))
controleer('Windows-regeleinden', tekst(perKaartje()).replace(/\n/g, '\r\n'))
controleer('Unicode-regelscheiding', tekst(perRij()).replace(/\n/g, '\u2028'))
controleer('harde spaties', tekst(perRij()).replace(/(\d) (hrs|mins|rep)/g, '$1\u00a0$2'))
controleer('"Good 77" op één regel', tekst(perRij()).replace('Good\nHigher than 61% of peers\n77', 'Good 77\nHigher than 61% of peers'))
controleer('"61% of peers" over twee regels', tekst(perRij()).replace('61% of', '61%\nof'))
controleer('batterij met procentteken', tekst(perKaartje()).replace('\n88\n', ' 45%\n'))
{
  const u = parseMiFitness(tekst(perKaartje()))
  eis('volledige tekst: geen waarschuwingen, alleen opgestaan niet gevonden', u.waarschuwingen.length === 0 && u.nietGevonden.join() === 'wake', u)
}
controleer(
  'Nederlandse labels, per rij',
  [
    '07:41', '88', 'Slaap', '31-12-2026', 'D W M', 'Goed', 'Hoger dan 61% van je leeftijdsgenoten', '77',
    '6 uur 25 min', '00:42', '24%', 'Slaaptijd', 'In slaap gevallen', 'Diepe slaap', '2 keer', '97%', 'Keer wakker', 'Slaapefficiëntie',
  ].join('\n'),
)

// ---------------------------------------------------------------- duur
const duur = (w: string) => {
  const s = (t: string) => t.replace('6 hrs 25 mins', w)
  return parseMiFitness(tekst(perKaartje(KAART.map((k) => [s(k[0]), k[1], k[2]])), KOP, VOET.map(s))).waarden.hours
}
eis('alleen uren', duur('7 hrs') === 7)
eis('alleen minuten', duur('45 mins') === 0.75)
eis('1 hr 5 min', duur('1 hr 5 min') === Math.round((65 / 60) * 1e5) / 1e5)
eis('aaneen: 6hrs 25m', duur('6hrs 25m') === UUR)
eis('de minuten blijven heel', duurTekst(UUR) === '6 uur 25 min')
{
  const half = tekst(perKaartje()).replace(/6 hrs 25 mins/g, '6 hrs 25')
  const u = parseMiFitness(half)
  eis('half gelezen duur (6 hrs 25) wordt geen 6 uur', u.waarden.hours == null && u.waarschuwingen.length > 0, u)
  const v = parseMiFitness(tekst(perKaartje()).replace(/6 hrs 25 mins/g, 'G hrs 25 mins'))
  eis('onleesbaar uur (G hrs 25 mins) wordt geen 25 minuten', v.waarden.hours == null, v)
  const w = parseMiFitness(tekst(perKaartje()).replace('6 hrs 25 mins', '8 hrs 25 mins'))
  eis('twee verschillende duren: leeg en gemeld', w.waarden.hours == null && w.waarschuwingen.length === 1, w)
}

// ---------------------------------------------------------------- ontbrekend
KAART.forEach((weg, i) => {
  if (i === 4) return
  const veld = (['hours', 'asleep', 'deepPct', 'awakenings'] as const)[i]
  for (const [naam, maak] of [['kaartje', perKaartje], ['rij', perRij]] as const) {
    // De hele kaart weg, en apart alleen de waarde weg (Live Text las hem niet).
    for (const [hoe, k] of [
      ['kaart', KAART.filter((x) => x !== weg)],
      ['waarde', KAART.map((x) => (x === weg ? (['', x[1], x[2]] as [string, string, string]) : x))],
    ] as const) {
      const voet = i === 0 ? [] : VOET
      const { [veld]: _, ...rest } = ALLES
      controleer(`${veld} ontbreekt (${hoe}, per ${naam}): leeg, de rest klopt`, tekst(maak([...k]), KOP, voet), rest)
    }
  }
})
{
  const { score: _, ...rest } = ALLES
  controleer('score ontbreekt: niet de batterij, peers of concerns', tekst(perRij(), KOP.slice(0, -1)), rest)
}

// ---------------------------------------------------------------- statusbalk
{
  const u = parseMiFitness(tekst(perKaartje(KAART.map((k) => (k[0] === '00:42' ? ['', k[1], k[2]] : k)))))
  eis('klok uit de statusbalk wordt geen inslaaptijd', u.waarden.asleep == null && u.waarden.wake == null, u)
  const v = parseMiFitness(['07:41', 'Fell asleep >'].join('\n'))
  eis('klok zonder kop telt niet', v.waarden.asleep == null, v)
}

// ---------------------------------------------------------------- opgestaan
const metWake: BandWaarden = { ...ALLES, wake: '07:13' }
controleer('bereik onder de grafiek', tekst(perRij(), KOP, [...VOET, '00:42 - 07:13']), metWake)
controleer('bereik met gedachtestreepje', tekst(perKaartje(), KOP, [...VOET, '00:42 – 07:13']), metWake)
controleer('begin- en eindtijd los onder de grafiek', tekst(perRij(), KOP, [...VOET, '00:42', '07:13']), metWake)
controleer('met de datum erbij', tekst(perRij(), KOP, [...VOET, '12/31 00:42', '12/31 07:13']), metWake)
controleer('label Woke up op dezelfde regel', tekst(perRij(), KOP, [...VOET, 'Woke up 07:13']), metWake)
controleer('uurstreepjes onder de grafiek zijn geen opstaantijd', tekst(perRij(), KOP, [...VOET, '00:42', '03:00', '05:00', '07:13']))
controleer('één losse tijd onder de grafiek telt niet', tekst(perRij(), KOP, [...VOET, '07:13']))
controleer('twee tijden die niet bij de duur passen tellen niet', tekst(perRij(), KOP, [...VOET, '00:42', '04:00']))
{
  const u = controleer('bereik met een andere begintijd: leeg', tekst(perRij(), KOP, [...VOET, '23:30 - 07:13']))
  eis('en dat wordt gemeld', u.waarschuwingen.some((w) => w.tekst.includes('23:30')))
}

// ---------------------------------------------------------------- twee screenshots
// Screenshot 1: bovenaan, met score. Screenshot 2: verder naar beneden, met onder de
// grafiek nog eens "Fell asleep" en dan "Woke up". Daar ontbreken Good, peers en score.
const { score: _score, ...ZONDER_SCORE } = metWake
const KOP2 = ['07:42', '87', 'Sleep', '12/31/2026', 'D W M']
const GRAFIEK: Record<string, string[]> = {
  'per kaartje': ['00:42', 'Fell asleep', '07:13', 'Woke up'],
  'per rij': ['00:42 07:13', 'Fell asleep Woke up'],
  los: ['00:42', '07:13', 'Fell asleep', 'Woke up'],
}
const RASTER: Record<string, string[]> = {
  'per kaartje': perKaartje(),
  'per rij': perRij(),
  'per rij op één regel': perRij(KAART, true),
}
/** Een melding "niet ingevuld" bij een veld dat wel gevuld is, mag nooit. */
const eerlijk = (u: BandUitslag) =>
  u.waarschuwingen.every((w) => u.waarden[w.veld] == null) && (u.waarden.wake == null || !JSON.stringify(u.waarschuwingen).includes('Opgestaan'))
for (const [r, raster] of Object.entries(RASTER))
  for (const [g, grafiek] of Object.entries(GRAFIEK)) {
    const naam = `tweede screenshot, raster ${r}, grafiek ${g}`
    const u = controleer(naam, tekst(raster, KOP2, [...VOET, ...grafiek]), ZONDER_SCORE)
    eis(`${naam}: geen waarschuwing`, u.waarschuwingen.length === 0, u)
    const v = parseMiFitness(tekst(raster, ['07:42', '87', 'Sleep'], [...VOET, ...grafiek]))
    eis(`${naam}, datum uit beeld: zelfde waarden, geen score`, gelijk(v.waarden, ZONDER_SCORE) && v.waarschuwingen.length === 0, v)
  }
for (const [wat, onder] of [
  ['een derde tijd', ['00:42', 'Fell asleep', '03:00', '07:13', 'Woke up']],
  ['een andere inslaaptijd onder de grafiek', ['00:52', 'Fell asleep', '07:13', 'Woke up']],
  ['een bereik dat iets anders zegt dan het label', ['00:42 - 07:43', 'Woke up 07:13']],
  ['een goed bereik naast een onmogelijke Woke up', ['00:42 - 07:13', 'Woke up 04:00']],
] as [string, string[]][]) {
  const u = parseMiFitness(tekst(perRij(), KOP2, [...VOET, ...onder]))
  eis(`echte twijfel (${wat}): leeg en gemeld`, u.waarden.wake == null && u.waarschuwingen.length > 0 && eerlijk(u), u)
}
{
  const u = parseMiFitness(tekst(perRij(), KOP2, [...VOET, '00:42 - 07:13', '03:00', '07:13', 'Woke up']))
  eis('het bereik geeft uitsluitsel: gevuld, dus geen waarschuwing', u.waarden.wake === '07:13' && u.waarschuwingen.length === 0, u)
}

// ---------------------------------------------------------------- echte vorm
// De volgorde en de losse tekens zoals Live Text ze op de iPhone gaf: "D W M" over
// drie regels, de datum met een streepje erachter, duur en inslaaptijd op één regel.
// De waarden zijn verzonnen.
{
  const u = parseMiFitness(
    "09:41:\n100'\nSleep\n01/05/2027-\n:\nD\nW\nM\nGood\nHigher than 64% of peers\n78\n7 hrs 12 mins 23:48\nTime ›\nFell asleep >\n3 reps\nWake-ups ›\n96%\nSleep efficiency ›\n27%\nDeep sleep ›\nOptimal sleep quality last night, with all metrics normal More ›\nSleep O\n7 hrs 12 mins\nSource:\nXiaomi Smart Band 11 Active\nDeep\nLight\nREM\n) Wake-ups\n23:48\nFell asleep\n07:17\nWoke up",
  )
  const verwacht: BandWaarden = { hours: 7.2, asleep: '23:48', wake: '07:17', score: 78, deepPct: 27, awakenings: 3 }
  eis('vorm van de iPhone: alle zes velden en de datum', gelijk(u.waarden, verwacht) && u.datum === '2027-01-05', u)
  eis('vorm van de iPhone: geen waarschuwingen, niets gemist', u.waarschuwingen.length === 0 && u.nietGevonden.length === 0, u)
}

// ---------------------------------------------------------------- aanvullen
{
  const een = parseMiFitness(tekst(perKaartje()))
  const twee = parseMiFitness(tekst(perRij(), KOP2, [...VOET, ...GRAFIEK['per rij']]))
  const opslaan = (...us: BandUitslag[]) => us.reduce<Sleep>((s, u) => metBand(s, u.waarden), {})
  const samen = (...us: BandUitslag[]) => us.reduce<ReturnType<typeof voegPlakToe> | null>((s, u) => voegPlakToe(s, u), null)!
  const volledig = { ...metWake, source: 'band' } as BandWaarden
  eis('opslaan tussendoor, score eerst: alle zes velden', gelijk(opslaan(een, twee), volledig), opslaan(een, twee))
  eis('opslaan tussendoor, opstaantijd eerst: hetzelfde', gelijk(opslaan(twee, een), volledig), opslaan(twee, een))
  for (const [naam, s] of [['score eerst', samen(een, twee)], ['opstaantijd eerst', samen(twee, een)]] as const)
    eis(`zonder tussendoor op te slaan, ${naam}: alle zes velden, niets botst`, gelijk(s.waarden, metWake) && !s.onderling.length && !s.nietGevonden.length && !s.waarschuwingen.length && s.datum === '2026-12-31', s)

  // hints
  const hint = (s: Sleep) => plakHints(s).join(' ')
  eis('na de score: hint over de opstaantijd', hint(opslaan(een)).includes('onder de grafiek') && !hint(opslaan(een)).includes('bovenaan'))
  eis('na de opstaantijd: hint over de score', hint(opslaan(twee)).includes('bovenaan') && !hint(opslaan(twee)).includes('onder de grafiek'))
  eis('hint zegt dat er niets gewist wordt', hint(opslaan(een)).includes('wist niets'))
  eis('na beide: geen hint', plakHints(opslaan(een, twee)).length === 0 && plakHints(opslaan(twee, een)).length === 0)
  eis('bij twijfel geen "scrol verder"', plakHints(opslaan(een), [{ veld: 'wake', tekst: 'x' }]).length === 0)

  // tegenspraak
  eis('gelijke waarden botsen niet', botsingen(opslaan(een), twee.waarden).length === 0)
  const ander: BandUitslag = { ...twee, waarden: { ...twee.waarden, hours: 7, asleep: '23:55' } }
  const b = botsingen(opslaan(een), ander.waarden)
  eis('andere duur en inslaaptijd dan opgeslagen: beide getoond', b.map((x) => `${x.veld} ${x.was}>${x.wordt}`).join() === 'hours 6 uur 25 min>7 uur,asleep 00:42>23:55', b)
  const s = samen(een, ander)
  eis('twee plakbeurten spreken elkaar tegen: getoond', s.onderling.map((x) => x.veld).join() === 'hours,asleep' && s.waarden.score === 77, s)
  eis('de tegenspraak blijft staan na nog een plakbeurt', samen(een, ander, ander).onderling.length === 2)
  const morgen = samen(een, { ...twee, datum: '2027-01-01' })
  eis('andere datum: niet samengevoegd, wel gemeld', morgen.waarden.score == null && !!morgen.melding?.includes('31-12-2026'), morgen)
  const rommel = samen(een, parseMiFitness('melk'))
  eis('rommel na een goede plakbeurt wist die niet', gelijk(rommel.waarden, ALLES) && !!rommel.melding, rommel)
  const vaag = parseMiFitness(tekst(perRij(), KOP2, [...VOET, '03:00', '07:13', 'Woke up']))
  eis('duidelijk screenshot heft twijfel van het andere op', vaag.waarschuwingen.length === 1 && samen(vaag, twee).waarschuwingen.length === 0 && samen(twee, vaag).waarschuwingen.length === 0, vaag)
}

// ---------------------------------------------------------------- datum
const datum = (d: string) => parseMiFitness(tekst(perRij()).replace('12/31/2026', d)).datum
eis('MM/DD/YYYY', datum('11/04/2026') === '2026-11-04')
eis('31/12/2026 kan alleen DD/MM zijn', datum('31/12/2026') === '2026-12-31')
eis('04-11-2026 is DD-MM', datum('04-11-2026') === '2026-11-04')
eis('onmogelijke datum telt niet', datum('02/30/2026') == null)
eis('zonder datum: geen datum, waarden wel', (() => {
  const u = parseMiFitness(tekst(perRij(), KOP.filter((r) => r !== '12/31/2026')))
  return u.datum == null && u.waarden.hours === UUR && u.waarden.score === 77
})())

// ---------------------------------------------------------------- rommel
for (const t of [
  'Boodschappen: 2 melk, 24% korting, 07:41',
  'Hallo, dit is geen nacht 12 34',
  'Weight\n76.15kg\nBody Fat\n21.8%\nVisceral Fat\n9.5',
  'I had 2 concerns about deep sleep after 45% of the time at 00:42',
])
  eis(`rommel levert niets op: "${t.slice(0, 30)}"`, Object.keys(parseMiFitness(t).waarden).length === 0, parseMiFitness(t))
eis('klembord geweigerd: tekstvak open', naKlembordBand(null).tekstvak)
eis('klembord met rommel: tekst blijft staan', naKlembordBand('melk').tekst === 'melk')
eis('klembord herkend: tekstvak dicht', !naKlembordBand(tekst(perRij())).tekstvak)

// ---------------------------------------------------------------- opslag
const dag = (date: string, sleep: Sleep, rest: Partial<DayEntry> = {}): DayEntry => ({ ...emptyDay(date), sleep, ...rest })
const oudeSlaap: Sleep = { bedtime: '23:50', wake: '07:20', quality: 4 }
const nacht = dag('2026-12-31', metBand(oudeSlaap, ALLES))
eis('meting is gemarkeerd en gaat voor', duurGemeten(nacht) && sleepHours(nacht) === UUR)
eis('inslaaptijd komt niet in naar bed', nacht.sleep.bedtime === '23:50' && nacht.sleep.asleep === '00:42')
eis('oud cijfer blijft staan', nacht.sleep.quality === 4)
{
  const w = zonderBand(nacht.sleep)
  eis('meting wissen: tijden en cijfer blijven, de duur rekent weer', !heeftBand(w) && sleepHours(dag('2026-12-31', w)) === 7.5 && w.quality === 4, w)
  const fout = zonderBand(metBand({}, metWake))
  eis('meting wissen zonder oude bedtijd: ook opgestaan weg, niets blijft over', Object.keys(fout).length === 0, fout)
  const cijfer = zonderBand(metBand({ quality: 4 }, metWake))
  eis('meting wissen zonder oude bedtijd: het oude cijfer blijft', JSON.stringify(cijfer) === '{"quality":4}', cijfer)
  eis('meting wissen met oude bedtijd: opgestaan blijft', w.bedtime === '23:50' && w.wake === '07:20', w)
  const vast = zonderBand({ hours: 8, wake: '07:20', score: 77 })
  eis('meting wissen: een duur die niet van de band komt blijft', JSON.stringify(vast) === '{"hours":8}', vast)
  eis('alleen een score maakt een oude duur niet gemeten', !duurGemeten(dag('2026-12-31', metBand({ hours: 8 }, { score: 77 }))))
}
await putDay(nacht)
const backup = JSON.parse(JSON.stringify(await exportAll()))
eis('back-up bevat de meting', JSON.stringify(backup.days[0].sleep) === JSON.stringify(nacht.sleep))
await importAll({ version: 1, days: [{ date: '2026-12-31', body: { weightKg: 70 } }] })
eis('import van alleen een weging laat de meting staan', (await getDay('2026-12-31'))?.sleep.score === 77)
{
  const leeg = mergeDay(dag('2026-12-31', {}), normalizeDay(backup.days[0]))
  eis('terugzetten van een back-up brengt alles terug', JSON.stringify(leeg.sleep) === JSON.stringify(nacht.sleep) || gelijk(leeg.sleep as BandWaarden, nacht.sleep as BandWaarden))
  const oud = { ...nacht, updatedAt: 1000 }
  const a = mergeDay({ ...dag('2026-12-31', { hours: 8 }), updatedAt: 2000 }, oud)
  eis('oudere bandexport stempelt een andere duur niet als gemeten', a.sleep.hours === UUR && a.sleep.source === 'band', a.sleep)
  const b = mergeDay(oud, { ...dag('2026-12-31', { hours: 8 }), updatedAt: 2000 })
  eis('nieuwer bestand zonder bron vervangt de gemeten duur niet', b.sleep.hours === UUR && b.sleep.source === 'band', b.sleep)
}
{
  const db = getDatabase(initializeApp({ databaseURL: 'https://test-default-rtdb.europe-west1.firebasedatabase.app' }))
  const komtDoor = (d: unknown) => {
    try {
      set(ref(db, 'test/dag'), d).catch(() => {})
      return true
    } catch {
      return false
    }
  }
  const d = dag('2026-12-31', { ...nacht.sleep, wake: undefined, deepPct: undefined })
  const schoon = zonderUndefined(d)
  eis('Firebase: lege bandvelden komen na opschonen door', komtDoor(schoon) && !komtDoor(d))
  eis('Firebase: de ingevulde bandvelden blijven', schoon.sleep.score === 77 && schoon.sleep.source === 'band' && schoon.sleep.asleep === '00:42')
}

// ---------------------------------------------------------------- inzichten
const datumNr = (i: number) => new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10)
const maaltijd = (time: string) => [{ id: time, name: 'Eten', kcal: 2000, time }]
const alleTekst = (ds: DayEntry[]) => JSON.stringify([generateInsights(ds, defaultProfile), sleepNote(ds), periodeDuiding(ds, defaultProfile)])

// Oude cijfers: laat eten hing hier sterk samen met een laag eigen cijfer.
const oud = Array.from({ length: 12 }, (_, i) =>
  dag(datumNr(i), { bedtime: '23:00', wake: '07:00', quality: i % 2 ? 2 : 5 }, { meals: maaltijd(i % 2 ? '22:30' : '18:30') }),
)
eis('oude cijfers alleen: geen laat-eten-inzicht', laatEtenInzicht(oud) == null && !alleTekst(oud).includes('Laat eten'))
eis('oude cijfers staan nergens meer als oordeel', !/4 of 5|slaapkwaliteit|van 5\b/.test(alleTekst(oud)))
eis('oude dagen: de tekst zegt hoeveel scorenachten nog nodig zijn', !!sleepNote(oud)?.text.includes('Nog 8 nachten'), sleepNote(oud))

// Bandnachten: de score hoort bij de maaltijd van de avond ervoor.
const score = (na: number, i: number): Sleep => ({ hours: 6.5, source: 'band', asleep: '00:10', score: na + (i % 3) })
const band = Array.from({ length: 13 }, (_, i) =>
  dag(datumNr(20 + i), score((i - 1) % 2 ? 65 : 80, i), { meals: maaltijd(i % 2 ? '22:30' : '18:30') }),
)
{
  const r = laatEtenInzicht(band)
  eis('bandscore: laat eten gekoppeld aan de nacht erna', r?.tag === 'warning' && r.body.includes('66 van 100') && r.body.includes('81'), r)
  const samen = laatEtenInzicht([...oud, ...band])
  eis('oude cijfers veranderen de uitkomst op de score niet', JSON.stringify(samen) === JSON.stringify(r), samen)
  eis('te weinig bandnachten: niets', laatEtenInzicht(band.slice(0, 7)) == null)
  const klein = band.map((d, i) => dag(d.date, score((i - 1) % 2 ? 75 : 78, i), { meals: d.meals }))
  eis('klein verschil: niets', laatEtenInzicht(klein) == null)
  const ruis = [60, 95, 62, 90, 88, 61, 93, 64, 89]
  const grillig = ruis.map((x, i) => dag(datumNr(20 + i), { score: x }, { meals: maaltijd(i % 3 ? '18:30' : '22:30') }))
  eis('verschil dat binnen de ruis valt: niets', laatEtenInzicht(grillig) == null, laatEtenInzicht(grillig))
}
eis('gemiddelde score telt alleen bandnachten', !!sleepNote([...oud, ...band])?.text.includes('over 13 nachten, van 65 tot 82'), sleepNote([...oud, ...band]))
eis('de cirkelredenering staat erbij', !!sleepNote(band)?.text.includes('telt je slaapduur vermoedelijk zelf al mee'))

// ---------------------------------------------------------------- overstap
{
  const beide = [...oud, ...band]
  const o = slaapSoorten(beide).overstap
  eis('overstap noemt de eerste bandnacht en beide gemiddelden', !!o?.includes('21-09-2026') && o.includes('6,5') && o.includes('8,0'), o)
  eis('één soort: geen vermelding', slaapSoorten(oud).overstap == null && slaapSoorten(band).overstap == null)
  eis('genoeg bandnachten: alleen die tellen', slaapReeks(beide, 5)?.nachten.length === 13)
  const kort = slaapReeks([...oud, ...band.slice(0, 2)], 5)
  eis('twee bandnachten trekken het gemiddelde in bed niet omlaag', kort?.gemeten === false && kort.nachten.length === 12)
  const eten = [...oud, ...band].map((d, i) => ({ ...d, meals: [{ id: 'x', name: 'Eten', kcal: i < 12 ? 2000 : 2600 }] }))
  eis('korte nachten versus eten: overstap wordt geen patroon', !alleTekst(eten).includes('korte nachten eet'), alleTekst(eten))
}

// ---------------------------------------------------------------- regelmaat
{
  const regel = (ds: DayEntry[]) => generateInsights(ds, defaultProfile).flatMap((s) => s.insights).find((i) => i.tagText === 'Regelmaat')
  eis('oude dagen: regelmaat op naar bed', !!regel(oud)?.title.includes('naar bed'), regel(oud))
  eis('genoeg inslaaptijden: daarop, en dat staat erbij', !!regel([...oud, ...band])?.body.includes('inslaapmoment van je band, over 13'), regel([...oud, ...band]))
  const paar = regel([...oud, ...band.slice(0, 3)])
  eis('drie inslaaptijden: nog op naar bed, niet gemengd', !!paar?.body.includes('naar bed ging, over 12'), paar)
}
eis('geen oordeel over diepe slaap', !/diepe slaap/i.test(alleTekst(band.map((d) => dag(d.date, { ...d.sleep, deepPct: 5 })))))

// ---------------------------------------------------------------- Claude-samenvatting
{
  const t = claudeSummary([oud[0], nacht], defaultProfile)
  const [a, b] = t.split('\n').filter((r) => /^2026-/.test(r) && r.includes(' | '))
  eis('samenvatting: oud cijfer herkenbaar als eigen cijfer', a.includes('eigen slaapcijfer 5/5') && !a.includes('band'), a)
  eis('samenvatting: meting, score, inslaaptijd en wakker', ['6.42', 'gemeten door band', 'bandscore 77/100', 'in slaap 00:42', '2x wakker'].every((x) => b.includes(x)) && !b.includes('eigen slaapcijfer'), b)
}

console.log(gezakt ? `\n${gezakt} test(s) gezakt` : '\nalles ok')
process.exit(gezakt ? 1 : 0)
