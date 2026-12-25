export interface Preset {
  name: string
  baseUrl: string
  /** Page où créer une clé. */
  keyUrl: string
  /** Siège de la société, pas forcément le lieu des serveurs. */
  country: string
  /** Ce que le fournisseur fait des textes reçus. */
  data: string
  /** Prix en dollars par million de jetons. */
  models: { name: string; inputPrice: number; outputPrice: number }[]
}

/** Relevés sur les sites des fournisseurs. À vérifier : les prix et les conditions changent souvent. */
export const CHECKED_ON = '24 décembre 2026'

/** Simples raccourcis de saisie : tout fournisseur compatible avec l'API d'OpenAI peut être ajouté. */
export const presets: Preset[] = [
  {
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/home?profile_dialog=api-keys',
    country: 'France',
    data: 'Peuvent servir à l’entraînement, sauf si tu le désactives dans Admin, Privacy.',
    models: [
      { name: 'mistral-large-latest', inputPrice: 0.7, outputPrice: 2.1 },
      { name: 'mistral-small-latest', inputPrice: 0.15, outputPrice: 0.6 },
    ],
  },
  {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    country: 'Chine',
    data: 'Les conditions n’excluent pas clairement l’entraînement.',
    models: [
      { name: 'deepseek-v4-pro', inputPrice: 1.32, outputPrice: 3.96 },
      { name: 'deepseek-flash', inputPrice: 0.3, outputPrice: 1.2 },
    ],
  },
  {
    name: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    country: 'États-Unis',
    data: 'Servent à améliorer ses produits avec l’offre gratuite, pas avec l’offre payante.',
    models: [
      // Prix à partir du 1er janvier 2027 ; moitié moins jusque-là.
      { name: 'gemini-3.8-flash', inputPrice: 1.5, outputPrice: 7.5 },
      { name: 'gemini-3.5-flash-lite', inputPrice: 0.3, outputPrice: 2.5 },
    ],
  },
  {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    country: 'États-Unis',
    data: 'Pas d’entraînement par défaut avec l’API.',
    models: [
      { name: 'gpt-6.2-sol', inputPrice: 2, outputPrice: 10 },
      { name: 'gpt-6-luna', inputPrice: 0.1, outputPrice: 0.5 },
    ],
  },
  {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://platform.claude.com/keys/api-keys',
    country: 'États-Unis',
    data: 'Pas d’entraînement par défaut avec l’API.',
    models: [
      { name: 'claude-sonnet-5-6', inputPrice: 2, outputPrice: 10 },
      { name: 'claude-haiku-5-5', inputPrice: 0.1, outputPrice: 0.5 },
    ],
  },
]

/** Coût de 100 questions difficiles : 4 000 jetons lus et 1 500 rédigés à chaque fois. */
export function costOf100(model: Preset['models'][number]): number {
  return (100 * (4000 * model.inputPrice + 1500 * model.outputPrice)) / 1e6
}
