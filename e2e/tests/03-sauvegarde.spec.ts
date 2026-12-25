import { expect, test } from '@playwright/test'
import { file, pdf, shot, signIn, watchProblems } from './outils/outils'

test('affiche l’activité, sauvegarde et restaure', async ({ page }, info) => {
  const problems = watchProblems(page)
  await signIn(page)
  const home = page.getByRole('navigation').getByRole('link', { name: 'Tableau de bord' })
  const settings = page.getByRole('navigation').getByRole('link', { name: 'Paramètres' })

  await test.step('préparer un cours, le lire et prendre une note', async () => {
    await page.goto('/matieres')
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Langages formels')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await page.getByRole('button', { name: 'Ajouter un cours', exact: true }).click()
    await page.getByLabel('Titre').fill('Automates finis')
    await page.getByRole('button', { name: 'Créer le cours' }).click()
    await page.getByRole('link', { name: 'Automates finis' }).click()
    await page.getByLabel('Fichiers à importer').setInputFiles([file('Chapitre 2.pdf', pdf(20, 'Automates'))])
    await page.getByRole('button', { name: 'Importer', exact: true }).click()
    await page.getByRole('button', { name: 'Terminer' }).click()
    await page.getByRole('link', { name: /Chapitre 2/ }).click()
    const input = page.getByRole('textbox', { name: 'Page', exact: true })
    await input.fill('8')
    await input.press('Enter')
    await expect(input).toHaveValue('8')
    await page.getByRole('button', { name: 'Notes', exact: true }).click()
    await page.getByRole('button', { name: 'Nouvelle note' }).click()
    await page.getByLabel('Titre de la note').fill('Lemme de l’étoile')
    await page.waitForTimeout(3000)
    await home.click()
  })

  await test.step('retrouver l’activité réelle', async () => {
    await expect(page.getByRole('link', { name: /Chapitre 2/ })).toContainText('Automates finis, page 8 sur 20')
    await expect(page.getByRole('link', { name: /Lemme de l’étoile/ })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Temps par matière' })).toContainText('Langages formels< 1 min')
    await expect(page.getByText('Tes données n’ont encore aucune sauvegarde.')).toBeVisible()
    // Quelques jours d'activité de plus, pour vérifier le graphique.
    const course = ((await (await page.request.get('/api/courses')).json()) as { id: string; title: string }[]).find((c) => c.title === 'Automates finis')
    const token = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value ?? ''
    for (const [ago, times] of [[0, 20], [1, 35]] as const) {
      const day = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
      for (let i = 0; i < times; i++) {
        const sent = await page.request.post('/api/activity', { data: { courseId: course?.id, day, seconds: 120 }, headers: { 'X-XSRF-TOKEN': token } })
        expect(sent.status()).toBe(204)
      }
    }
    await page.reload()
    await expect(page.getByRole('strong').filter({ hasText: '1 h 50' })).toBeVisible()
    await shot(page, '09-tableau-de-bord')
    await page.getByRole('link', { name: /Lemme de l’étoile/ }).click()
    await expect(page.getByLabel('Titre de la note')).toHaveValue('Lemme de l’étoile')
  })

  const backup = info.outputPath('sauvegarde.zip')
  await test.step('télécharger une sauvegarde', async () => {
    await settings.click()
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Télécharger une sauvegarde' }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^studyhub-\d{4}-\d\d-\d\d\.zip$/)
    await download.saveAs(backup)
    await expect(page.getByText(/^Dernière sauvegarde/)).toBeVisible()
  })

  await test.step('perdre ses données', async () => {
    await page.goto('/matieres')
    await page.getByRole('button', { name: 'Actions pour Langages formels' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Créée après')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await expect(page.getByRole('heading', { name: 'Créée après' })).toBeVisible()
    await settings.click()
  })

  const chosen = page.getByLabel('Sauvegarde à restaurer')
  await test.step('refuser un autre fichier', async () => {
    await chosen.setInputFiles([file('photos.zip', Buffer.from('rien'))])
    await page.getByRole('button', { name: 'Remplacer mes données' }).click()
    await expect(page.getByRole('alert')).toContainText('n\'est pas une sauvegarde StudyHub')
    await page.getByRole('button', { name: 'Annuler' }).click()
    expect(problems.splice(0)).toHaveLength(1)
  })

  await test.step('tout restaurer', async () => {
    await chosen.setInputFiles(backup)
    await shot(page, '10-restauration')
    await page.getByRole('button', { name: 'Remplacer mes données' }).click()
    await expect(page.getByText('Sauvegarde restaurée.')).toBeVisible()
    await expect(page.getByText(/StudyHub a gardé une copie/)).toBeVisible()
    await shot(page, '11-sauvegarde')
    await home.click()
    await expect(page.getByRole('strong').filter({ hasText: '1 h 50' })).toBeVisible()
    await page.getByRole('link', { name: /Chapitre 2/ }).click()
    await expect(page.getByRole('region', { name: 'Pages du document' }).getByText('Automates page 8', { exact: true })).toBeInViewport()
    await page.goto('/matieres')
    await expect(page.getByRole('link', { name: /Langages formels/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /Créée après/ })).toHaveCount(0)
  })

  await test.step('thème sombre et petit écran', async () => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/')
    await expect(page.getByRole('strong').filter({ hasText: '1 h 50' })).toBeVisible()
    await shot(page, '12-tableau-mobile')
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  })
  expect(problems).toEqual([])
})
