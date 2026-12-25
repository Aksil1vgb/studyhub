import { expect, test, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './outils/outils'

const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)

/** Prépare des données sans passer par l'écran, avec la session de la page. */
async function add(page: Page, path: string, data: object): Promise<{ id: string }> {
  const token = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value ?? ''
  const response = await page.request.post(`/api${path}`, { data, headers: { 'X-XSRF-TOKEN': token } })
  expect(response.status(), path).toBe(201)
  return (await response.json()) as { id: string }
}

test('passe un examen, l’évalue et suit sa progression', async ({ page }) => {
  test.setTimeout(100_000)
  const problems = watchProblems(page)
  await signIn(page)
  const nav = page.getByRole('navigation', { name: 'Navigation principale' })
  const dialog = page.getByRole('dialog')

  await test.step('préparer deux cours', async () => {
    const subject = await add(page, '/subjects', { name: 'Révisions d’examen', description: '', color: 'violet', icon: 'livre' })
    for (const [title, size] of [['Parcours de graphes', 14], ['Ordonnancement et processus', 8]] as const) {
      const course = await add(page, `/subjects/${subject.id}/courses`, { title, description: '', chapterId: null })
      for (let i = 1; i <= size; i++) {
        await add(page, `/courses/${course.id}/quiz/questions`, {
          level: ['KNOWLEDGE', 'UNDERSTANDING', 'APPLICATION'][i % 3], statement: `${title}, question ${i} : que vaut le résultat ?`,
          choices: [
            { text: 'La bonne valeur', correct: true, explanation: 'C’est la définition.' },
            { text: 'Une valeur trop grande', correct: false, explanation: 'On a compté deux fois.' },
            { text: 'Une valeur trop petite', correct: false, explanation: 'Il manque un terme.' },
          ],
        })
      }
      await add(page, `/courses/${course.id}/exercises`, {
        title: `Dérouler l’algorithme (${title})`, statement: 'Déroule l’algorithme à la main et donne chaque étape.', difficulty: 'MEDIUM', notions: [],
        hint: '', method: '', solution: 'On part du sommet A, puis on visite B et C.', mistakes: '',
      })
    }
  })

  await test.step('choisir et commencer', async () => {
    await nav.getByRole('link', { name: 'Examens blancs' }).click()
    await expect(page.getByRole('button', { name: 'Commencer l’examen' })).toBeDisabled()
    await page.getByRole('checkbox', { name: 'Révisions d’examen' }).check()
    await expect(page.getByText('22 questions disponibles. 1 point chacune.')).toBeVisible()
    await page.getByLabel('Titre').fill('Partiel blanc')
    await page.getByLabel('Questions de QCM').fill('20')
    await shot(page, '130-nouvel-examen')
    await page.getByRole('button', { name: 'Commencer l’examen' }).click()
    await expect(page.getByRole('timer')).toHaveText(/^4[45]:\d\d$/)
  })

  await test.step('répondre, recharger et terminer', async () => {
    const goto = (n: number) => page.getByRole('button', { name: new RegExp(`^(Question|Exercice) ${n},`) }).click()
    await page.getByLabel('Une valeur trop grande').check()
    await expect(page.getByText('1 réponse enregistrée sur 21')).toBeVisible()
    await shot(page, '131-examen-en-cours')
    // L'examen reprend à la première question sans réponse.
    await page.reload()
    await expect(page.getByText(/^Question 2 sur 21/)).toBeVisible()
    for (let n = 2; n <= 19; n++) {
      await page.getByLabel(n % 5 ? 'La bonne valeur' : 'Une valeur trop petite').check()
      await page.getByRole('button', { name: 'Suivante' }).click()
    }
    await goto(21)
    await page.getByLabel('Ta réponse').fill('Je pars de A, puis je visite B.')
    await expect(page.getByText('Enregistré', { exact: true })).toBeVisible()
    await shot(page, '132-exercice-examen')
    await page.setViewportSize({ width: 360, height: 740 })
    await shot(page, '132b-exercice-examen-mobile')
    await noOverflow(page)
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(page.getByText('La bonne valeur, juste')).toHaveCount(0)
    await page.getByRole('button', { name: 'Terminer', exact: true }).click()
    await expect(dialog).toContainText('1 question n’a pas de réponse.')
    await dialog.getByRole('button', { name: 'Terminer et voir la correction' }).click()
    await expect(page.getByText('Il te reste 1 exercice à évaluer')).toBeVisible()
  })

  await test.step('évaluer et lire la note', async () => {
    await expect(page.getByText('On part du sommet A, puis on visite B et C.')).toBeVisible()
    await page.getByRole('button', { name: 'Réussi en partie' }).click()
    // 15 questions justes et 2,5 points d'exercice sur 25.
    await expect(page.getByRole('region', { name: 'Note' })).toContainText('14 sur 20')
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot(page, '133-note')
    await page.getByRole('checkbox', { name: 'Seulement mes erreurs (6)' }).check()
    await expect(page.getByText('Mauvaise réponse')).toHaveCount(4)
    await expect(page.getByText('Sans réponse')).toHaveCount(1)
  })

  await test.step('suivre sa progression', async () => {
    await nav.getByRole('link', { name: 'Statistiques' }).click()
    await expect(page.getByText('Partiel blanc')).toBeVisible()
    await page.getByText('Révisions d’examen').click()
    await shot(page, '134-statistiques')
    await page.getByRole('link', { name: /^Parcours de graphes/ }).first().click()
    await expect(page.getByRole('heading', { name: 'Pour atteindre « Maîtrisé »' })).toBeVisible()
    await expect(page.getByText('Au moins 20 réponses évaluées')).toBeVisible()
    await shot(page, '135-progression')
    await nav.getByRole('link', { name: 'Mes matières' }).click()
    await page.getByRole('link', { name: /Révisions d’examen/ }).click()
    await expect(page.getByRole('region', { name: 'Progression de la matière' })).toBeVisible()
    await shot(page, '139-matiere')
    await nav.getByRole('link', { name: 'Tableau de bord' }).click()
    await expect(page.getByRole('link', { name: 'Voir les statistiques' })).toBeVisible()
    await shot(page, '136-tableau-de-bord')
  })

  await test.step('petit écran et thème sombre', async () => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/statistiques')
    await expect(page.getByRole('heading', { name: 'Où en sont tes cours' })).toBeVisible()
    await shot(page, '137-statistiques-mobile')
    await noOverflow(page)
    await page.goto('/examens')
    await expect(page.getByRole('heading', { name: 'Nouvel examen' })).toBeVisible()
    await noOverflow(page)
    await page.getByRole('link', { name: /Partiel blanc/ }).click()
    await expect(page.getByRole('heading', { name: 'Analyse' })).toBeVisible()
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(400) // fin du fondu entre les deux thèmes
    await shot(page, '138-note-sombre-mobile')
    await noOverflow(page)
  })
  expect(problems).toEqual([])
})
