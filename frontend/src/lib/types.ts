export interface AuthStatus {
  initialized: boolean
  username: string | null
}

export interface Subject {
  id: string
  name: string
  description: string
  color: string
  icon: string
  archived: boolean
  courseCount: number
}

export interface Chapter {
  id: string
  subjectId: string
  title: string
}

export interface Course {
  id: string
  subjectId: string
  chapterId: string | null
  title: string
  description: string
}

export interface Outline {
  subject: Subject
  chapters: Chapter[]
  courses: Course[]
}

/** Ce qui s'est fini en arrière-plan. */
export interface Notification {
  id: string
  kind: 'DOCUMENT' | 'SUMMARY' | 'FLASHCARDS' | 'QUIZ' | 'EXERCISES' | 'VISUALS' | 'ANSWER' | 'MODELS' | 'SYNC'
  failed: boolean
  title: string
  /** Précision, ou vide. */
  detail: string
  /** Page à ouvrir. */
  link: string
  /** Nul si elle ne parle pas d'un cours. */
  courseTitle: string | null
  createdAt: string
  read: boolean
}

export type DocumentRole = 'COURS' | 'TD' | 'TP' | 'CORRECTION' | 'ANNALE' | 'ANNEXE'

export interface CourseDocument {
  id: string
  courseId: string
  title: string
  role: DocumentRole
  originalName: string
  format: 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'MARKDOWN'
  sizeBytes: number
  /** Nul si le format n'a pas de pages, ou si elles n'ont pas pu être comptées. */
  pageCount: number | null
  createdAt: string
  /** Nuls si le document n'a jamais été ouvert. */
  lastPage: number | null
  openedAt: string | null
}

export interface StudyTime {
  courseId: string
  /** AAAA-MM-JJ */
  day: string
  seconds: number
}

export interface BackupStatus {
  lastBackupAt: string | null
  /** Copie des données remplacées par la dernière restauration. */
  safetyCopy: { createdAt: string; sizeBytes: number } | null
}

/** Ce qui a été ajouté depuis le téléphone. */
export interface PhoneProgress {
  /** Tout était déjà arrivé. */
  known: boolean
  reviews: number
  quizzes: number
  exercises: number
  exams: number
  notes: number
  seconds: number
  /** Éléments d'un cours, d'une carte ou d'un exercice supprimé ici. */
  missing: number
}

export interface PairedPhone {
  device: string
  name: string
  /** Nom de son partage de connexion sous Windows. */
  network: string
  pairedAt: string
  lastSyncAt: string | null
}

export interface PhoneCode {
  value: string
  expiresAt: string
}

export interface PhonesStatus {
  phones: PairedPhone[]
  /** Réseaux de l'ordinateur. Nul si le script qui les relève n'a jamais tourné. */
  networks: string[] | null
  code: PhoneCode | null
}

export interface Note {
  id: string
  courseId: string
  title: string
  content: string
  /** À renvoyer à l'enregistrement : le serveur refuse d'écraser une version plus récente. */
  version: number
  updatedAt: string
}

export interface LocalModel {
  name: string
  sizeBytes: number
  parameters: string | null
  quantization: string | null
  /** Sait réfléchir avant de répondre. */
  thinking: boolean
  /** Réfléchit même si on ne le demande pas. */
  alwaysThinking: boolean
  /** Nul si le modèle n'est pas en mémoire. */
  loaded: { memoryBytes: number; gpuPercent: number; contextTokens: number | null } | null
}

export interface AiStatus {
  available: boolean
  /** Que faire quand l'IA n'est pas disponible. */
  problem: string | null
  version: string | null
  defaultModel: string | null
  models: LocalModel[]
}

export interface ModelMeasure {
  model: string
  measuredAt: string
  tokensPerSecond: number
  loadMs: number
  memoryBytes: number | null
  gpuPercent: number | null
  answers: { title: string; prompt: string; expected: string; text: string; durationMs: number; truncated: boolean }[]
}

export interface BenchmarkState {
  running: { model: string; done: number; total: number } | null
  error: string | null
  measures: ModelMeasure[]
}

