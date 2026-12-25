// Copie les fichiers dont pdf.js a besoin à l'exécution : polices de remplacement, encodages, décodeurs d'images.
// Ils sont servis par l'application : rien n'est demandé à un site extérieur.
import { cpSync, rmSync } from 'node:fs'

const target = new URL('../public/pdfjs/', import.meta.url)
rmSync(target, { recursive: true, force: true })
for (const folder of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  cpSync(new URL(`../node_modules/pdfjs-dist/${folder}/`, import.meta.url), new URL(`${folder}/`, target), { recursive: true })
}
