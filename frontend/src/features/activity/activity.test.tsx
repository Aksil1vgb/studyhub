import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { duration, localDay } from '../../lib/format'
import { lastDays, useStudyTime } from './activity'

const sent: number[] = []
beforeEach(() => {
  sent.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    sent.push((JSON.parse(init.body as string) as { seconds: number }).seconds)
    return new Response(null, { status: 204 })
  })
})
afterEach(() => vi.useRealTimers())

function start() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  )
  return renderHook(() => useStudyTime('c'), { wrapper })
}
const total = () => sent.reduce((a, b) => a + b, 0)

it('compte le temps actif et envoie le reste en quittant', async () => {
  const { unmount } = start()
  await vi.advanceTimersByTimeAsync(40_000)
  expect(sent).toEqual([30])
  unmount()
  expect(sent).toEqual([30, 10])
})

it('s’arrête après cinq minutes sans action, puis reprend', async () => {
  const { unmount } = start()
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(total()).toBeLessThanOrEqual(300)
  expect(total()).toBeGreaterThanOrEqual(270)
  window.dispatchEvent(new Event('keydown'))
  await vi.advanceTimersByTimeAsync(30_000)
  unmount()
  expect(total()).toBeGreaterThan(320)
})

it('calcule les jours et les durées', () => {
  expect(lastDays(3, new Date(2026, 2, 1, 0, 30))).toEqual(['2026-02-27', '2026-02-28', '2026-03-01'])
  expect(localDay(new Date(2026, 11, 24, 0, 5))).toBe('2026-12-24')
  expect([0, 20, 60, 3599, 3600, 7500].map(duration)).toEqual(['0 min', '< 1 min', '1 min', '59 min', '1 h', '2 h 05'])
})
