import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { Page } from './Page'

afterEach(() => vi.unstubAllGlobals())

const show = () =>
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: '/un', element: <Page title="Un">un</Page> }, { path: '/deux', element: <Page title="Deux">deux</Page> }], {
        initialEntries: ['/un', '/deux'],
      })}
    />,
  )

it('revient en arrière, puis repart en avant', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Revenir en arrière' }))
  expect(await screen.findByRole('heading', { name: 'Un' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Aller en avant' }))
  expect(await screen.findByRole('heading', { name: 'Deux' })).toBeVisible()
})

it('désactive une flèche qui ne mène nulle part', () => {
  vi.stubGlobal('navigation', { canGoBack: true, canGoForward: false })
  show()
  expect(screen.getByRole('button', { name: 'Revenir en arrière' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Aller en avant' })).toBeDisabled()
})
