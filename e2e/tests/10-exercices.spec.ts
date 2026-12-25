import { expect, test } from '@playwright/test'
import { file, shot, signIn, watchProblems } from './outils/outils'

const sheet = `Exercice 1 : Attente
Trois processus sont prêts et le quantum vaut 10 ms.
Combien de temps le dernier attend-il au plus ?

Exercice 2 : Petit quantum
Explique ce que change un quantum très petit.
`
const corrected = `Exercice 2
Il multiplie les changements de contexte, et le processeur passe moins de temps à calculer.
`

test('récupère les exercices des documents, s’entraîne puis en invente', async ({ page }) => {
  test.setTimeout(100_000)
  const problems = watchProblems(page)
  await signIn(page)
  const nav = page.getByRole('navigation', { name: 'Navigation principale' })
  const parts = page.getByRole('navigation', { name: 'Parties du cours' })
  const dialog = page.getByRole('dialog')
  const main = page.getByRole('main')

  await test.step('importer un cours, son TD et la correction', async () => {
    await nav.getByRole('link', { name: 'Mes matières' }).click()
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Entraînement au système')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await page.getByRole('button', { name: 'Ajouter un cours', exact: true }).click()
    await dialog.getByLabel('Titre').fill('Ordonnancement')
    await dialog.getByRole('button', { name: 'Créer le cours' }).click()
    await page.getByRole('link', { name: 'Ordonnancement' }).click()
    const input = page.getByLabel('Fichiers à importer')
    await input.setInputFiles([file('TD1.txt', Buffer.from(sheet)), file('TD1 corrigé.txt', Buffer.from(corrected))])
    await dialog.getByLabel('Type de TD1.txt').selectOption('TD')
    await dialog.getByLabel('Type de TD1 corrigé.txt').selectOption('CORRECTION')
    await dialog.getByRole('button', { name: 'Importer' }).click()
    await dialog.getByRole('button', { name: 'Terminer' }).click()
    await input.setInputFiles('fichiers/ordonnancement.pdf')
    await dialog.getByRole('button', { name: 'Importer' }).click()
    await dialog.getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText('3 documents attendent ta relecture.')).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Tout valider' }).click()
    await dialog.getByRole('button', { name: 'Valider' }).click()
    await expect(dialog).toBeHidden()
  })

  await test.step('récupérer les énoncés', async () => {
    await parts.getByRole('link', { name: 'Exercices' }).click()
    await expect(page.getByText(/n’a pas encore d’exercices/)).toBeVisible()
    await page.getByRole('button', { name: 'Récupérer mes exercices' }).click()
    await expect(dialog.getByRole('checkbox', { name: /^TD1/ })).toBeChecked()
    await shot(page, '100-recuperer')
    await dialog.getByRole('button', { name: 'Commencer' }).click()
    await expect(page.getByText('2 énoncés ajoutés, 1 correction retrouvée.')).toBeVisible()
    await shot(page, '101-liste')
  })

  await test.step('répondre, puis comparer avec la correction de l’enseignant', async () => {
    await page.getByRole('link', { name: /Petit quantum/ }).click()
    await expect(page.getByText('changements de contexte')).toHaveCount(0)
    await page.getByLabel('Ta réponse').fill('Le processeur change plus souvent de processus.')
    await expect(page.getByText('Enregistré', { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Ta réponse')).toHaveValue('Le processeur change plus souvent de processus.')
    await page.getByRole('button', { name: 'Faire relire ma réponse' }).click()
    await expect(page.getByText('Le modèle relit ta réponse.')).toBeVisible()
    await expect(page.getByText('Dessine l’ordre de passage.')).toBeVisible({ timeout: 15_000 })
    await shot(page, '102-avis')
    await page.getByRole('button', { name: 'Voir la correction' }).click()
    await dialog.getByRole('button', { name: 'Voir la correction' }).click()
    await expect(page.getByText(/Il multiplie les changements de contexte/)).toBeVisible()
    await page.getByRole('button', { name: 'Réussi en partie' }).click()
    await expect(page.getByRole('button', { name: 'Refaire l’exercice' })).toBeVisible()
    await shot(page, '103-correction')
    await page.getByRole('button', { name: 'Refaire l’exercice' }).click()
    await expect(page.getByText(/changements de contexte/)).toHaveCount(0)
    await expect(page.getByLabel('Ta réponse')).toHaveValue('')
    await expect(page.getByRole('heading', { name: 'Essais précédents' })).toBeVisible()
    await main.getByRole('link', { name: 'Ordonnancement, exercices' }).click()
  })

  await test.step('préparer les aides d’un exercice sans correction', async () => {
    await page.getByRole('link', { name: /Attente/ }).click()
    await expect(page.getByRole('button', { name: 'Voir la correction' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Préparer les aides' }).click()
    await expect(page.getByRole('button', { name: 'Voir un indice' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/20 ms/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Voir un indice' }).click()
    await expect(page.getByText('Qui passe avant lui ?')).toBeVisible()
    await shot(page, '104-indice')
    await page.getByRole('button', { name: 'Voir la correction' }).click()
    await expect(dialog.getByText(/Tu n’as encore rien écrit/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Voir la correction' }).click()
    await expect(page.getByText(/2 × 10 = 20 ms/)).toBeVisible()
    await expect(page.getByText(/cette correction peut quand même contenir une erreur/)).toBeVisible()
    await page.getByRole('button', { name: 'Pas réussi' }).click()
    await main.getByRole('link', { name: 'Ordonnancement, exercices' }).click()
    await page.getByLabel('Afficher').selectOption({ label: 'À refaire (1)' })
    await expect(main.getByRole('link', { name: /Attente/ })).toBeVisible()
    await page.getByLabel('Afficher').selectOption({ label: 'Tous (2)' })
  })

  await test.step('inventer un exercice et en écrire un', async () => {
    await page.getByRole('button', { name: 'Inventer des exercices' }).click()
    await expect(dialog.getByRole('checkbox', { name: /^ordonnancement/ })).toBeChecked()
    await dialog.getByRole('button', { name: 'Commencer' }).click()
    // Deux exercices proposés : le modèle ne trouve pas deux fois la même réponse au second.
    await expect(page.getByText('Lecture terminée : 1 exercice à vérifier.')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Inventé par l’IA, moyen, correction de l’IA')).toBeVisible()
    await page.getByRole('button', { name: 'Nouvel exercice' }).click()
    await dialog.getByLabel('Titre').fill('Mon exercice')
    await dialog.getByLabel('Énoncé').fill('Compare deux ordonnanceurs.')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByRole('heading', { name: 'Mon exercice', level: 1 })).toBeVisible()
    await page.getByRole('button', { name: 'Actions pour l’exercice' }).click()
    await page.getByRole('menuitem', { name: 'Écarter' }).click()
    await expect(page.getByText(/Cet exercice est écarté/)).toBeVisible()
    await main.getByRole('link', { name: 'Ordonnancement, exercices' }).click()
    await expect(page.getByRole('button', { name: 'Voir les exercices écartés (1)' })).toBeVisible()
  })

  await test.step('créer un exercice calculé', async () => {
    await page.getByRole('button', { name: 'Exercice calculé' }).click()
    await dialog.getByLabel('Type d’exercice').selectOption({ label: 'Arbre couvrant minimal (Kruskal)' })
    await shot(page, '107-type-calcule')
    await dialog.getByRole('button', { name: 'Créer l’exercice' }).click()
    await expect(page.getByRole('heading', { name: 'Arbre couvrant minimal avec Kruskal', level: 1 })).toBeVisible()
    await expect(page.getByText('Calculé par StudyHub, sans IA.')).toBeVisible()
    await expect(page.getByText('à vérifier')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Préparer les aides' })).toHaveCount(0)
    await expect(page.getByText(/Poids total : /)).toHaveCount(0)
    await shot(page, '108-exercice-calcule')
    await page.getByRole('button', { name: 'Voir la correction' }).click()
    await dialog.getByRole('button', { name: 'Voir la correction' }).click()
    await expect(page.getByText(/Poids total : .* = \d+\./)).toBeVisible()
    await shot(page, '109-correction-calculee')
    await main.getByRole('link', { name: 'Ordonnancement, exercices' }).click()
    await expect(page.getByText('Calculé par StudyHub, moyen, correction calculée')).toBeVisible()
  })

  await test.step('petit écran et thème sombre', async () => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(400) // fin du fondu entre les deux thèmes
    await shot(page, '105-liste-mobile')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.getByRole('link', { name: /Attente au tourniquet/ }).click()
    await expect(page.getByLabel('Ta réponse')).toBeVisible()
    await shot(page, '106-exercice-mobile')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  })

  expect(problems).toEqual([])
})
