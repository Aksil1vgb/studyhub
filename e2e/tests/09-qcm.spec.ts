import { expect, test, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './outils/outils'

const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)

/** Choix justes de chaque question du faux modèle. */
const right: Record<string, string[]> = {
  'Quels sont les états possibles d’un processus ?': ['Prêt', 'Élu', 'Bloqué'],
  'Pourquoi un processus passe-t-il à l’état bloqué ?': ['Il attend une lecture sur le disque'],
  'Avec le tourniquet, 5 processus prêts et un quantum de 10 ms, combien de temps un processus attend-il au plus ?': ['40 ms'],
}

/** Répond à la question affichée. Les questions et les choix arrivent dans le désordre. */
async function answer(page: Page, correctly: boolean) {
  const statement = (await page.getByRole('main').locator('legend').innerText()).trim()
  const choices = right[statement] ?? []
  if (correctly) for (const name of choices) await page.getByLabel(name, { exact: true }).check()
  else await page.getByLabel(/^(Compilé|Son quantum est écoulé|50 ms)$/).check()
}

test('prépare des questions, répond et retravaille les erreurs', async ({ page }) => {
  test.setTimeout(100_000)
  const problems = watchProblems(page)
  await signIn(page)
  const nav = page.getByRole('navigation', { name: 'Navigation principale' })
  const parts = page.getByRole('navigation', { name: 'Parties du cours' })
  const dialog = page.getByRole('dialog')

  await test.step('préparer un cours et ses questions', async () => {
    await nav.getByRole('link', { name: 'Mes matières' }).click()
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Questions de système')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await page.getByRole('button', { name: 'Ajouter un cours', exact: true }).click()
    await dialog.getByLabel('Titre').fill('États et tourniquet')
    await dialog.getByRole('button', { name: 'Créer le cours' }).click()
    await page.getByRole('link', { name: 'États et tourniquet' }).click()
    await page.getByLabel('Fichiers à importer').setInputFiles('fichiers/ordonnancement.pdf')
    await dialog.getByRole('button', { name: 'Importer' }).click()
    await dialog.getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText('1 document attend ta relecture.')).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Tout valider' }).click()
    await dialog.getByRole('button', { name: 'Valider' }).click()
    await expect(dialog).toBeHidden()
    await parts.getByRole('link', { name: 'QCM' }).click()
    await expect(page.getByText(/n’a pas encore de questions/)).toBeVisible()
    await page.getByRole('button', { name: 'Préparer des questions' }).click()
    await dialog.getByRole('button', { name: 'Commencer' }).click()
    // Cinq questions proposées : une cite un passage absent, une autre est ambiguë.
    await expect(page.getByText('Lecture terminée : 3 questions vérifiées.')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('checkbox', { name: 'Raisonnement approfondi, aucune question' })).toBeDisabled()
    await shot(page, '90-qcm')
  })

  await test.step('répondre avec correction immédiate', async () => {
    await page.getByRole('button', { name: 'Commencer (3 questions)' }).click()
    await expect(page.getByText(/^Question 1 sur 3/)).toBeVisible()
    await shot(page, '91-question')
    await answer(page, false)
    await page.getByRole('button', { name: 'Valider' }).click()
    await expect(page.getByText('Mauvaise réponse')).toBeVisible()
    await page.getByText(/Rédigé par l’IA d’après ton cours : ordonnancement/).click()
    await expect(page.getByRole('blockquote')).toBeVisible()
    await shot(page, '92-correction')
    for (const last of [false, true]) {
      await page.getByRole('button', { name: 'Suivante' }).click()
      await answer(page, true)
      await page.getByRole('button', { name: 'Valider' }).click()
      await expect(page.getByText('Bonne réponse', { exact: true })).toBeVisible()
      if (!last) await page.reload() // Une série reprend où elle en était.
      if (!last) await page.getByRole('button', { name: 'Précédente' }).click()
    }
    await page.getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText('2 bonnes réponses sur 3')).toBeVisible()
    await shot(page, '93-resultat')
  })

  await test.step('refaire ses erreurs', async () => {
    await page.getByRole('button', { name: 'Refaire mes erreurs' }).click()
    await expect(page.getByText(/^Question 1 sur 1/)).toBeVisible()
    await answer(page, true)
    await page.getByRole('button', { name: 'Valider' }).click()
    await page.getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText('1 bonne réponse sur 1')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Refaire mes erreurs' })).toHaveCount(0)
    await page.getByRole('link', { name: 'États et tourniquet' }).click()
    await expect(page.getByRole('button', { name: /Travailler mes erreurs/ })).toHaveCount(0)
    await expect(page.getByText('2 bonnes réponses sur 3')).toBeVisible()
  })

  await test.step('ajouter une question et corriger à la fin', async () => {
    await page.getByRole('button', { name: 'Nouvelle question' }).click()
    await dialog.getByLabel('Niveau').selectOption('Raisonnement approfondi')
    await dialog.getByLabel('Question').fill('Que devient l’attente si q double ?')
    await dialog.getByLabel('Choix 1', { exact: true }).fill('Elle double')
    await dialog.getByLabel('Choix 1 juste').check()
    await dialog.getByLabel('Choix 2', { exact: true }).fill('Elle ne change pas')
    await dialog.getByRole('button', { name: 'Retirer le choix 4' }).click()
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Un choix est vide.')
    await dialog.getByRole('button', { name: 'Retirer le choix 3' }).click()
    await shot(page, '94-nouvelle-question')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    for (const name of [/^Connaissances/, /^Compréhension/, /^Application/]) await page.getByRole('checkbox', { name }).uncheck()
    await page.getByRole('radio', { name: 'À la fin de la série' }).check()
    await page.getByRole('button', { name: 'Commencer (1 question)' }).click()
    await expect(page.getByText('1 question sans réponse comptera comme fausse.')).toBeVisible()
    await page.getByLabel('Elle double').check()
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByText(/sans réponse/)).toHaveCount(0)
    await expect(page.getByText('Bonne réponse', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText('Raisonnement approfondi : 1 sur 1')).toBeVisible()
  })

  await test.step('petit écran et thème sombre', async () => {
    await page.getByRole('link', { name: 'États et tourniquet' }).click()
    await page.setViewportSize({ width: 360, height: 740 })
    await shot(page, '95-qcm-mobile')
    await noOverflow(page)
    await page.getByRole('link', { name: /2 bonnes réponses sur 3/ }).click()
    await expect(page.getByRole('heading', { name: 'Correction' })).toBeVisible()
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(400) // fin du fondu entre les deux thèmes
    await shot(page, '96-resultat-sombre-mobile')
    await noOverflow(page)
  })

  // Le seul refus attendu : la question avec un choix vide.
  expect(problems).toEqual([expect.stringContaining('status of 400')])
})
