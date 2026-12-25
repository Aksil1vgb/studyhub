import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { arrange, lessonsFirst, type Sorting } from './sorting'
import { SortingPage } from './SortingPage'

const file = (name: string) => new File(['x'], name)
const opened = (...names: string[]) => names.map((name) => ({ file: file(name), alreadyIn: [] }))
const place = (subject: string, course: string, chapter = '') => ({ subject, chapter, course, role: 'COURS' as const })

afterEach(() => vi.unstubAllGlobals())

describe('arrange', () => {
  it('réunit les fichiers du même cours et suit le type du modèle', () => {
    const { destinations, files } = arrange(opened('cm1.pdf', 'TD1 corrigé.pdf', 'autre.pdf'), [place('Réseaux', 'Routage'), { ...place('reseaux', 'ROUTAGE'), role: 'TD' }, place('Réseaux', 'TCP')])
    expect(destinations.map((d) => d.course)).toEqual(['Routage', 'TCP'])
    expect(files.map((f) => [f.destination, f.role])).toEqual([[0, 'COURS'], [0, 'TD'], [1, 'COURS']])
  })

  it('laisse la matière à choisir quand l’IA n’a rien proposé, avec un type d’après le nom', () => {
    expect(arrange(opened('TD1 corrigé.pdf'), []).files[0]?.role).toBe('CORRECTION')
    const { destinations } = arrange(opened('Chapitre_2.pdf', 'b.pdf'), [null])
    expect(destinations).toEqual([{ id: 0, subject: '', chapter: '', course: 'Chapitre 2' }, { id: 1, subject: '', chapter: '', course: 'b' }])
  })

  it('ne réunit pas les fichiers dont le cours est à compléter', () => {
    const { destinations } = arrange(opened('a.pdf', 'b.pdf'), [place('Réseaux', ''), place('Réseaux', '')])
    expect(destinations).toHaveLength(2)
  })

  it('lit les leçons avant les TD', () => {
    expect(lessonsFirst(opened('TD1.pdf', 'cm1.pdf', 'examen.pdf', 'cm2.pdf')).map((f) => f.file.name)).toEqual(['cm1.pdf', 'cm2.pdf', 'TD1.pdf', 'examen.pdf'])
  })
})

/** Serveur en mémoire : retient ce qui est créé. */
function server(sorting: Sorting, { askStatus = 202, failOnce = '' } = {}) {
  const subject = { id: 's1', name: 'Systèmes', description: '', color: 'bleu', icon: 'cpu', archived: false, courseCount: 1 }
  const subjects = [subject]
  const outlines: Record<string, { subject: unknown; chapters: { id: string; subjectId: string; title: string }[]; courses: { id: string; subjectId: string; chapterId: string | null; title: string }[] }> = {
    s1: { subject, chapters: [{ id: 'h1', subjectId: 's1', title: 'Processus' }], courses: [{ id: 'c1', subjectId: 's1', chapterId: 'h1', title: 'Ordonnancement' }] },
  }
  const created: string[] = []
  let failing = failOnce
  let next = 10
  vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const path = String(url).replace(/^\/api/, '').replace(/\?.*/, '')
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, string>) : {}
    const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
    if (path === '/sorting/files') {
      const sent = (init?.body as FormData).get('file') as File
      return sent.name.endsWith('.exe') ? reply({ detail: 'Format non pris en charge.' }, 422) : reply({ text: 'début', alreadyIn: sent.name === 'cm1.pdf' ? ['Vieux cours'] : [] })
    }
    if (path === '/sorting') return init?.method === 'GET' ? reply(sorting) : reply({ detail: 'Ollama ne répond pas.' }, init?.method === 'POST' ? askStatus : 200)
    if (path === '/subjects' && init?.method === 'GET') return reply(subjects)
    if (path === '/courses') return reply(Object.values(outlines).flatMap((o) => o.courses))
    const id = `n${next++}`
    if (path === '/subjects') {
      const added = { ...subject, ...body, id }
      subjects.push(added)
      outlines[id] = { subject: added, chapters: [], courses: [] }
      created.push(`matière ${body.name} ${body.color}`)
      return reply(added, 201)
    }
    const [, owner = '', kind] = /^\/subjects\/(\w+)\/(\w+)$/.exec(path) ?? []
    const outline = outlines[owner]
    if (outline && kind === 'outline') return reply(outline)
    if (outline && kind === 'chapters') {
      const chapter = { id, subjectId: owner, title: body.title ?? '' }
      outline.chapters.push(chapter)
      created.push(`chapitre ${body.title}`)
      return reply(chapter, 201)
    }
    if (outline && kind === 'courses') {
      const course = { id, subjectId: owner, chapterId: body.chapterId ?? null, title: body.title ?? '' }
      outline.courses.push(course)
      created.push(`cours ${body.title}`)
      return reply(course, 201)
    }
    const [, courseId] = /^\/courses\/(\w+)\/documents$/.exec(path) ?? []
    if (courseId) {
      const form = init?.body as FormData
      const { name } = form.get('file') as File
      if (name === failing) {
        failing = ''
        return reply({ detail: 'Disque plein.' }, 409)
      }
      created.push(`${name} ${String(form.get('role'))} dans ${courseId === 'c1' ? 'c1' : 'nouveau'}`)
      return reply({ id, courseId, title: name }, 201)
    }
    return reply({})
  }))
  return created
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <SortingPage /> }])} />
    </QueryClientProvider>,
  )
}
const job = { running: false, done: 1, total: 1, found: 1, skipped: 0, error: null }

