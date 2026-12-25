import { expect, test, type Locator, type Page } from '@playwright/test'
import { shot, watchProblems } from './outils/outils'

async function add(page: Page, open: Locator, fields: Record<string, string>, submit: string) {
  await open.click()
  const dialog = page.getByRole('dialog')
  for (const [label, value] of Object.entries(fields)) await dialog.getByLabel(label, { exact: true }).fill(value)
  await dialog.getByRole('button', { name: submit }).click()
  await expect(dialog).toBeHidden()
}

async function drag(page: Page, handle: Locator, target: Locator) {
  const from = await handle.boundingBox()
  const to = await target.boundingBox()
  if (!from || !to) throw new Error('Élément invisible')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y - 8, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 })
  await page.waitForTimeout(250)
  await page.mouse.up()
}

test('organise un programme complet, du premier démarrage à la suppression', async ({ page, request }) => {
  const status = (await (await request.get('/api/auth/status')).json()) as { initialized: boolean }
  expect(status.initialized, 'Ce test exige une instance vide').toBe(false)
  const problems = watchProblems(page)

  await test.step('créer le compte', async () => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeVisible()
    await shot(page, '01-compte')
    await page.getByLabel('Nom d’utilisateur').fill('etudiant')
    await page.getByLabel('Mot de passe').fill('un-secret-solide')
    await page.getByRole('button', { name: 'Créer mon compte' }).click()
    await expect(page.getByRole('heading', { name: 'Commence par une matière' })).toBeVisible()
    await shot(page, '02-vide')
  })

  const newSubject = page.getByRole('button', { name: 'Nouvelle matière' })
  await test.step('créer trois matières', async () => {
    await newSubject.click()
    await page.getByLabel('Nom', { exact: true }).fill('Systèmes d’exploitation')
    await page.getByLabel('Description (facultative)').fill('Processus, mémoire et fichiers')
    await page.getByRole('radio', { name: 'Turquoise' }).check()
    await page.getByRole('radio', { name: 'Processeur' }).check()
    await shot(page, '03-nouvelle-matiere')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await expect(page.getByRole('heading', { name: 'Systèmes d’exploitation' })).toBeVisible()
    for (const name of ['Histoire de l’art', 'Droit constitutionnel']) {
      await page.getByRole('navigation').getByRole('link', { name: 'Mes matières' }).click()
      await add(page, newSubject, { Nom: name }, 'Créer la matière')
    }
  })

  await test.step('réordonner les matières', async () => {
    await page.getByRole('navigation').getByRole('link', { name: 'Mes matières' }).click()
    const rows = page.getByRole('main').getByRole('listitem')
    await expect(rows).toHaveCount(3)
    await drag(page, page.getByRole('button', { name: 'Déplacer Droit constitutionnel' }), rows.first())
    await expect(rows.first()).toContainText('Droit constitutionnel')
    await page.waitForLoadState('networkidle')
    await page.reload()
    await expect(rows.first()).toContainText('Droit constitutionnel')
    await shot(page, '04-matieres')
  })

  await test.step('ajouter chapitres et cours', async () => {
    await page.getByRole('link', { name: /Systèmes d’exploitation/ }).click()
    const newChapter = page.getByRole('button', { name: 'Ajouter un chapitre' })
    await add(page, newChapter, { Titre: 'Gestion des processus' }, 'Créer le chapitre')
    await add(page, newChapter, { Titre: 'Gestion de la mémoire' }, 'Créer le chapitre')
    const inProcess = page.getByRole('button', { name: 'Ajouter un cours dans Gestion des processus' })
    await add(page, inProcess, { Titre: 'Création avec fork', 'Description (facultative)': 'Père, fils et valeur de retour' }, 'Créer le cours')
    await add(page, inProcess, { Titre: 'Pagination' }, 'Créer le cours')
    await add(page, page.getByRole('button', { name: 'Ajouter un cours', exact: true }), { Titre: 'Introduction' }, 'Créer le cours')
  })

  const memory = page.getByRole('region', { name: 'Gestion de la mémoire' })
  await test.step('déplacer un cours vers un autre chapitre, à la souris', async () => {
    await drag(page, page.getByTitle('Déplacer Pagination'), memory.getByRole('button', { name: /Ajouter un cours/ }))
    await expect(memory.getByRole('link', { name: 'Pagination' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.reload()
    await expect(memory.getByRole('link', { name: 'Pagination' })).toBeVisible()
    await shot(page, '05-matiere')
  })

  await test.step('déplacer un cours au clavier', async () => {
    await page.getByRole('button', { name: 'Actions pour Introduction' }).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name: 'Monter' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(memory.getByRole('link', { name: 'Introduction' })).toBeVisible()
    await page.waitForLoadState('networkidle')
  })

  await test.step('monter un chapitre', async () => {
    await page.getByRole('button', { name: 'Actions pour le chapitre Gestion de la mémoire' }).click()
    await page.getByRole('menuitem', { name: 'Monter' }).click()
    await expect(page.getByRole('region').first()).toHaveAccessibleName('Gestion de la mémoire')
  })

  await test.step('supprimer un chapitre conserve ses cours', async () => {
    await page.getByRole('button', { name: 'Actions pour le chapitre Gestion de la mémoire' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await page.getByRole('button', { name: 'Supprimer le chapitre' }).click()
    await expect(page.getByRole('region', { name: 'Sans chapitre' }).getByRole('link', { name: 'Pagination' })).toBeVisible()
  })

  await test.step('modifier un cours, puis le retrouver sans taper les accents', async () => {
    await page.getByRole('link', { name: /Création avec fork/ }).click()
    await expect(page.getByRole('heading', { name: 'Création avec fork' })).toBeVisible()
    await page.getByRole('button', { name: 'Actions pour Création avec fork' }).click()
    await page.getByRole('menuitem', { name: 'Modifier' }).click()
    await page.getByLabel('Titre').fill('Création de processus')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByRole('heading', { name: 'Création de processus' })).toBeVisible()
    await shot(page, '06-cours')
    await page.getByRole('navigation').getByRole('link', { name: 'Mes cours' }).click()
    await page.getByLabel('Rechercher un cours').fill('creation')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1)
  })

  await test.step('archiver puis restaurer', async () => {
    await page.getByRole('navigation').getByRole('link', { name: 'Mes matières' }).click()
    await page.getByRole('button', { name: 'Actions pour Histoire de l’art' }).click()
    await page.getByRole('menuitem', { name: 'Archiver' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click()
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2)
    await page.getByRole('link', { name: 'Archives' }).click()
    await page.getByRole('button', { name: 'Actions pour Histoire de l’art' }).click()
    await page.getByRole('menuitem', { name: 'Restaurer' }).click()
    await expect(page.getByText('Aucune matière archivée')).toBeVisible()
  })

  await test.step('passer en thème sombre', async () => {
    await page.getByRole('navigation').getByRole('link', { name: 'Paramètres' }).click()
    await page.getByRole('radio', { name: 'Sombre' }).check()
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await shot(page, '07-parametres-sombre')
    await page.goto('/matieres')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3)
    await shot(page, '08-matieres-sombre')
    await page.getByRole('link', { name: /Systèmes d’exploitation/ }).click()
    await expect(page.getByRole('region').first()).toBeVisible()
    await shot(page, '09-matiere-sombre')
    await page.setViewportSize({ width: 360, height: 800 })
    await shot(page, '10-mobile')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    expect(overflow, 'défilement horizontal sur mobile').toBe(false)
    await page.setViewportSize({ width: 1280, height: 720 })
  })

  await test.step('se déconnecter, échouer, se reconnecter', async () => {
    expect(problems).toEqual([])
    await page.getByRole('button', { name: /Se déconnecter/ }).click()
    await page.getByLabel('Nom d’utilisateur').fill('etudiant')
    await page.getByLabel('Mot de passe').fill('faux')
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page.getByRole('alert')).toHaveText('Nom d’utilisateur ou mot de passe incorrect.')
    await page.getByLabel('Mot de passe').fill('un-secret-solide')
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page.getByRole('navigation')).toBeVisible()
  })

  await test.step('supprimer une matière', async () => {
    await page.goto('/matieres')
    await page.getByRole('button', { name: 'Actions pour Systèmes d’exploitation' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await expect(page.getByRole('dialog')).toContainText('3 cours')
    await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2)
  })
})
