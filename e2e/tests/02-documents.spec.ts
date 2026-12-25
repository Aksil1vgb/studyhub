import { expect, test } from '@playwright/test'
import { file, pdf, shot, signIn, watchProblems } from './outils/outils'

test('importe, lit et annote des documents', async ({ page }) => {
  const problems = watchProblems(page)
  await signIn(page)
  await page.goto('/matieres')
  await page.getByRole('button', { name: 'Nouvelle matière' }).click()
  await page.getByLabel('Nom', { exact: true }).fill('Algorithmique des graphes')
  await page.getByRole('button', { name: 'Créer la matière' }).click()
  for (const title of ['Parcours', 'Plus courts chemins']) {
    await page.getByRole('button', { name: 'Ajouter un cours', exact: true }).click()
    await page.getByLabel('Titre').fill(title)
    await page.getByRole('button', { name: 'Créer le cours' }).click()
    await expect(page.getByRole('link', { name: title })).toBeVisible()
  }
  await page.getByRole('link', { name: 'Parcours' }).click()
  const dialog = page.getByRole('dialog')
  const documents = page.getByRole('region', { name: 'Documents' })
  const input = page.getByLabel('Fichiers à importer')

  await test.step('importer plusieurs fichiers, dont un refusé', async () => {
    await input.setInputFiles([
      file('Chapitre_1.pdf', pdf(60, 'Cours')),
      file('TD1.pdf', pdf(2, 'TD')),
      file('résumé.md', Buffer.from('# Parcours en largeur\n\n- file\n- **sommets**\n\n| a | b |\n|---|---|\n| 1 | 2 |')),
      file('programme.pdf', Buffer.from('MZ ceci est un programme')),
    ])
    await expect(dialog.getByLabel('Type de TD1.pdf')).toHaveValue('TD')
    await dialog.getByLabel('Type de résumé.md').selectOption('ANNEXE')
    await shot(page, '01-import')
    problems.length = 0
    await dialog.getByRole('button', { name: 'Importer' }).click()
    await expect(dialog.getByRole('status')).toHaveText('1 fichier refusé. Les autres sont importés.')
    await expect(dialog).toContainText('PDF, 60 pages')
    await expect(dialog).toContainText('Format non pris en charge')
    // Le navigateur signale lui-même la réponse 422 attendue.
    expect(problems.splice(0)).toHaveLength(1)
    await dialog.evaluate((e) => (e.querySelector('ul') as HTMLElement).scrollTo(0, 1e4))
    await shot(page, '02-import-termine')
    await dialog.getByRole('button', { name: 'Fermer' }).click()
    await expect(documents.getByRole('listitem')).toHaveCount(3)
  })

  await test.step('refuser un doublon', async () => {
    await input.setInputFiles([file('copie.pdf', pdf(2, 'TD'))])
    await dialog.getByRole('button', { name: 'Importer' }).click()
    await expect(dialog).toContainText('Ce fichier est déjà dans le cours, sous le nom « TD1 ».')
    problems.length = 0
    await dialog.getByRole('button', { name: 'Fermer' }).click()
  })

  await test.step('prendre une note', async () => {
    await page.getByRole('button', { name: 'Nouvelle note' }).click()
    await page.getByLabel('Titre de la note').fill('À retenir')
    await page.getByLabel('Texte').fill('Le parcours en **largeur** utilise une file.\n\n<script>alert(1)</script>')
    await expect(page.getByText('Enregistré', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Aperçu' }).click()
    await expect(page.locator('.markdown strong')).toHaveText('largeur')
    await expect(page.locator('.markdown script')).toHaveCount(0)
    await page.getByRole('button', { name: 'Toutes les notes' }).click()
    await shot(page, '03-cours')
  })

  const reader = page.getByRole('region', { name: 'Pages du document' })
  const pageInput = page.getByRole('textbox', { name: 'Page', exact: true })
  await test.step('lire un PDF', async () => {
    await documents.getByRole('link', { name: /Chapitre 1/ }).click()
    await expect(reader.getByText('Cours page 1', { exact: true })).toBeVisible()
    await shot(page, '04-lecteur')
    await pageInput.fill('42')
    await pageInput.press('Enter')
    await expect(reader.getByText('Cours page 42', { exact: true })).toBeInViewport()
    await expect(pageInput).toHaveValue('42')
    // Seules les pages proches sont dessinées.
    expect(await reader.locator('canvas').count()).toBeLessThan(8)
    await page.getByRole('button', { name: 'Agrandir' }).click()
    await expect(pageInput).toHaveValue('42')
    await page.getByRole('button', { name: 'Page suivante' }).click()
    await expect(pageInput).toHaveValue('43')
    // La page atteinte part au serveur un instant après le défilement.
    await page.waitForResponse((r) => r.url().endsWith('/reading'))
    await page.reload()
    await expect(reader.getByText('Cours page 43', { exact: true })).toBeInViewport()
  })

  await test.step('passer en diaporama', async () => {
    const slides = page.getByRole('dialog', { name: 'Diaporama' })
    const status = slides.getByRole('status')
    const full = () => page.evaluate(() => document.fullscreenElement !== null)
    // Compte les images où le lecteur disparaît, même un instant, à chaque changement de page.
    await page.evaluate(() => {
      const watch = window as unknown as { hidden: number }
      watch.hidden = 0
      const look = () => {
        const element = document.querySelector('dialog') ?? document.querySelector('[aria-label="Pages du document"]')
        if (!element?.getBoundingClientRect().width) watch.hidden++
        requestAnimationFrame(look)
      }
      look()
    })
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Page suivante' }).click()
    await expect(pageInput).toHaveValue('47')
    await pageInput.fill('43')
    await pageInput.press('Enter')
    await expect(pageInput).toHaveValue('43')
    await page.getByRole('button', { name: 'Diaporama en plein écran' }).click()
    await expect(status).toHaveText('Page 43 sur 60')
    expect(await full()).toBe(true)
    await expect(slides.getByText('Cours page 43', { exact: true })).toBeVisible()
    await expect(slides.locator('canvas:visible')).toHaveCount(1)
    await shot(page, '04-diaporama')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press(' ')
    await expect(slides.getByText('Cours page 45', { exact: true })).toBeVisible()
    await slides.getByText('Cours page 45', { exact: true }).click()
    await expect(status).toHaveText('Page 46 sur 60')
    // Un double clic sur du texte ne le sélectionne pas : il compte pour deux pages. Aucune page blanche entre-temps.
    const text = (await slides.getByText('Cours page 46', { exact: true }).boundingBox())!
    // 60 ms entre les deux clics, comme une main rapide.
    await page.mouse.move(text.x + 20, text.y + 10)
    for (const clickCount of [1, 2]) {
      await page.mouse.down({ clickCount })
      await page.waitForTimeout(30)
      await page.mouse.up({ clickCount })
      await page.waitForTimeout(30)
    }
    await expect(status).toHaveText('Page 48 sur 60')
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('ArrowLeft')
      expect(await slides.locator('canvas:visible').count()).toBe(1)
    }
    await expect(slides.getByText('Cours page 42', { exact: true })).toBeVisible()
    await page.mouse.wheel(0, 100)
    await expect(status).toHaveText('Page 43 sur 60')
    await page.keyboard.press('End')
    await expect(slides.getByRole('button', { name: 'Page suivante' })).toBeDisabled()
    await page.keyboard.press('Home')
    await page.mouse.move(300, 300)
    await slides.getByRole('button', { name: 'Page suivante' }).click()
    await slides.getByRole('button', { name: 'Page précédente' }).click()
    // Le bouton vient de se désactiver : le clavier marche toujours.
    await page.keyboard.press('PageDown')
    await expect(status).toHaveText('Page 2 sur 60')
    await slides.getByRole('button', { name: 'Quitter le diaporama' }).click()
    await expect(slides).toHaveCount(0)
    await expect.poll(full).toBe(false)
    await expect(pageInput).toHaveValue('2')

    // Quitter le plein écran, comme avec Échap, ferme aussi le diaporama.
    await pageInput.fill('43')
    await pageInput.press('Enter')
    await expect(pageInput).toHaveValue('43')
    await page.getByRole('button', { name: 'Diaporama en plein écran' }).click()
    await expect(status).toHaveText('Page 43 sur 60')
    await page.evaluate(() => document.exitFullscreen())
    await expect(slides).toHaveCount(0)
    await expect(pageInput).toHaveValue('43')
    expect(await page.evaluate(() => (window as unknown as { hidden: number }).hidden)).toBe(0)
  })

  await test.step('lire avec ses notes à côté', async () => {
    await page.getByRole('button', { name: 'Notes', exact: true }).click()
    await expect(reader.getByText('Cours page 43', { exact: true })).toBeInViewport()
    await page.getByRole('button', { name: /À retenir/ }).click()
    await page.getByLabel('Texte').fill('Voir la page 43.')
    // Quitter tout de suite ne perd pas la dernière frappe.
    await page.getByRole('link', { name: 'Parcours' }).click()
    await expect(documents).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.reload()
    await page.getByRole('button', { name: /À retenir/ }).click()
    await expect(page.getByLabel('Texte')).toHaveValue('Voir la page 43.')
    await page.goBack()
    await page.getByRole('button', { name: 'Notes', exact: true }).click()
    await page.getByRole('button', { name: /À retenir/ }).click()
    await expect(reader.locator('canvas').first()).toBeVisible()
    await shot(page, '05-lecteur-notes')
    await page.getByRole('link', { name: 'Parcours' }).click()
    await page.getByRole('button', { name: 'Nouvelle note' }).click()
    await page.getByRole('button', { name: 'Actions pour la note' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await dialog.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(page.getByRole('button', { name: /À retenir/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Note sans titre/ })).toHaveCount(0)
  })

  await test.step('lire un fichier Markdown et télécharger l’original', async () => {
    await documents.getByRole('link', { name: /résumé/ }).click()
    await expect(page.getByRole('heading', { name: 'Parcours en largeur' })).toBeVisible()
    await shot(page, '06-markdown')
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Actions pour résumé' }).click()
    await page.getByRole('menuitem', { name: 'Télécharger l’original' }).click()
    expect((await downloading).suggestedFilename()).toBe('résumé.md')
    await page.getByRole('link', { name: 'Parcours' }).click()
  })

  await test.step('déplacer puis supprimer un document', async () => {
    await page.getByRole('button', { name: 'Actions pour TD1' }).click()
    await page.getByRole('menuitem', { name: 'Modifier' }).click()
    await dialog.getByLabel('Titre').fill('Feuille de TD')
    await dialog.getByLabel('Cours').selectOption({ label: 'Plus courts chemins' })
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(documents.getByRole('listitem')).toHaveCount(2)
    await page.getByRole('link', { name: 'Algorithmique des graphes' }).click()
    await expect(page.getByRole('link', { name: 'Plus courts chemins 1 document' })).toBeVisible()
    await page.getByRole('link', { name: 'Plus courts chemins 1 document' }).click()
    await page.getByRole('button', { name: 'Actions pour Feuille de TD' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await dialog.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(documents.getByRole('listitem')).toHaveCount(0)
  })

  await test.step('thème sombre et petit écran', async () => {
    await page.goBack()
    await page.getByRole('link', { name: /^Parcours/ }).click()
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 360, height: 740 })
    await shot(page, '07-cours-mobile')
    await documents.getByRole('link', { name: /Chapitre 1/ }).click()
    await expect(reader.locator('canvas').first()).toBeVisible()
    await shot(page, '08-lecteur-mobile')
    await page.getByRole('button', { name: 'Diaporama en plein écran' }).click()
    await expect(page.getByRole('dialog', { name: 'Diaporama' }).locator('canvas:visible')).toHaveCount(1)
    await shot(page, '09-diaporama-mobile')
    await page.getByRole('button', { name: 'Quitter le diaporama' }).click()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight)
    expect(overflow, 'la page elle-même ne défile pas').toBe(false)
  })

  expect(problems).toEqual([])
})
