/** Instance vide remplie avec des cours, pour mesurer les vrais modèles. */
import { readFile } from 'node:fs/promises'

const base = process.argv[2] ?? 'http://localhost:8091'
const cookies = new Map()
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function call(method, path, body) {
  const headers = { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') }
  if (cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = decodeURIComponent(cookies.get('XSRF-TOKEN'))
  const isForm = body instanceof FormData
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined || isForm ? body : JSON.stringify(body) })
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)
    cookies.set(name, value)
  }
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path} : ${response.status} ${text}`)
  return response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : text
}

export async function until(what, test, limitMs) {
  const end = Date.now() + limitMs
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`Trop long : ${what}`)
    await pause(500)
  }
}

/** Cours inventés, fournis avec le projet. */
export const invented = new URL('documents/', import.meta.url)

/** Importe et valide un cours par PDF de `folder`. Refuse une instance déjà utilisée. */
export async function prepare(names, folder = invented) {
  if ((await call('GET', '/auth/status')).initialized) throw new Error('Cette instance contient déjà un compte. Utilise une instance vide.')
  await call('POST', '/auth/setup', { username: 'mesure', password: crypto.randomUUID() })
  await call('GET', '/auth/status')
  const subject = await call('POST', '/subjects', { name: 'Mesure', description: '', color: 'bleu', icon: 'livre' })
  for (const name of names) {
    const course = await call('POST', `/subjects/${subject.id}/courses`, { title: name, description: '' })
    const form = new FormData()
    form.append('file', new Blob([await readFile(new URL(`${encodeURIComponent(name)}.pdf`, folder))]), `${name}.pdf`)
    form.append('role', 'COURS')
    await call('POST', `/courses/${course.id}/documents`, form)
  }
  await until('analyse', async () => (await call('GET', '/analyses')).every((a) => a.state === 'TO_REVIEW' || a.state === 'FAILED'), 600_000)
  const analyses = (await call('GET', '/analyses')).filter((a) => a.state === 'TO_REVIEW')
  for (const { documentId } of analyses) await call('POST', `/documents/${documentId}/analysis/validate`)
  return analyses
}
