import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(cleanup)

// jsdom ne fournit pas l'ouverture modale de <dialog>.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

// Le faux serveur de chaque test ne connaît que sa page. La cloche, présente sur toutes, a son propre test.
vi.mock('./features/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
