import { describe, expect, it } from 'vitest'
import { describeDocument, guessRole } from './documents'

describe('guessRole', () => {
  it.each([
    ['TD3-graphes.pdf', 'TD'],
    ['tp_2.pdf', 'TP'],
    ['TD1_corrigé.pdf', 'CORRECTION'],
    ['CC1 2024.pdf', 'ANNALE'],
    ['Examen-2023.pdf', 'ANNALE'],
    ['annexe A.txt', 'ANNEXE'],
    ['Chapitre 1.pdf', 'COURS'],
    ['Exemples http.pdf', 'COURS'],
  ])('%s : %s', (name, role) => {
    expect(guessRole(name)).toBe(role)
  })
})

it('décrit un document sans inventer de pages', () => {
  const base = { id: '', courseId: '', title: '', role: 'COURS', originalName: '', createdAt: '', lastPage: null, openedAt: null } as const
  expect(describeDocument({ ...base, format: 'PDF', pageCount: 24, sizeBytes: 1_230_000 })).toBe('PDF, 24 pages, 1,2 Mo')
  expect(describeDocument({ ...base, format: 'DOCX', pageCount: null, sizeBytes: 120 })).toBe('DOCX, 1 ko')
})
