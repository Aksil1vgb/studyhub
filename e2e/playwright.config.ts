import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  // Port 8091 : une instance de test vide, jamais celle qui contient les vrais cours.
  // Les parcours partagent le compte unique de l'application.
  workers: 1,
  timeout: 60_000,
  webServer: { command: 'node faux-ollama.mjs', port: 11435, reuseExistingServer: true },
  use: {
    baseURL: process.env.STUDYHUB_URL ?? 'http://localhost:8091',
    channel: 'chrome',
    locale: 'fr-FR',
    screenshot: 'only-on-failure',
  },
})
