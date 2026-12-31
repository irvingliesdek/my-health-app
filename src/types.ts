export type ISODate = string // YYYY-MM-DD

export type Meal = {
  id: string
  name: string
  /** aantal porties; leeg telt als 1 */
  qty?: number
  /** geschatte calorieën per portie — een ruwe inschatting is genoeg voor de trend */
  kcal?: number
  /** eiwit in gram per portie; komt meestal uit je itemlijst */
  proteinG?: number
  /**
   * volume in ml per portie, voor drankjes. Leeg betekent: afleiden uit de naam
   * ("Bier (blik 330 ml)"), en lukt dat niet, dan telt de regel niet als vocht.
   */
  volumeMl?: number
  /**
   * alcoholische drank: telt niet als vocht, wel apart bij alcohol. Leeg
   * betekent: afleiden uit de naam ("Bier", "Glas rode wijn"; "0.0" niet).
   */
  alcohol?: boolean
  /** HH:MM — automatisch gezet bij toevoegen op de dag zelf, aanpasbaar */
  time?: string
}

export type Sleep = {
  bedtime?: string // HH:MM
  wake?: string // HH:MM
  /** slaapduur in uren; met `source: 'band'` gemeten, op de minuut (6 u 25 = 6,41667) */
  hours?: number
  /**
   * Waar `hours` vandaan komt. 'band' = echte slaap, gemeten door de Mi Band.
   * Leeg = tijd in bed of een geïmporteerde duur. Die twee horen niet in één
   * gemiddelde zonder dat erbij te zeggen, zie `slaapReeks` in derive.ts.
   */
  source?: 'band'
  /** in slaap gevallen volgens de band, HH:MM; iets anders dan `bedtime` (naar bed) */
  asleep?: string
  /** slaapscore van de band, 0-100; nooit mengen met `quality` */
  score?: number
  /** diepe slaap in %; een polsband meet dit grof, dus alleen tonen */
  deepPct?: number
  /** aantal keer wakker volgens de band */
  awakenings?: number
  /**
   * Eigen cijfer van vroeger. Wordt niet meer gevraagd (de bandscore is
   * objectiever), maar oude dagen houden het, ook in back-up en sync.
   */
  quality?: 1 | 2 | 3 | 4 | 5
}

export type Body = {
  weightKg?: number
  bodyFatPct?: number
  waterPct?: number
  waterMassKg?: number
  /** eiwitpercentage uit de weegschaal — deel van je lichaamsgewicht, geen voeding */
  proteinPct?: number
  fatMassKg?: number
  muscleMassKg?: number
  boneMassKg?: number
  visceralFat?: number
  /** nuchter gewogen (ochtend, voor het eten) — bepaalt of de weging meetelt in de trend */
  fasted?: boolean
}

export type WorkoutType =
  | 'zaalvoetbal'
  | 'training'
  | 'krachttraining'
  | 'wandelen'
  | 'fietsen'
  | 'anders'

export type Workout = {
  id: string
  type: WorkoutType
  minutes?: number
  /** eigen schatting; telt niet automatisch mee in de balans, zie derive.ts */
  kcal?: number
  note?: string
}

export const WORKOUT_LABELS: Record<WorkoutType, string> = {
  zaalvoetbal: 'Zaalvoetbal',
  training: 'Zaalvoetbaltraining',
  krachttraining: 'Krachttraining',
  wandelen: 'Wandelen',
  fietsen: 'Fietsen',
  anders: 'Anders',
}

export type Context = {
  alcohol?: boolean
  ill?: boolean
  travel?: boolean
  football?: boolean
  /**
   * Vakantiedag. Een periode waarin bijna alles anders is: je weegt je vaak
   * niet, je eet op andere tijden, er gaat meer alcohol doorheen en je beweegt
   * meer. Zonder deze vlag leest de app dat later terug als 'gestopt met loggen'
   * en als een gewichtssprong uit het niets.
   */
  holiday?: boolean
  stress?: 1 | 2 | 3 | 4 | 5
  notes?: string
}

