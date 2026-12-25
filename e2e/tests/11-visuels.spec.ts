import { expect, test } from '@playwright/test'
import { shot, signIn, watchProblems } from './outils/outils'

const kinds = {
  graphe: ['Graphe', { 'Sorte de graphe': 'oui', Sommets: 'A, B, C, D, E', Arêtes: 'A B 4\nA C 1\nC B 2\nB D 5\nC D 8\nD E 3\nE D 3' }],
  pagination: ['Remplacement de pages', { 'Pages demandées, dans l’ordre': '1 2 3 4 1 2 5 1 2 3 4 5' }],
  courbe: ['Courbe de fonction', { 'Fonctions de x': 'a*sin(b*x)\n1/x', 'Paramètres à faire varier (facultatif)': 'a -3 3 2\nb 0,5 4 1' }],
  grammaire: ['Grammaire', { Règles: 'E -> E+T | T\nT -> T*F | F\nF -> (E) | a' }],
  expression: ['Expression régulière', { 'Expression régulière': '(a|b)*ab' }],
  segments: ['Segmentation de la mémoire', { 'Table des segments': 'Code 1400 1000\nDonnées 6300 400\nPile 4300 400' }],
  figure: ['Figure de géométrie', { Points: 'A 0 0\nB 4 0\nC 0 3', Figures: 'polygone A B C\ndroite B C\ncercle A C\nvecteur A B' }],
  video: ['Lien vers une vidéo', { 'Adresse de la vidéo': 'https://exemple.fr/ordonnancement' }],
} as const

