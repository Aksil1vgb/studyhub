import { expect, it, vi } from 'vitest'
import { target } from './Slideshow'

vi.mock('react-pdf', () => ({ Page: () => null }))

it.each([
  ['ArrowRight', false, 4],
  ['PageDown', false, 4],
  [' ', false, 4],
  [' ', true, 2],
  ['ArrowLeft', false, 2],
  ['PageUp', false, 2],
  ['Home', false, 0],
  ['End', false, 9],
  ['a', false, undefined],
])('touche « %s », majuscule %s : page %s', (key, shift, page) => {
  expect(target(key, shift, 3, 9)).toBe(page)
})
