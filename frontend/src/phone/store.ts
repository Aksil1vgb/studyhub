import type { Change } from './bridge'
import { keyOf, tableNames, type Rows, type TableName } from './rows'

/** Où les changements du téléphone sont gardés, à part des données copiées de l'ordinateur. */
export interface Journal {
  save(changes: Change[]): void
  forget(table: string, key: string): void
}

/** Refus à afficher tel quel, avec le code qu'aurait donné le serveur. */
export class Refusal extends Error {
  readonly status: number

  constructor(message: string, status = 409) {
    super(message)
    this.status = status
  }
}

interface Pending {
  changes: Change[]
  undo: (() => void)[]
}

/**
 * Données copiées de l'ordinateur, plus ce qui a changé ici.
 * Les deux restent séparés : une copie plus récente remplace la première sans rien perdre du téléphone.
 */
export class Store {
  private readonly tables = new Map<TableName, Map<string, unknown>>(tableNames.map((name) => [name, new Map()]))
  private readonly journal: Journal
  private pending: Pending | null = null

  constructor(copied: { [T in TableName]?: Rows[T][] }, changes: Change[], journal: Journal) {
    this.journal = journal
    for (const name of tableNames) this.fill(name, copied[name] ?? [])
    this.replay(changes)
  }

  all<T extends TableName>(table: T): Rows[T][] {
    return [...this.rows(table).values()]
  }

  get<T extends TableName>(table: T, key: string): Rows[T] | undefined {
    return this.rows(table).get(key)
  }

  /** Remplace la ligne de même clé. */
  put<T extends TableName>(table: T, row: Rows[T]) {
    this.write(table, keyOf[table](row), row)
  }

  remove(table: TableName, key: string) {
    this.write(table, key, null)
  }

  /** Enregistre tous les changements de `action` ensemble, ou aucun si elle échoue. */
  together<Result>(action: () => Result): Result {
    if (this.pending) return action()
    const pending: Pending = { changes: [], undo: [] }
    this.pending = pending
    try {
      const result = action()
      if (pending.changes.length) this.journal.save(pending.changes)
      return result
    } catch (error) {
      pending.undo.reverse().forEach((undo) => undo())
      throw error
    } finally {
      this.pending = null
    }
  }

  private write(table: TableName, key: string, row: object | null) {
    this.together(() => {
      const rows = this.tables.get(table) as Map<string, unknown>
      const old = rows.get(key)
      this.pending?.changes.push({ table, key, row })
      this.pending?.undo.push(() => (old === undefined ? rows.delete(key) : rows.set(key, old)))
      if (row) rows.set(key, row)
      else rows.delete(key)
    })
  }

  private rows<T extends TableName>(table: T) {
    return this.tables.get(table) as Map<string, Rows[T]>
  }

  private fill<T extends TableName>(table: T, rows: Rows[T][]) {
    for (const row of rows) this.rows(table).set(keyOf[table](row), row)
  }

  /** Remet les changements du téléphone sur la copie, qui a pu changer aussi depuis. */
  private replay(changes: Change[]) {
    // Les séries, essais et examens finis sur l'ordinateur ne reviennent pas « en cours ».
    const finished = new Set<string>()
    for (const { table, key, row } of changes) {
      if (table !== 'quiz_attempt' && table !== 'exercise_attempt' && table !== 'exam') continue
      if (this.get(table, key)?.finished_at && !(row as { finished_at?: string } | null)?.finished_at) finished.add(key)
    }
    for (const change of changes) {
      const { key } = change
      const table = change.table as TableName
      const rows = this.tables.get(table)
      if (!rows || finished.has(key.split('|')[0] ?? '')) continue
      if (table === 'course_note' && !this.keepsNote(change)) continue
      if (table === 'document_reading') {
        const opened = this.get('document_reading', key)?.opened_at
        if (opened && Date.parse(opened) > Date.parse((change.row as Rows['document_reading']).opened_at)) continue
      }
      if (change.row) rows.set(key, change.row)
      else rows.delete(key)
    }
  }

  /**
   * Faux si la note de l'ordinateur doit rester, parce qu'elle a changé elle aussi.
   * Le texte écrit ici est alors gardé dans une seconde note : rien ne disparaît.
   */
  private keepsNote({ key, row }: Change): boolean {
    const computer = this.get('course_note', key)
    const phone = row as Rows['course_note']
    if (!computer || typeof phone.base !== 'number' || computer.version === phone.base) return true
    if (phone.deleted || (computer.title === phone.title && computer.content === phone.content)) {
      this.journal.forget('course_note', key)
      return false
    }
    this.put('course_note', { ...phone, base: null, created_at: phone.updated_at, id: crypto.randomUUID(), title: `${phone.title || 'Note sans titre'} (téléphone)`.slice(0, 200) })
    this.journal.forget('course_note', key)
    return false
  }
}

export const time = (iso: string) => Date.parse(iso)

export const now = () => new Date().toISOString()

/** Comparaison par plusieurs critères : le premier qui départage l'emporte. Une valeur nulle passe en premier. */
export function by<T>(...criteria: ((item: T) => string | number | boolean | null | undefined)[]) {
  return (a: T, b: T) => {
    for (const criterion of criteria) {
      const [x, y] = [criterion(a) ?? null, criterion(b) ?? null]
      if (x === y) continue
      if (x === null) return -1
      if (y === null) return 1
      return x < y ? -1 : 1
    }
    return 0
  }
}

export function shuffled<T>(items: T[]): T[] {
  const list = [...items]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j] as T, list[i] as T]
  }
  return list
}

export function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}