it('ne crée rien avant la validation, puis crée ce qui manque', async () => {
  const created = server({ job, proposals: [place('Réseaux', 'Routage', 'Couche réseau'), place('Systèmes', 'Ordonnancement'), { ...place('Réseaux', 'Routage', 'Couche réseau'), role: 'TD' }] })
  show()
  const user = userEvent.setup({ applyAccept: false })
  await user.upload(screen.getByLabelText('Fichiers à ranger', { selector: 'input' }), [file('TD1.pdf'), file('cm1.pdf'), file('cm2.pdf'), file('virus.exe')])
  const first = await screen.findByRole('region', { name: 'Groupe 1' })
  expect(screen.getByText(/Format non pris en charge/)).toBeInTheDocument()
  expect(within(first).getByText('Nouvelle matière, elle sera créée.')).toBeInTheDocument()
  expect(within(first).getByText(/déjà dans StudyHub : Vieux cours/)).toBeInTheDocument()
  expect(within(first).getByLabelText('Type de TD1.pdf')).toHaveValue('TD')
  const second = screen.getByRole('region', { name: 'Groupe 2' })
  expect(await within(second).findByText('Celui du cours existant.')).toBeInTheDocument()
  expect(created).toEqual([])

  await user.click(screen.getByRole('button', { name: 'Ranger 3 fichiers' }))
  expect(await screen.findByText(/Tout est rangé/)).toBeInTheDocument()
  expect(created).toEqual(['matière Réseaux indigo', 'chapitre Couche réseau', 'cours Routage', 'cm1.pdf COURS dans nouveau', 'cm2.pdf COURS dans c1', 'TD1.pdf TD dans nouveau'])
})

it('garde la matière écrite avant de déposer, même sans IA', async () => {
  server({ job: null, proposals: [] }, { askStatus: 503 })
  show()
  await userEvent.type(screen.getByLabelText('Matière de ces fichiers (facultatif)'), 'Biologie')
  expect(screen.getByText('Nouvelle matière, elle sera créée quand tu valideras.')).toBeInTheDocument()
  await userEvent.upload(screen.getByLabelText('Fichiers à ranger', { selector: 'input' }), [file('a.pdf')])
  expect(within(await screen.findByRole('region', { name: 'Groupe 1' })).getByLabelText('Matière')).toHaveValue('Biologie')
  const sent = vi.mocked(fetch).mock.calls.find(([url, init]) => String(url).endsWith('/sorting') && init?.method === 'POST')
  expect(JSON.parse(String(sent?.[1]?.body))).toMatchObject({ subject: 'Biologie', files: [{ name: 'a.pdf' }] })
})

it('recommence après un échec sans créer deux fois', async () => {
  const created = server({ job, proposals: [place('Réseaux', 'Routage')] }, { failOnce: 'cm1.pdf' })
  show()
  await userEvent.upload(screen.getByLabelText('Fichiers à ranger', { selector: 'input' }), [file('cm1.pdf')])
  await userEvent.click(await screen.findByRole('button', { name: 'Ranger 1 fichier' }))
  expect(await screen.findByText('Disque plein.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(await screen.findByText(/Tout est rangé/)).toBeInTheDocument()
  expect(created).toEqual(['matière Réseaux indigo', 'cours Routage', 'cm1.pdf COURS dans nouveau'])
})

it('se range à la main sans IA, avec un fichier déplacé dans un autre cours', async () => {
  const created = server({ job: null, proposals: [] }, { askStatus: 503 })
  show()
  await userEvent.upload(screen.getByLabelText('Fichiers à ranger', { selector: 'input' }), [file('a.pdf'), file('b.pdf')])
  expect(await screen.findByText(/Ollama ne répond pas/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ranger 2 fichiers' })).toBeDisabled()
  const first = screen.getByRole('region', { name: 'Groupe 1' })
  await userEvent.type(within(first).getByLabelText('Matière'), 'systemes')
  await userEvent.click(within(first).getByRole('button', { name: 'Mettre cette matière partout' }))
  await userEvent.selectOptions(screen.getByLabelText('Déplacer b.pdf'), 'a')
  expect(screen.queryByRole('region', { name: 'Groupe 2' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ranger 2 fichiers' }))
  expect(await screen.findByText(/Tout est rangé/)).toBeInTheDocument()
  expect(created).toEqual(['cours a', 'a.pdf COURS dans nouveau', 'b.pdf COURS dans nouveau'])
})