export type DayEntry = {
  date: ISODate
  restingKcal?: number
  activeKcal?: number
  exerciseMin?: number
  standHours?: number
  waterMl?: number
  sleep: Sleep
  body: Body
  meals: Meal[]
  workouts: Workout[]
  context: Context
  /**
   * Verwijderd. Blijft als grafsteen bestaan zodat het wissen ook je andere
   * apparaten bereikt: een dag die simpelweg verdwijnt zou daar als 'nieuw'
   * worden teruggeduwd.
   */
  deleted?: boolean
  updatedAt: number
}

export type Sex = 'male' | 'female'

export type Profile = {
  updatedAt?: number
  birthDate: ISODate
  heightM: number
  targetWeightKg: number
  /** alleen water, uit de waterknoppen (`day.waterMl`) */
  waterGoalMl: number
  /** water plus drankjes zonder alcohol (`vochtMl`) */
  fluidGoalMl: number
  /** dagelijks caloriedoel voor de voortgangsbalk bij eten en drinken */
  calorieGoalKcal: number
  /** beweegminuten per week */
  exerciseGoalWeek: number
  /** krachttrainingen per week */
  strengthGoalWeek: number
  /** nodig voor de BMR-schatting; blijft leeg tot je 'm zelf invult */
  sex?: Sex
}

export type Settings = {
  /** locale opslag van de PIN-hash */
  pinHash?: string
  biometricCredentialId?: string
}

/**
 * Firebase slaat geen lege objecten of arrays op: een dag waarop alleen water
 * is ingevuld komt terug zonder `body`, `sleep`, `meals` en `context`. Alles wat
 * van buiten komt moet daarom hierlangs, anders klapt de eerste `day.body.x`
 * eruit.
 */
/**
 * Een tijdstempel die in de toekomst ligt kan niet kloppen en is gevaarlijk:
 * bij het samenvoegen wint de hoogste `updatedAt`, dus zo'n dag is niet meer
 * te corrigeren -- je wijziging van vandaag verliest van het jaar 3994 en wordt
 * bij de eerstvolgende sync teruggedraaid. Een importbestand met kapotte
 * tijdstempels bevriest op die manier je hele geschiedenis.
 *
 * We behandelen zo'n stempel als onbekend (0). De dag zelf blijft staan; hij
 * verliest voortaan alleen van elke echte bewerking, wat precies goed is voor
 * geimporteerde geschiedenis.
 */
const bruikbareTijdstempel = (ts: number | undefined): number => {
  if (!ts || ts < 0) return 0
  return ts > Date.now() + 86_400_000 ? 0 : ts
}

export const normalizeDay = (raw: Partial<DayEntry> & { date: ISODate }): DayEntry => ({
  ...raw,
  date: raw.date,
  sleep: raw.sleep ?? {},
  body: raw.body ?? {},
  meals: Array.isArray(raw.meals) ? raw.meals : raw.meals ? Object.values(raw.meals) : [],
  workouts: Array.isArray(raw.workouts)
    ? raw.workouts
    : raw.workouts
      ? Object.values(raw.workouts)
      : [],
  context: raw.context ?? {},
  updatedAt: bruikbareTijdstempel(raw.updatedAt),
})

export const emptyDay = (date: ISODate): DayEntry => ({
  date,
  sleep: {},
  body: {},
  meals: [],
  workouts: [],
  context: {},
  updatedAt: Date.now(),
})

export const defaultProfile: Profile = {
  birthDate: '1991-07-15',
  heightM: 1.74,
  targetWeightKg: 74.0,
  waterGoalMl: 2500,
  fluidGoalMl: 2300,
  calorieGoalKcal: 2000,
  exerciseGoalWeek: 150,
  strengthGoalWeek: 2,
}

export const defaultSettings: Settings = {}
