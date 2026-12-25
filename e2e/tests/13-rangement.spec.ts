import { expect, test } from '@playwright/test'
import { file, pdf, shot, signIn, watchProblems } from './outils/outils'

test('range de nouveaux fichiers avec l’IA, puis sans elle', async ({ page }) => {
  test.setTimeout(100_000)
  const problems = watchProblems(page)
  await signIn(page)
  const input = page.locator('input[type=file]')

  await test.step('créer une matière qui existe déjà', async () => {
    await page.goto('/matieres')
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Physique générale')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await expect(page.getByRole('heading', { name: 'Physique générale' })).toBeVisible()
  })

  await test.step('proposer sans rien créer', async () => {
    await page.goto('/matieres')
    await page.getByRole('link', { name: 'Ranger de nouveaux cours' }).click()
    await shot(page, '130-deposer')
    await input.setInputFiles([
      file('TD1 parcours graphes.pdf', pdf(2, 'TD graphes')),
      file('lumiere.pdf', pdf(3, 'Optique')),
      file('graphes.md', Buffer.from('# Parcours en largeur\n\nOn visite les sommets avec une file.')),
      { name: 'diapos.pptx', mimeType: 'application/octet-stream', buffer: (await import('node:fs')).readFileSync('fichiers/diapos.pptx') },
    ])
    await expect(page.getByText(/L’IA locale cherche où les ranger/)).toBeVisible({ timeout: 30_000 })
    const graphs = page.getByRole('region', { name: 'Groupe', exact: false }).filter({ hasText: 'graphes.md' })
    await expect(graphs.getByLabel('Matière')).toHaveValue(/graphes$/i, { timeout: 40_000 })
    await expect(graphs).toContainText('TD1 parcours graphes.pdf')
    await expect(graphs.getByLabel('Type de TD1 parcours graphes.pdf')).toHaveValue('TD')
    await expect(page.getByRole('region').filter({ hasText: 'lumiere.pdf' }).getByLabel('Matière')).toHaveValue('Physique générale')
    await shot(page, '131-verifier')
    await graphs.getByLabel('Cours', { exact: true }).fill('Parcours de graphes')
  })

  await test.step('petit écran', async () => {
    await page.setViewportSize({ width: 360, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await shot(page, '132-verifier-mobile')
    await page.setViewportSize({ width: 1280, height: 720 })
  })

  await test.step('valider', async () => {
    await page.getByLabel('Déplacer diapos.pptx').selectOption('new')
    const other = page.getByRole('region', { name: 'Groupe 3' })
    await other.getByLabel('Cours', { exact: true }).fill('Diapositives')
    await page.getByRole('button', { name: 'Ranger 4 fichiers' }).click()
    await expect(page.getByText(/Tout est rangé/)).toBeVisible({ timeout: 30_000 })
    await shot(page, '133-range')
    await page.getByRole('link', { name: 'Parcours de graphes' }).click()
    await expect(page.getByRole('region', { name: 'Documents' }).getByRole('listitem')).toHaveCount(2)
  })

  await test.step('écrire soi-même la nouvelle matière', async () => {
    await page.goto('/ranger')
    await page.getByLabel('Matière de ces fichiers (facultatif)').fill('Chimie')
    await shot(page, '134-matiere-connue')
    await input.setInputFiles([file('graphes de reactions.pdf', pdf(2, 'Réactions'))])
    const group = page.getByRole('region', { name: 'Groupe 1' })
    await expect(group.getByLabel('Matière')).toHaveValue('Chimie', { timeout: 40_000 })
    await expect(group).toContainText('Nouvelle matière, elle sera créée.')
    await expect(group.getByLabel('Cours', { exact: true })).toHaveValue('Parcours en largeur')
  })

  await test.step('signaler un fichier déjà rangé et une proposition manquante', async () => {
    await page.goto('/ranger')
    await input.setInputFiles([file('illisible.pdf', pdf(3, 'Optique'))])
    await expect(page.getByText('L’IA n’a pas su ranger 1 fichier.')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Ce fichier est déjà dans StudyHub : Optique.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Ranger 1 fichier' })).toBeDisabled()
    await page.getByRole('button', { name: 'Ne pas ranger illisible.pdf' }).click()
    await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeVisible()
  })

  expect(problems).toEqual([])
})
