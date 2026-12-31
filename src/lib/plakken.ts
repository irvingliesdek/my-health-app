/**
 * Wat er na "Plak uit klembord" moet gebeuren, voor elke bron waarvan je de
 * tekst uit een screenshot kopieert (Fitdays, Mi Fitness). Los van het scherm,
 * zodat het te testen is. `tekst` is null als het lezen mislukte of geweigerd
 * werd (Safari vraagt eerst om bevestiging met een "Plak"-bubbel).
 *
 * Werd er niets herkend, dan gaat het tekstvak open mét de geplakte tekst: dan
 * zie je wat er op het klembord stond, in plaats van alleen "niets herkend".
 */
export type NaPlakken<U> = {
  uitslag: U | null
  /** tekstvak openen als terugval */
  tekstvak: boolean
  /** wat er in het tekstvak komt te staan */
  tekst: string
  melding: string | null
}

export function naPlakken<U extends { waarden: object }>(
  tekst: string | null,
  parse: (t: string) => U,
): NaPlakken<U> {
  if (tekst == null)
    return {
      uitslag: null,
      tekstvak: true,
      tekst: '',
      melding: 'Klembord lezen lukte niet of is geweigerd. Plak de tekst hieronder (houd ingedrukt, kies Plak).',
    }
  if (!tekst.trim())
    return { uitslag: null, tekstvak: true, tekst: '', melding: 'Het klembord is leeg. Plak de tekst hieronder.' }
  const uitslag = parse(tekst)
  const herkend = Object.keys(uitslag.waarden).length > 0
  return herkend
    ? { uitslag, tekstvak: false, tekst: '', melding: null }
    : { uitslag, tekstvak: true, tekst, melding: null }
}
