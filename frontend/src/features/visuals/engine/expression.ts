/** Une fonction de x et de ses paramètres. L'expression est lue signe par signe : rien n'est jamais exécuté comme du code. */
export type Evaluate = (values: Record<string, number>) => number

const functions: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs,
}
const constants: Record<string, number> = { pi: Math.PI, e: Math.E }

const TOKEN = /\s*(\d+(?:\.\d+)?|[a-zA-Z]+|[-+*/^()])/y

/** Lève une erreur à afficher si l'expression ne se lit pas. */
export function parse(source: string, parameters: string[] = []): Evaluate {
  const tokens: string[] = []
  const text = source.trim()
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex
    const token = TOKEN.exec(text)?.[1]
    if (token === undefined) throw new Error(`« ${text.slice(at, at + 1)} » n’est pas compris dans « ${source} ».`)
    tokens.push(token)
  }
  let position = 0
  const peek = () => tokens[position]
  const fail = () => new Error(peek() === undefined ? `« ${source} » n’est pas terminée.` : `« ${peek()} » n’est pas à sa place dans « ${source} ».`)
  const expect = (token: string) => {
    if (peek() !== token) throw fail()
    position++
  }

  const sum = (): Evaluate => {
    let left = product()
    for (let sign = peek(); sign === '+' || sign === '-'; sign = peek()) {
      position++
      const [a, b, minus] = [left, product(), sign === '-']
      left = (v) => (minus ? a(v) - b(v) : a(v) + b(v))
    }
    return left
  }
  const product = (): Evaluate => {
    let left = signed()
    for (;;) {
      const token = peek()
      // « 2x » et « 2(x + 1) » sont des produits.
      const implicit = token !== undefined && /^[a-zA-Z(\d]/.test(token)
      if (token !== '*' && token !== '/' && !implicit) return left
      if (!implicit) position++
      const [a, b, divide] = [left, signed(), token === '/']
      left = (v) => (divide ? a(v) / b(v) : a(v) * b(v))
    }
  }
  const signed = (): Evaluate => {
    if (peek() === '-') {
      position++
      const value = signed()
      return (v) => -value(v)
    }
    return power()
  }
  const power = (): Evaluate => {
    const base = atom()
    if (peek() !== '^') return base
    position++
    const exponent = signed()
    return (v) => base(v) ** exponent(v)
  }
  const atom = (): Evaluate => {
    const token = peek()
    if (token === undefined) throw fail()
    if (token === '(') {
      position++
      const inside = sum()
      expect(')')
      return inside
    }
    if (/^\d/.test(token)) {
      position++
      const value = Number(token)
      return () => value
    }
    const f = Object.hasOwn(functions, token) ? functions[token] : undefined
    if (f) {
      position++
      expect('(')
      const inside = sum()
      expect(')')
      return (v) => f(inside(v))
    }
    if (token === 'x' || parameters.includes(token)) {
      position++
      return (v) => v[token] ?? NaN
    }
    const constant = Object.hasOwn(constants, token) ? constants[token] : undefined
    if (constant === undefined) throw fail()
    position++
    return () => constant
  }

  const result = sum()
  if (position < tokens.length) throw fail()
  return result
}