export type CloudMode = 'LOCAL' | 'AUTOMATIC' | 'CLOUD'

/** Modèle en ligne. Prix en dollars par million de jetons. */
export interface CloudModel {
  id: string
  providerId: string
  provider: string
  name: string
  inputPrice: number
  outputPrice: number
}

export interface CloudProvider {
  id: string
  name: string
  baseUrl: string
  models: CloudModel[]
  /** Cours que ce fournisseur peut recevoir. */
  courseIds: string[]
}

export interface Cloud {
  mode: CloudMode
  /** Nul si aucun modèle en ligne n'est ajouté. */
  cloudModelId: string | null
  /** En dollars, comme `spentThisMonth`. */
  monthlyLimit: number
  spentThisMonth: number
  providers: CloudProvider[]
}

export interface CloudCall {
  createdAt: string
  task: 'CHAT' | 'BENCHMARK' | 'DETECTION'
  provider: string
  model: string
  outcome: 'COMPLETE' | 'STOPPED' | 'FAILED'
  /** Nul pour un cours supprimé depuis. */
  courses: (string | null)[]
  promptTokens: number | null
  outputTokens: number | null
  cost: number
  costEstimated: boolean
}

export interface Conversation {
  id: string
  title: string
  /** Un cours, une matière, ou aucun des deux. */
  courseId: string | null
  subjectId: string | null
  model: string | null
  updatedAt: string
}

export interface Message {
  id: string
  role: 'USER' | 'ASSISTANT'
  content: string
  status: 'COMPLETE' | 'INTERRUPTED' | 'TRUNCATED'
  /** Nuls pour une question, et pour une réponse écrite par StudyHub sans modèle. */
  model: string | null
  cloud: boolean | null
  /** Fournisseur qui a reçu cet échange. */
  provider: { id: string; name: string } | null
  /** Raison du choix, en mode automatique. */
  route: 'DEMANDING' | 'ORDINARY' | 'NO_COURSE' | 'NOT_ALLOWED' | 'LIMIT' | 'NO_MODEL' | 'CLOUD_FAILED' | null
  /** Un cours figurait dans la demande : son autorisation vaut pour cet échange. */
  aboutCourse: boolean
  durationMs: number | null
  createdAt: string
  /** DOCUMENTS : d'après `sources`. GENERAL : connaissances du modèle. NOT_FOUND : absente des documents. */
  origin: 'DOCUMENTS' | 'GENERAL' | 'NOT_FOUND'
  sources: MessageSource[]
}

/** Passage fourni au modèle. `number` vaut 2 pour la référence [S2]. */
export interface MessageSource {
  number: number
  cited: boolean
  /** Nul si le document a été supprimé depuis. */
  documentId: string | null
  title: string
  /** Chapitre et sous-chapitres, vide sans plan. */
  section: string
  pageStart: number
  pageEnd: number
  excerpt: string
}

export interface SearchStatus {
  courses: { courseId: string; documents: number }[]
  /** Documents validés pas encore prêts. */
  waiting: number
  /** Ce qui empêche de les préparer. */
  problem: string | null
  failures: { documentId: string; error: string }[]
}

export interface ConversationDetails {
  conversation: Conversation
  messages: Message[]
  /** Une réponse est en cours de rédaction sur le serveur. */
  answering: boolean
}

export type AnalysisState = 'PENDING' | 'RUNNING' | 'TO_REVIEW' | 'VALIDATED' | 'FAILED'

export interface Analysis {
  documentId: string
  courseId: string
  state: AnalysisState
  /** Nul hors analyse. */
  step: 'CONVERSION' | 'TEXT' | 'OCR' | null
  done: number
  total: number
  error: string | null
  /** 0 avant la fin de l'analyse. */
  pageCount: number
  ocrPages: number
  emptyPages: number
  validatedAt: string | null
}

export interface DocumentSection {
  level: number
  title: string
  page: number
}

export type ItemType = 'DEFINITION' | 'PROPERTY' | 'THEOREM' | 'METHOD' | 'EXAMPLE' | 'EXERCISE'

