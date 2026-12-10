import { useState } from 'react'
import type { DayEntry, Profile } from '../types'
import { Card } from './inputs'
import { nl, shiftISO, signed, todayISO, weekStart } from '../lib/derive'
import { weekrapport, type Gemiddelde } from '../lib/weekrapport'

const kort = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
const ml = (n: number) => `${Math.round(n / 10) * 10 >= 1000 ? nl(n / 1000, 1) + ' l' : Math.round(n) + ' ml'}`
const dagen = (n: number) => `${n} dag${n === 1 ? '' : 'en'}`

/**
 * Bovenaan Inzichten: de laatste volle week (maandag t/m zondag). Vanaf maandag
 * staat de week ervoor er, tot de volgende maandag. Met ‹ kun je terugbladeren.
 */
export default function WeekrapportKaart({ days, profile }: { days: DayEntry[]; profile: Profile }) {
  const [terug, setTerug] = useState(0)
  const vandaag = todayISO()
  const maandag = shiftISO(weekStart(vandaag), -7 * (1 + terug))
  const r = weekrapport(days, profile, maandag, vandaag)
  const eersteDag = days.find((d) => !d.deleted)?.date

  // Een lege laatste week (nog niets gelogd) is geen kaart waard.
  if (terug === 0 && r.dagen === 0 && r.gewicht.wegingenNu === 0) return null

  const g = r.gewicht
  // Eerst afronden, dan kleur en teken kiezen: +0,04 is geen '+0,0' in oranje.
  const trend = g.verschil == null ? null : Math.round(g.verschil * 10) / 10
  const tegenDoel = (x: Gemiddelde & { doel: number }) =>
    x.gem == null ? 'niet gelogd' : `${ml(x.gem)} per dag tegen ${ml(x.doel)} (${dagen(x.dagen)})`

  return (
    <Card
      title={`Week ${kort(r.maandag)} – ${kort(r.zondag)}`}
      action={
        <div className="row week-nav">
          <button
            className="btn ghost"
            aria-label="Week ervoor"
            disabled={eersteDag != null && shiftISO(maandag, -1) < eersteDag}
            onClick={() => setTerug(terug + 1)}
          >
            ‹
          </button>
          <button
            className="btn ghost"
            aria-label="Week erna"
            disabled={terug === 0}
            onClick={() => setTerug(terug - 1)}
          >
            ›
          </button>
        </div>
      }
    >
      <div className="verschil opvallend">
        <span className="naam">Gewicht (trend)</span>
        <span className={`sprong ${trend == null || trend === 0 ? 'vlak' : trend > 0 ? 'op' : 'neer'}`}>
          {trend == null ? '—' : signed(trend === 0 ? 0 : trend, 1, 'kg')}
        </span>
        <span className="waarden">
          {g.verschil == null
            ? `te weinig nuchtere wegingen (${g.wegingenNu} deze week, ${g.wegingenVorige} de week ervoor)`
            : `gemiddelde ${nl(g.vorige, 1)} → ${nl(g.nu, 1)} kg, over ${g.wegingenNu} en ${g.wegingenVorige} wegingen`}
        </span>
      </div>

      <div className="verschil opvallend">
        <span className="naam">Balans</span>
        <span className="sprong vlak">
          {r.balans.gem == null ? '—' : `${signed(Math.round(r.balans.gem / 10) * 10, 0)} kcal`}
        </span>
        <span className="waarden">
          {r.balans.gem == null
            ? 'geen dag met inname én verbranding'
            : `per dag, over ${dagen(r.balans.dagen)} met inname én verbranding`}
        </span>
      </div>

      <div className="verschil opvallend">
        <span className="naam">Vocht</span>
        <span className="sprong vlak">{r.vocht.gem == null ? '—' : ml(r.vocht.gem)}</span>
        <span className="waarden">
          {tegenDoel(r.vocht)}. Water: {tegenDoel(r.water)}
        </span>
      </div>

      <div className="verschil opvallend">
        <span className="naam">Alcohol</span>
        <span className="sprong vlak">{dagen(r.alcohol.dagen)}</span>
        <span className="waarden">
          {r.alcohol.drankjes} drankje{r.alcohol.drankjes === 1 ? '' : 's'} gelogd
          {r.alcohol.dagenZonderGelogdDrankje > 0 &&
            `; op ${dagen(r.alcohol.dagenZonderGelogdDrankje)} alleen het vinkje, zonder drankjes`}
        </span>
      </div>

      <div className="verschil opvallend">
        <span className="naam">Voetbal</span>
        <span className="sprong vlak">{dagen(r.voetbal.dagen)}</span>
      </div>

      <div className="duiding">
        <p>{r.duiding}</p>
      </div>
    </Card>
  )
}
