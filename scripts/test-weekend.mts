/**
 * Weekend-label (Context-kaart op Vandaag): weekendDag hoort zaterdag en zondag
 * aan te geven, ook rond de zomertijdwissel, en ongeacht de tijdzone van de
 * telefoon. new Date('YYYY-MM-DD') is UTC en schuift ten westen van Greenwich
 * een dag terug; daarom draaien we elke datum in meerdere tijdzones.
 *
 * Gebruik: npm run test-weekend
 */
import { execFileSync } from 'node:child_process'
import { weekendDag } from '../src/lib/derive'

let gezakt = 0
const eis = (wat: string, waar: boolean) => {
  console.log(`${waar ? 'ok  ' : 'FOUT'}  ${wat}`)
  if (!waar) gezakt++
}

const gevallen: [string, boolean, string][] = [
  ['2026-12-12', true, 'zaterdag'],
  ['2026-12-13', true, 'zondag'],
  ['2026-12-14', false, 'maandag'],
  ['2026-12-11', false, 'vrijdag'],
  ['2026-03-28', true, 'zaterdag voor de zomertijdwissel'],
  ['2026-03-29', true, 'zondag van de zomertijdwissel'],
  ['2026-03-30', false, 'maandag na de zomertijdwissel'],
  ['2026-10-25', true, 'zondag van de wintertijdwissel'],
  ['2026-10-26', false, 'maandag na de wintertijdwissel'],
]

const tz = process.env.TZ ?? '(systeem)'
for (const [datum, verwacht, wat] of gevallen) {
  eis(`${datum} ${wat} → ${verwacht ? 'weekend' : 'doordeweeks'} [TZ ${tz}]`, weekendDag(datum) === verwacht)
}

// Dezelfde controles in andere tijdzones, als kindproces (TZ geldt per proces).
if (!process.env.WEEKEND_KIND) {
  for (const zone of ['Europe/Amsterdam', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    try {
      process.stdout.write(
        execFileSync(process.execPath, [...process.execArgv, process.argv[1]], {
          env: { ...process.env, TZ: zone, WEEKEND_KIND: '1' },
          encoding: 'utf8',
        }),
      )
    } catch (e) {
      process.stdout.write((e as { stdout?: string }).stdout ?? '')
      gezakt++
    }
  }
}

console.log(gezakt ? `\n${gezakt} test(s) gezakt` : '\nalles ok')
process.exit(gezakt ? 1 : 0)