export interface ExtractedItem {
  id: string
  type: ItemType
  title: string
  content: string
  pageStart: number
  pageEnd: number
  status: 'PROPOSED' | 'VALIDATED' | 'REJECTED'
  /** RULE : repéré par son intitulé. AI : par un modèle. USER : ajouté à la main. */
  origin: 'RULE' | 'AI' | 'USER'
  /** Le texte n'est plus une copie exacte du document. */
  edited: boolean
}

export interface AnalysisDetails {
  analysis: Analysis
  sections: DocumentSection[]
  items: ExtractedItem[]
  /** Dernière recherche de passages par un modèle, ou nul. */
  search: BackgroundJob | null
}

export interface PageText {
  number: number
  content: string
  ocr: boolean
  edited: boolean
}

/** Travail long d'un modèle local, en cours ou terminé. `done` et `total` sont des pages. */
export interface BackgroundJob {
  running: boolean
  done: number
  total: number
  found: number
  skipped: number
  error: string | null
}

/** Cours de la file de préparation des QCM. `done` et `total` sont des pages, nuls hors de la lecture. */
export interface QuizPreparation {
  courseId: string
  title: string
  state: 'WAITING' | 'RUNNING' | 'DONE' | 'STOPPED' | 'FAILED'
  found: number
  done: number
  total: number
  skipped: number
  /** Raison de l'attente ou de l'échec. */
  message: string | null
}

/** Cours dont les questions peuvent être préparées, s'il a des pages validées. */
export interface QuizCandidate {
  courseId: string
  title: string
  pages: number
  questions: number
}

/** Passage d'où vient un contenu pour réviser. */
export interface StudySource {
  /** Nul si le document a été supprimé depuis. */
  documentId: string | null
  title: string
  section: string
  pageStart: number
  pageEnd: number
  excerpt: string
}

/** DOCUMENT : recopié d'un document. AI : rédigé d'après `source`. COMPUTED : calculé par StudyHub, sans modèle. USER : écrit à la main, sans source. */
export type StudyOrigin = 'DOCUMENT' | 'AI' | 'COMPUTED' | 'USER'

export type SummarySection =
  | 'OBJECTIVE'
  | 'NOTION'
  | 'DEFINITION'
  | 'PROPERTY'
  | 'THEOREM'
  | 'METHOD'
  | 'EXAMPLE'
  | 'PITFALL'
  | 'MEMORIZE'

export interface SummaryPoint {
  id: string
  section: SummarySection
  content: string
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
}

export interface Flashcard {
  id: string
  courseId: string
  question: string
  answer: string
  explanation: string
  /** Seule une carte gardée est révisée. */
  status: 'PROPOSED' | 'KEPT' | 'REJECTED'
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
  /** AAAA-MM-JJ, nul si la carte n'a jamais été révisée. */
  dueOn: string | null
  reviews: number
}

export type Rating = 'AGAIN' | 'HARD' | 'GOOD' | 'EASY'

/** `days` : jours avant la prochaine révision, pour chacune des quatre notes. */
export interface ReviewQuestion {
  card: Flashcard
  days: [number, number, number, number]
}

export interface TodayReviews {
  questions: ReviewQuestion[]
  /** Nouvelles cartes gardées pour les jours suivants. */
  waiting: number
  /** Cartes déjà révisées aujourd'hui. */
  reviewed: number
  next: string | null
}

export type QuizLevel = 'KNOWLEDGE' | 'UNDERSTANDING' | 'APPLICATION' | 'REASONING'

export interface QuizChoice {
  text: string
  correct: boolean
  explanation: string
}

export interface QuizQuestion {
  id: string
  courseId: string
  level: QuizLevel
  statement: string
  choices: QuizChoice[]
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
  /** Écartée : plus posée ni proposée. */
  discarded: boolean
}

/** `right` n'est connu qu'une fois la série terminée. */
export interface QuizAttemptSummary {
  id: string
  immediate: boolean
  startedAt: string
  finishedAt: string | null
  total: number
  answered: number
  right: number
}

