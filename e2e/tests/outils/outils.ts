import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/** Contrôle l'accessibilité de l'écran et, si CAPTURES est défini, en garde une image. */
export async function shot(page: Page, name: string) {
  // En plein fondu, une couleur n'est pas encore la bonne.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)))
  if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/${name}.png` })
  // L'arbre de structure vient du PDF affiché, pas de StudyHub.
  const { violations } = await new AxeBuilder({ page }).exclude('.structTree').analyze()
  expect(violations.map((v) => `${v.id} : ${v.nodes[0]?.html}`), `accessibilité de ${name}`).toEqual([])
}

/** PDF minimal, avec un texte par page. `tag` rend chaque fichier différent. */
export function pdf(pages: number, tag: string): Buffer {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  const kids: string[] = []
  for (let i = 1; i <= pages; i++) {
    const text = `BT /F1 40 Tf 60 400 Td (${tag} page ${i}) Tj ET`
    objects.push(`<</Length ${text.length}>>stream\n${text}\nendstream`)
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 720 540]/Contents ${objects.length} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`)
    kids.push(`${objects.length} 0 R`)
  }
  objects[1] = `<</Type/Pages/Count ${pages}/Kids[${kids.join(' ')}]>>`
  let body = '%PDF-1.7\n'
  const offsets = objects.map((object, i) => {
    const offset = body.length
    body += `${i + 1} 0 obj${object}endobj\n`
    return offset
  })
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  return Buffer.from(
    `${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF`,
  )
}

export const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/octet-stream', buffer })

/** Se connecte, en créant le compte si l'instance est neuve. */
export async function signIn(page: Page) {
  const status = (await (await page.request.get('/api/auth/status')).json()) as { initialized: boolean }
  await page.goto('/')
  await page.getByLabel('Nom d’utilisateur').fill('etudiant')
  await page.getByLabel('Mot de passe').fill('un-secret-solide')
  await page.getByRole('button', { name: status.initialized ? 'Se connecter' : 'Créer mon compte' }).click()
  await expect(page.getByRole('navigation')).toBeVisible()
}

/** Erreurs de la console et de la page, à vérifier en fin de parcours. */
export function watchProblems(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  return problems
}
