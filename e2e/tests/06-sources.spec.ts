import { expect, test } from '@playwright/test'
import { shot, signIn, watchProblems } from './outils/outils'

test('répond d’après les documents validés, avec les passages utilisés', async ({ page }) => {
  test.setTimeout(120_000)
  const problems = watchProblems(page)
  await signIn(page)
  const nav = page.getByRole('navigation', { name: 'Navigation principale' })
  const question = page.getByLabel('Ta question')
  const useDocuments = page.getByRole('checkbox', { name: 'Avec mes documents' })

  await test.step('importer et valider un cours', async () => {
    await nav.getByRole('link', { name: 'Mes matières' }).click()
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Systèmes d’exploitation')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await page.getByRole('button', { name: 'Ajouter un cours', exact: true }).click()
    await page.getByRole('dialog').getByLabel('Titre').fill('Ordonnancement')
    await page.getByRole('dialog').getByRole('button', { name: 'Créer le cours' }).click()
    await page.getByRole('link', { name: 'Ordonnancement' }).click()
    await page.getByLabel('Fichiers à importer').setInputFiles(['fichiers/ordonnancement.pdf', 'fichiers/diapos.pptx'])
    await page.getByRole('dialog').getByRole('button', { name: 'Importer' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText('2 documents attendent ta relecture.')).toBeVisible({ timeout: 60_000 })
    await page.getByRole('link', { name: 'Poser une question sur ce cours' }).click()
    // Rien n'est validé : l'assistant ne prétend pas lire les documents.
    await expect(page.getByText(/Aucun document validé pour ce choix/)).toBeVisible()
    await expect(useDocuments).toBeHidden()
    await page.goBack()
    await page.getByRole('button', { name: 'Tout valider' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click()
    await page.getByRole('link', { name: 'Poser une question sur ce cours' }).click()
    await expect(page.getByText(/cherchée dans 2 documents validés/)).toBeVisible({ timeout: 20_000 })
    await expect(useDocuments).toBeChecked()
    await shot(page, '60-assistant-documents')
  })

  await test.step('obtenir une réponse sourcée', async () => {
    await question.fill('Qu’appelle-t-on quantum pour un processus ?')
    await question.press('Enter')
    await expect(page.getByText('D’après tes documents')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Voir le passage 1' })).toHaveCount(2)
    await expect(page.getByText('9', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Passage cité' })).toBeVisible()
    await page.waitForTimeout(300)
    await shot(page, '61-reponse-sourcee')
    await page.getByRole('button', { name: 'Voir le passage 1' }).first().click()
    await expect(page.getByRole('listitem').filter({ hasText: 'On appelle quantum' }).last()).toBeFocused()
  })

  await test.step('ouvrir le document à la page citée', async () => {
    await page.getByRole('link', { name: /^ordonnancement, page/ }).first().click()
    await expect(page).toHaveURL(/\/documents\/.+\?page=\d/)
    await expect(page.locator('.textLayer').first()).toBeVisible()
    const cited = new URL(page.url()).searchParams.get('page')!
    await expect(page.getByLabel('Page', { exact: true })).toHaveValue(cited)
    await page.goBack()
  })

  await test.step('reconnaître une question hors du cours', async () => {
    await question.fill('Quelle altitude atteignent les montagnes enneigées autour de la capitale de la Mongolie ?')
    await question.press('Enter')
    await expect(page.getByText('Je ne trouve pas la réponse dans tes documents.')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Absent de tes documents')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Répondre sans mes documents' })).toBeInViewport()
    await page.waitForTimeout(300)
    await shot(page, '62-absent')
    await page.getByRole('button', { name: 'Répondre sans mes documents' }).click()
    await expect(page.getByText('Connaissances du modèle, à vérifier avec ton cours')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Je ne trouve pas la réponse dans tes documents.')).toBeHidden()
  })

  await test.step('petit écran et thème sombre', async () => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.getByRole('button', { name: 'Voir le passage 1' }).first().scrollIntoViewIfNeeded()
    await shot(page, '63-sources-mobile')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(400) // fin du fondu entre les deux thèmes
    await shot(page, '64-sources-sombre')
  })

  expect(problems).toEqual([])
})