/** Question telle qu'elle a été posée. `correct`, `explanation` et `source` restent nuls avant la correction. */
export interface QuizItem {
  number: number
  /** Nul si la question a été supprimée depuis. */
  questionId: string | null
  level: QuizLevel
  statement: string
  multiple: boolean
  choices: { text: string; correct: boolean | null; explanation: string | null }[]
  chosen: number[] | null
  correct: boolean | null
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
}

export interface QuizAttempt {
  id: string
  courseId: string
  /** Correction après chaque réponse, sinon à la fin. */
  immediate: boolean
  startedAt: string
  finishedAt: string | null
  items: QuizItem[]
}

export type ExerciseDifficulty = 'EASY' | 'MEDIUM' | 'HARD'
export type ExerciseResult = 'SOLVED' | 'PARTLY' | 'FAILED'
/** Qui a écrit la correction. */
export type CorrectionKind = 'TEACHER' | 'AI' | 'COMPUTED' | 'USER'

/** Exercice dans la liste, sans rien dévoiler. */
export interface ExerciseLine {
  id: string
  title: string
  difficulty: ExerciseDifficulty | null
  notions: string[]
  correction: CorrectionKind | null
  origin: StudyOrigin
  document: string | null
  page: number | null
  discarded: boolean
  /** Un essai est en cours. */
  started: boolean
  lastResult: ExerciseResult | null
  lastAt: string | null
}

export interface ExerciseAttempt {
  id: string
  answer: string
  hintSeen: boolean
  review: { right: string[]; wrong: string[]; advice: string } | null
  startedAt: string
  revealedAt: string | null
  result: ExerciseResult | null
  finishedAt: string | null
}

export interface ExerciseSolution {
  method: string
  solution: string
  mistakes: string
  /** Qui a écrit ces aides, nul s'il n'y en a pas. */
  origin: StudyOrigin | null
  /** Correction de l'enseignant, recopiée d'un document. */
  teacher: StudySource | null
}

export interface Exercise {
  id: string
  courseId: string
  title: string
  statement: string
  difficulty: ExerciseDifficulty | null
  notions: string[]
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
  discarded: boolean
  hasHint: boolean
  correction: CorrectionKind | null
  /** Nuls tant qu'ils ne sont pas demandés. */
  hint: string | null
  solution: ExerciseSolution | null
  /** Le plus récent d'abord. */
  attempts: ExerciseAttempt[]
  guiding: BackgroundJob | null
  reviewing: BackgroundJob | null
}

/** Avec la correction : seulement pour modifier l'exercice. */
export interface CompleteExercise {
  title: string
  statement: string
  difficulty: ExerciseDifficulty | null
  notions: string[]
  guide: { hint: string; method: string; solution: string; mistakes: string }
  correction: StudySource | null
}

export interface AutomatonConfig {
  kind: 'AUTOMATON'
  states: string[]
  initial: string[]
  accepting: string[]
  /** `symbol` : une lettre, ou vide pour ε. */
  transitions: { from: string; symbol: string; to: string }[]
}
export interface GraphConfig {
  kind: 'GRAPH'
  nodes: string[]
  directed: boolean
  edges: { from: string; to: string; weight: number | null }[]
}
export interface SchedulingConfig {
  kind: 'SCHEDULING'
  processes: { name: string; arrival: number; duration: number }[]
  quantum: number
}
export interface PagingConfig {
  kind: 'PAGING'
  references: number[]
  frames: number
}
export interface FunctionConfig {
  kind: 'FUNCTION'
  expressions: string[]
  parameters: { name: string; min: number; max: number; value: number }[]
  from: number
  to: number
}
export interface GrammarConfig {
  kind: 'GRAMMAR'
  start: string
  /** `right` : vide pour ε. */
  rules: { left: string; right: string }[]
}
export interface RegexConfig {
  kind: 'REGEX'
  expression: string
}
export interface SegmentationConfig {
  kind: 'SEGMENTATION'
  segments: { name: string; base: number; limit: number }[]
}
export type Shape = 'SEGMENT' | 'LINE' | 'VECTOR' | 'CIRCLE' | 'POLYGON'
export interface GeometryConfig {
  kind: 'GEOMETRY'
  points: { name: string; x: number; y: number }[]
  /** Cercle : le centre, puis un point du cercle. */
  figures: { shape: Shape; points: string[] }[]
}
export interface DiagramConfig {
  kind: 'DIAGRAM'
  nodes: string[]
  links: { from: string; label: string; to: string }[]
}
export interface VideoConfig {
  kind: 'VIDEO'
  url: string
}
/** Données d'un visuel, vérifiées par le serveur. Les calculs se font ici. */
export type VisualConfig =
  | AutomatonConfig
  | GraphConfig
  | SchedulingConfig
  | PagingConfig
  | FunctionConfig
  | GrammarConfig
  | RegexConfig
  | SegmentationConfig
  | GeometryConfig
  | DiagramConfig
  | VideoConfig

