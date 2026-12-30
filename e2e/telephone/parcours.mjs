// Essaie l'interface du téléphone dans un navigateur à la taille d'un téléphone, servie par les classes Java de l'application.
// Voir docs/android.md. À lancer après `android/construire.sh` et `java … Serve` :
//   node parcours.mjs http://127.0.0.1:8111 dossier-des-captures
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { chromium } from '@playwright/test'

const [site, captures] = process.argv.slice(2)
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const problems = []

function check(name, right) {
  console.log(`${right ? '✓' : '✗'} ${name}`)
  if (!right) problems.push(name)
}

async function phone() {
  const context = await browser.newContext({
    viewport: { width: 393, height: 780 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  })
  // Ce que fait MainActivity.java, avec le stockage du navigateur à la place de SQLite.
  await context.addInitScript(() => {
    const read = () => JSON.parse(localStorage.getItem('essai') ?? '{}')
    const tell = (percent, error) => dispatchEvent(new CustomEvent('import', { detail: { percent, error } }))
    window.StudyHubAndroid = {
      changes: () => JSON.stringify({ format: 1, device: '11111111-1111-4111-8111-111111111111', last: Object.keys(read()).length, changes: Object.values(read()) }),
      save: (list) => {
        const all = read()
        for (const change of JSON.parse(list)) all[`${change.table} ${change.key}`] = { ...change, number: Object.keys(all).length + 1 }
        localStorage.setItem('essai', JSON.stringify(all))
        return true
      },
      forget: () => undefined,
      export: () => setTimeout(() => dispatchEvent(new CustomEvent('export', { detail: { error: null } })), 100),
      computer: () => JSON.stringify({ paired: false, syncedAt: 0, sharing: true, seen: null, pairing: false, percent: null, error: null, ...JSON.parse(localStorage.getItem('ordinateur') ?? '{}') }),
      pair: () => (localStorage.setItem('ordinateur', '{"pairing":true}'), true),
      cancelPairing: () => localStorage.removeItem('ordinateur'),
      sync: () => undefined,
      unpair: () => localStorage.removeItem('ordinateur'),
      choose: async () => {
        tell(40, null)
        await new Promise((done) => setTimeout(done, 300))
        await fetch('/essai/import')
        location.href = '/'
      },
    }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && problems.push(`console : ${m.text()}`))
  page.on('pageerror', (e) => problems.push(`erreur : ${e.message}`))
  page.on('request', (r) => {
    const { origin, protocol, pathname } = new URL(r.url())
    if (['data:', 'blob:'].includes(protocol)) return
    if (origin !== site) problems.push(`demande vers Internet : ${r.url()}`)
    if (pathname.startsWith('/api')) problems.push(`demande au serveur : ${pathname}`)
  })
  return page
}

const page = await phone()
let shots = 0
/** Aucune page ne doit déborder en largeur, ni afficher d'erreur. */
async function look(name) {
  await page.waitForTimeout(400)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${name} : tient dans l'écran`, overflow <= 0)
  const alerts = await page.getByRole('alert').allInnerTexts()
  if (alerts.length) problems.push(`${name} : ${alerts.join(' / ')}`)
  const { violations } = await new AxeBuilder({ page }).analyze()
  for (const { id, nodes } of violations) problems.push(`${name} : accessibilité ${id} (${nodes[0].html.slice(0, 120)})`)
  await page.screenshot({ path: join(captures, `${String(++shots).padStart(2, '0')}-${name}.png`) })
}
const go = async (path) => {
  await page.goto(site + path)
  await page.getByRole('heading', { level: 1 }).waitFor()
}
const button = (name) => page.getByRole('button', { name })
const shows = (text) => page.getByText(text).first().waitFor().then(() => true, () => false)

try {
  await go('/')
  check('premier lancement expliqué', await shows('Tes cours sur ton téléphone'))
  await look('bienvenue')
  await button('Choisir la sauvegarde').click()
  check('avancement affiché', await shows('Copie en cours, 40 %'))
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.waitForURL(`${site}/`)
  await page.getByRole('heading', { name: 'Tes cours sur ton téléphone' }).waitFor({ state: 'detached' })
  await look('accueil')

  const data = async (table) => (await (await page.request.get(`${site}/donnees/${table}.jsonl`)).text()).split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const course = (await data('course')).find((c) => c.title === 'Ordonnancement')
  const documents = await data('document')

  await go('/matieres')
  await look('matieres')
  await go(`/matieres/${course.subject_id}`)
  check('rien à préparer sur le téléphone', (await button(/Préparer|Ajouter/).count()) === 0)
  await look('matiere')
  await go(`/cours/${course.id}`)
  await look('cours')
  for (const view of ['synthese', 'visuels', 'qcm', 'exercices', 'flashcards', 'progression']) {
    await go(`/cours/${course.id}/${view}`)
    await look(view)
  }

  for (const document of documents) {
    await go(`/documents/${document.id}`)
    const isPdf = (await data('document_version')).find((v) => v.document_id === document.id).format === 'PDF'
    if (isPdf) check('PDF affiché', await page.locator('canvas').first().waitFor().then(() => true, () => false))
    await page.waitForTimeout(800)
    await look(`document-${document.title}`)
  }

  for (const visual of await data('visual')) {
    await go(`/visuels/${visual.id}`)
    await look(`visuel-${visual.config.kind}`)
  }

  await go(`/cours/${course.id}/qcm`)
  await button(/Commencer|Lancer/).click()
  await page.waitForURL(/\/qcm\//)
  await look('serie')
  await page.locator('label:has(input[type=radio]), label:has(input[type=checkbox])').first().click()
  await button(/Valider|Vérifier/).click()
  check('correction immédiate', await shows(/Parce que/))
  await look('correction')
  // Android a pu fermer l'application entre-temps.
  await page.reload()
  await button('Précédente').click()
  check('réponse gardée après un redémarrage', await shows(/Parce que/))

  const exercise = (await data('exercise')).find((e) => e.title === 'Exercice 1')
  await go(`/exercices/${exercise.id}`)
  await page.getByLabel('Ta réponse').fill('Écrit sur le téléphone')
  await page.waitForTimeout(1500)
  await page.reload()
  await page.getByLabel('Ta réponse').waitFor()
  check('réponse d’exercice gardée', (await page.getByLabel('Ta réponse').inputValue()) === 'Écrit sur le téléphone')
  await look('exercice')

  await go('/statistiques')
  await look('statistiques')
  await go('/examens')
  await look('examens')
  // Une carte demain, pour qu'il y en ait toujours à revoir.
  await page.clock.setFixedTime(Date.now() + 40 * 86_400_000)
  await go('/revisions')
  await look('revisions')
  await button(/réponse/i).click()
  await look('carte')
  await button(/^Correct|^Bien|^Bon/).click()
  await look('carte-suivante')
  await go('/parametres')
  check('mise à jour des cours proposée', await shows('Mettre à jour mes cours'))
  await button('Enregistrer ma progression').click()
  check('progression enregistrée', await shows('Il reste à copier ce fichier sur l’ordinateur.'))
  await look('parametres')
  await page.getByLabel('Code affiché par l’ordinateur').fill('ABCD EFGH 1234 5678')
  await button('Associer l’ordinateur').click()
  check('attend l’ordinateur', await shows('J’attends l’ordinateur.'))
  await page.evaluate(() => {
    localStorage.setItem('ordinateur', JSON.stringify({ paired: true, syncedAt: Date.now() }))
    dispatchEvent(new Event('ordinateur'))
  })
  check('ordinateur associé', await shows('Dernière synchronisation'))
  await look('ordinateur-associe')
  await go(`/cours/${course.id}/qcm`)
  await page.evaluate(() => dispatchEvent(new Event('cours')))
  check('nouveaux cours annoncés sans interrompre', await shows('Tes cours viennent d’être mis à jour.'))
  await look('nouveaux-cours')
  await Promise.all([page.waitForEvent('load'), button('Afficher').click()])
  check('page relue', !(await page.getByText('Tes cours viennent d’être mis à jour.').isVisible()))
  await page.emulateMedia({ colorScheme: 'dark' })
  await go(`/cours/${course.id}/qcm`)
  await look('sombre')
} catch (error) {
  problems.push(error.message)
  await page.screenshot({ path: join(captures, 'echec.png') })
}
await browser.close()
if (problems.length) console.log(`\n${[...new Set(problems)].join('\n')}`)
process.exit(problems.length ? 1 : 0)
