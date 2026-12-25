import { expect, it, vi } from 'vitest'
import type { Note } from './types'
import { Draft } from './draft'

const note: Note = { id: 'n', courseId: 'c', title: '', content: '', version: 0, updatedAt: '' }

it('regroupe les frappes en un seul enregistrement', async () => {
  vi.useFakeTimers()
  const persist = vi.fn(async (n: Note) => ({ ...n, version: n.version + 1 }))
  const draft = new Draft(note, ['title', 'content'], persist)
  draft.edit({ content: 'a' })
  draft.edit({ content: 'ab' })
  expect(draft.snapshot().status).toBe('unsaved')
  await vi.advanceTimersByTimeAsync(1000)
  vi.useRealTimers()
  expect(persist).toHaveBeenCalledTimes(1)
  expect(draft.snapshot()).toMatchObject({ content: 'ab', status: 'saved' })
})

it('enregistre aussi ce qui est tapé pendant un envoi, avec la nouvelle version', async () => {
  const sent: [string, number][] = []
  const draft = new Draft(note, ['title', 'content'], async (n) => {
    sent.push([n.content, n.version])
    if (sent.length === 1) draft.edit({ content: 'suite' })
    return { ...n, version: n.version + 1 }
  })
  draft.edit({ content: 'début' })
  expect(await draft.flush()).toBe(true)
  expect(sent).toEqual([['début', 0], ['suite', 1]])
})

it('garde le texte après un échec et permet de réessayer', async () => {
  const persist = vi.fn(async (n: Note) => n).mockRejectedValueOnce(new Error('panne'))
  const draft = new Draft(note, ['title', 'content'], persist)
  draft.edit({ content: 'précieux' })
  expect(await draft.flush()).toBe(false)
  expect(draft.snapshot()).toMatchObject({ content: 'précieux', status: 'failed' })
  expect(await draft.flush()).toBe(true)
})