test('propose, crée et manipule des visuels', async ({ page }) => {
  test.setTimeout(110_000)
  const problems = watchProblems(page)
  await signIn(page)
  const parts = page.getByRole('navigation', { name: 'Parties du cours' })
  const dialog = page.getByRole('dialog')
  const main = page.getByRole('main')
  const next = page.getByRole('button', { name: 'Étape suivante' })
  const back = () => main.getByRole('link', { name: 'Visualiser, compréhension visuelle' }).click()
  const create = async (kind: string, title: string, fields: Record<string, string>) => {
    await page.getByRole('button', { name: 'Nouveau visuel' }).click()
    await dialog.getByLabel('Sorte de visuel').selectOption({ label: kind })
    await dialog.getByLabel('Titre').fill(title)
    for (const [label, value] of Object.entries(fields)) {
      const field = dialog.getByLabel(label, { exact: true })
      if (label === 'Sorte de graphe') await field.selectOption(value)
      else await field.fill(value)
    }
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
  }

  await test.step('importer un cours', async () => {
    await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Mes matières' }).click()
    await page.getByRole('button', { name: 'Nouvelle matière' }).click()
    await page.getByLabel('Nom', { exact: true }).fill('Voir pour comprendre')
    await page.getByRole('button', { name: 'Créer la matière' }).click()
    await page.getByRole('button', { name: 'Ajouter un cours', exact: true }).click()
    await dialog.getByLabel('Titre').fill('Visualiser')
    await dialog.getByRole('button', { name: 'Créer le cours' }).click()
    await page.getByRole('link', { name: 'Visualiser' }).click()
    await page.getByLabel('Fichiers à importer').setInputFiles('fichiers/ordonnancement.pdf')
    await dialog.getByRole('button', { name: 'Importer' }).click()
    await dialog.getByRole('button', { name: 'Terminer' }).click()
    await expect(page.getByText(/attend ta relecture/)).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Tout valider' }).click()
    await dialog.getByRole('button', { name: 'Valider' }).click()
    await expect(dialog).toBeHidden()
  })

  await test.step('laisser le modèle chercher ce qui se visualise', async () => {
    await parts.getByRole('link', { name: 'Compréhension visuelle' }).click()
    await expect(page.getByText(/Rien à visualiser pour l’instant/)).toBeVisible()
    await page.getByRole('button', { name: 'Chercher ce qui se visualise' }).click()
    await dialog.getByRole('button', { name: 'Commencer' }).click()
    // Trois idées proposées : la citation de la dernière n'est pas dans le cours.
    await expect(page.getByText('Lecture terminée : 2 visuels proposés.')).toBeVisible({ timeout: 30_000 })
    await shot(page, '110-liste')
    await page.getByRole('link', { name: /États d’un processus/ }).click()
    await expect(main.getByText('attend le disque').first()).toBeVisible()
    await expect(page.getByText('Fantôme')).toHaveCount(0)
    await shot(page, '111-schema')
    await back()
  })

  await test.step('changer un ordonnancement et voir l’effet', async () => {
    await page.getByRole('link', { name: /Effet du quantum/ }).click()
    await page.getByLabel('Ordonnancement', { exact: true }).selectOption('RR')
    await expect(page.getByRole('row', { name: /^Tourniquet/ })).toContainText('quantum 2')
    await page.getByLabel('Quantum').fill('1')
    await expect(page.getByRole('row', { name: /^Tourniquet/ })).toContainText('quantum 1')
    await page.getByLabel('Durée de P3').fill('4')
    await expect(page.getByRole('button', { name: 'Revenir aux valeurs enregistrées' })).toBeVisible()
    await shot(page, '112-ordonnancement')
    await back()
  })

  await test.step('lire un mot sur un automate, puis sur l’AFD équivalent', async () => {
    await create('Automate', 'Finit par ab', { 'État initial': 'q0', 'États finaux': 'q2', Transitions: 'q0 a,b q0\nq0 a q1\nq1 b q2' })
    await page.getByLabel('Mot à lire').fill('aab')
    for (let i = 0; i < 3; i++) await next.click()
    await expect(page.getByText('Le mot aab est accepté : q2 est final.')).toBeVisible()
    await shot(page, '113-automate')
    await page.getByLabel('Automate montré').selectOption('subsets')
    await page.getByRole('button', { name: 'Dérouler' }).click()
    await expect(page.getByText('Le mot aab est accepté : {q0, q2} est final.')).toBeVisible()
    await shot(page, '114-afd')
    await back()
  })

  await test.step('créer les autres sortes de visuels', async () => {
    await create(kinds.graphe[0], 'Plus court chemin', kinds.graphe[1])
    for (let i = 0; i < 5; i++) await next.click()
    await expect(page.getByText('Distances : A 0, B 3, C 1, D 8, E 11')).toBeVisible()
    await shot(page, '115-graphe')
    await back()
    await create(kinds.pagination[0], 'Anomalie de Belady', kinds.pagination[1])
    await expect(page.getByText('9 défauts jusqu’ici.')).toBeVisible()
    await page.getByLabel('Cadres en mémoire').fill('4')
    await expect(page.getByText('10 défauts jusqu’ici.')).toBeVisible()
    await shot(page, '116-pagination')
    await back()
    await create(kinds.courbe[0], 'Amplitude et fréquence', kinds.courbe[1])
    await page.getByLabel(/^a =/).fill('3')
    await expect(page.getByLabel(/^a = 3/)).toBeVisible()
    await shot(page, '117-courbe')
    await back()
    await create(kinds.grammaire[0], 'Expressions', kinds.grammaire[1])
    await page.getByLabel('Mot à engendrer').fill('a+a*a')
    await page.getByRole('button', { name: 'Trouver une dérivation' }).click()
    for (let i = 0; i < 8; i++) await next.click()
    await expect(page.getByText('le mot a+a*a est engendré')).toBeVisible()
    await shot(page, '118-grammaire')
    await back()
    await create(kinds.expression[0], 'De l’expression à l’automate', kinds.expression[1])
    await expect(page.getByText('(a₁ | b₂)*a₃b₄')).toBeVisible()
    await page.getByLabel('Mot à lire').fill('ab')
    for (let i = 0; i < 2; i++) await next.click()
    await expect(page.getByText('Le mot ab est accepté : 4 est final.')).toBeVisible()
    await shot(page, '122-expression')
    await back()
    await create(kinds.segments[0], 'Segments', kinds.segments[1])
    await page.getByLabel('Décalage').fill('53')
    await page.getByLabel('Segment', { exact: true }).selectOption('2, Pile')
    await expect(page.getByText('Adresse physique : 4300 + 53 = 4353')).toBeVisible()
    await shot(page, '123-segmentation')
    await back()
    await create(kinds.figure[0], 'Triangle', kinds.figure[1])
    await expect(page.getByText(/périmètre 12, aire 6/)).toBeVisible()
    const handle = page.getByRole('img', { name: /^Figure/ }).locator('g.cursor-grab').nth(1)
    const box = (await handle.boundingBox())!
    await page.mouse.move(box.x + 24, box.y + box.height - 24)
    await page.mouse.down()
    await page.mouse.move(box.x + 130, box.y + box.height - 60, { steps: 5 })
    await page.mouse.up()
    await expect(page.getByText(/périmètre 12, aire 6/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Revenir à la figure enregistrée' })).toBeVisible()
    await shot(page, '124-geometrie')
    await back()
    await create(kinds.video[0], 'Une vidéo', kinds.video[1])
    await expect(page.getByRole('link', { name: 'Ouvrir la vidéo sur exemple.fr' })).toHaveAttribute('rel', 'noopener noreferrer')
  })

  await test.step('modifier, puis écarter', async () => {
    await page.getByRole('button', { name: 'Actions pour le visuel' }).click()
    await page.getByRole('menuitem', { name: 'Modifier' }).click()
    await dialog.getByLabel('Adresse de la vidéo').fill('http://exemple.fr')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(dialog.getByRole('alert')).toContainText('https://')
    await dialog.getByRole('button', { name: 'Annuler' }).click()
    await page.getByRole('button', { name: 'Actions pour le visuel' }).click()
    await page.getByRole('menuitem', { name: 'Écarter' }).click()
    await expect(page.getByText(/Ce visuel est écarté/)).toBeVisible()
    await back()
    await expect(page.getByRole('button', { name: 'Voir les visuels écartés (1)' })).toBeVisible()
  })

  await test.step('petit écran et thème sombre', async () => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(400) // fin du fondu entre les deux thèmes
    for (const [name, image] of [['Finit par ab', '119-automate-mobile'], ['Anomalie de Belady', '120-pagination-mobile'], ['Effet du quantum', '121-ordonnancement-mobile'], ['De l’expression à l’automate', '125-expression-mobile'], ['Segments', '126-segmentation-mobile'], ['Triangle', '127-geometrie-mobile']]) {
      await page.getByRole('link', { name: new RegExp(name) }).click()
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
      await shot(page, image)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
      await back()
    }
  })

  // Le refus de l'adresse http:// est voulu.
  expect(problems.filter((p) => !/400/.test(p))).toEqual([])
})
