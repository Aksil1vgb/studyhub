import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { Analysis, AnalysisDetails, ExtractedItem } from '../../lib/types'
import { progressText, reflow, summary } from './analysis'
import { ItemsTab } from './ItemsTab'
import { OutlineTab } from './OutlineTab'

const analysis: Analysis = {
  documentId: 'd', courseId: 'c', state: 'TO_REVIEW', step: null, done: 0, total: 0, error: null,
  pageCount: 12, ocrPages: 1, emptyPages: 0, validatedAt: null,
}
const item: ExtractedItem = {
  id: 'i', type: 'DEFINITION', title: 'Processus', content: 'Un programme en cours.', pageStart: 3, pageEnd: 4,
  status: 'PROPOSED', origin: 'RULE', edited: false,
}
const details: AnalysisDetails = {
  analysis,
  sections: [{ level: 1, title: 'Un', page: 1 }, { level: 2, title: 'Un bis', page: 2 }],
  items: [item, { ...item, id: 'j', title: 'Écarté', status: 'REJECTED' }],
  search: null,
}

function stubApi() {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', fetch)
  return () => fetch.mock.calls.map(([url, init]) => ({ url, method: init?.method, body: JSON.parse(String(init?.body ?? 'null')) as unknown }))
}
const show = (element: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>)

afterEach(() => vi.unstubAllGlobals())

it('résume seulement ce qui a été constaté', () => {
  expect(summary(details)).toBe('12 pages, 1 page scannée, 1 partie principale, 1 passage repéré')
  expect(progressText({ ...analysis, state: 'RUNNING', step: 'OCR', done: 2, total: 9 })).toBe('Lecture des pages scannées, 3 sur 9')
  expect(progressText({ ...analysis, state: 'PENDING' })).toBe('En attente d’analyse')
})

it('écarte un passage et montre la page d’origine', async () => {
  const calls = stubApi()
  const onShow = vi.fn()
  show(<ItemsTab documentId="d" details={details} page={1} paged onShow={onShow} />)
  const row = screen.getAllByRole('listitem')[0] as HTMLElement
  expect(within(row).getByText('Définition. Repéré par son intitulé, texte exact du document.')).toBeVisible()
  await userEvent.click(within(row).getByRole('button', { name: 'Voir pages 3 à 4' }))
  expect(onShow).toHaveBeenCalledWith(3)
  await userEvent.click(within(row).getByRole('button', { name: 'Écarter' }))
  await waitFor(() =>
    expect(calls()).toEqual([
      {
        url: '/api/documents/d/analysis/items/i', method: 'PUT',
        body: { type: 'DEFINITION', title: 'Processus', content: 'Un programme en cours.', page: 3, status: 'REJECTED' },
      },
    ]),
  )
  expect(screen.queryByRole('heading', { name: 'Écarté' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Afficher 1 passage écarté' }))
  expect(screen.getByRole('heading', { name: 'Écarté' })).toBeVisible()
})

it('corrige le plan et le range par page', async () => {
  const calls = stubApi()
  show(<OutlineTab documentId="d" sections={details.sections} pageCount={12} page={5} paged onShow={vi.fn()} />)
  await userEvent.click(screen.getByRole('button', { name: 'Modifier le plan' }))
  await userEvent.click(screen.getByRole('button', { name: 'Ajouter un titre à la page 5' }))
  expect(screen.getByRole('button', { name: 'Enregistrer le plan' })).toBeDisabled()
  await userEvent.type(screen.getByRole('textbox', { name: 'Titre 3' }), 'Trois')
  await userEvent.clear(screen.getByRole('textbox', { name: 'Page du titre 1' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Page du titre 1' }), '4')
  await userEvent.click(screen.getByRole('button', { name: 'Monter d’un niveau le titre 2' }))
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le plan' }))
  await waitFor(() =>
    expect(calls()[0]?.body).toEqual({
      sections: [{ level: 1, title: 'Un bis', page: 2 }, { level: 1, title: 'Un', page: 4 }, { level: 1, title: 'Trois', page: 5 }],
    }),
  )
})

it('recolle les lignes coupées par la page, pas les listes', () => {
  const long = 'Un processus est un programme en cours d’exécution, et il possède'
  expect(reflow(`${long}\nson espace mémoire.\n1. Donner un exemple.\nfin`)).toBe(`${long} son espace mémoire.\n1. Donner un exemple.\nfin`)
})