export interface Visual {
  id: string
  courseId: string
  title: string
  note: string
  config: VisualConfig
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
  discarded: boolean
}

/** Ce qu'un examen peut contenir pour un cours. */
export interface ExamPool {
  courseId: string
  title: string
  subjectId: string
  /** Un niveau ou une difficulté sans contenu est absent. */
  questions: Partial<Record<QuizLevel, number>>
  exercises: Partial<Record<ExerciseDifficulty, number>>
  /** Exercices dont la difficulté n'est pas estimée. */
  unrated: number
}

export interface ExamSummary {
  id: string
  title: string
  minutes: number
  startedAt: string
  /** Nul pendant l'examen. */
  finishedAt: string | null
  secondsLeft: number | null
  questions: number
  exercises: number
  answered: number
  /** Sur 20, nulle tant que tout n'est pas évalué. */
  grade: number | null
  /** Exercices qui restent à évaluer. */
  pending: number
}

/** `question` ou `exercise` est nul. Les corrections sont nulles pendant l'examen. */
export interface ExamItem {
  number: number
  courseId: string | null
  course: string
  question: QuizItem | null
  exercise: {
    exerciseId: string | null
    title: string
    statement: string
    difficulty: ExerciseDifficulty | null
    origin: StudyOrigin
    edited: boolean
    source: StudySource | null
    solution: ExerciseSolution | null
  } | null
  answer: string
  result: ExerciseResult | null
}

/** Ce qu'une réponse évaluée montre qu'on sait faire. */
export type Skill = QuizLevel | 'EXERCISE'

export interface Exam {
  summary: ExamSummary
  points: number
  total: number
  /** Points déjà évalués, vides pendant l'examen. */
  courses: { courseId: string | null; title: string; points: number; total: number; weak: boolean }[]
  skills: { skill: Skill; points: number; total: number }[]
  items: ExamItem[]
}

export type CourseStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'TO_REVIEW' | 'CONSOLIDATING' | 'MASTERED'

/** Statut d'un cours et les faits qui l'expliquent. */
export interface Standing {
  status: CourseStatus
  reasons: ('LOW_SUCCESS' | 'LATE_CARDS' | 'LONG_AGO')[]
  /** Réponses évaluées en tout. */
  answers: number
  /** Vingt dernières réponses au plus, et leurs points. */
  recentAnswers: number
  recentPoints: number
  /** Un exercice réussi, ou un examen à la moyenne. */
  practised: boolean
  /** Jours entre la première et la dernière bonne réponse. */
  spacedDays: number | null
  /** Cartes en retard de plus de sept jours. */
  lateCards: number
  lastTraining: string | null
  strong: boolean
  weak: boolean
}

export interface CourseProgress {
  courseId: string
  title: string
  subjectId: string
  standing: Standing
  skills: Partial<Record<Skill, { points: number; answers: number }>>
  seconds: number
  cards: { cards: number; fresh: number; due: number; late: number; lastReview: string | null } | null
}

export interface RepeatedMiss {
  courseId: string
  itemId: string
  skill: Skill
  title: string
  times: number
  lastAt: string
}

export interface Progress {
  courses: CourseProgress[]
  /** Huit semaines, la plus ancienne d'abord. */
  weeks: { start: string; points: number; answers: number; seconds: number }[]
  misses: RepeatedMiss[]
  /** Cartes prévues d'aujourd'hui aux six jours suivants. */
  planned: { day: string; courseId: string; cards: number }[]
}
