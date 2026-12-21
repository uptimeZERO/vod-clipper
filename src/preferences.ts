export const catalog = {
  gemini: {
    'gemini-3.1-flash-lite': [0.25, 1.5, 1048576],
    'gemini-3.5-flash-lite': [0.3, 2.5, 1048576],
  },
  openai: { 'gpt-5.4-mini': [0.75, 4.5, 400000], 'gpt-5.4': [2.5, 15, 1050000] },
  fake: { offline: [0, 0, 1048576] },
} as const
export type Provider = keyof typeof catalog
export type Padding = { before: number; reaction: number; after: number }
export type Template = { id: string; name: string; text: string; padding?: Padding }
const funny =
  'Find funny moments in the livestream. Look for confident predictions immediately disproved, dry sarcasm, bizarre observations, self-inflicted disasters, escalating confusion, callbacks, unexpected laughter and sudden disbelief after a pause. Skip routine swearing or generic excitement.'
const stories =
  'Find interesting stories, anecdotes, unusual opinions and memorable conversations. Preserve the opening context, narrative turns and ending even when the story runs long.'
const games =
  'Find gaming highlights supported by the commentary, including hard-earned victories, narrow escapes, clever plays, failed plans and surprising discoveries. Flag anything that needs a visual check.'
export const builtins: Template[] = [
  { id: 'funny', name: 'Funny moments', text: funny },
  { id: 'stories', name: 'Interesting stories', text: stories },
  { id: 'gaming', name: 'Gaming highlights', text: games },
  { id: 'all', name: 'All of the above', text: [funny, stories, games].join('\n\n') },
  { id: 'blank', name: 'Custom', text: '' },
]
export type Preferences = {
  provider: Provider
  models: Record<Provider, string>
  limit: number | null
  split: boolean
  minutes: number
  overlap: number
  padding: Padding
  selected: string
  custom: Template[]
}
export function defaults(): Preferences {
  return {
    provider: 'gemini',
    models: { gemini: 'gemini-3.1-flash-lite', openai: 'gpt-5.4-mini', fake: 'offline' },
    limit: null,
    split: true,
    minutes: 15,
    overlap: 60,
    padding: { before: 5, reaction: 20, after: 5 },
    selected: 'funny',
    custom: [],
  }
}
export function selected(p: Preferences) {
  const item = [...builtins, ...p.custom].find((t) => t.id === p.selected)
  if (!item) throw Error('Choose an instruction.')
  return item
}
function number(n: number, min: number, max: number) {
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error('Enter whole numbers between ' + min + ' and ' + max + '.')
  return n
}
function padding(p: Padding) {
  return {
    before: number(p.before, 0, 86400),
    reaction: number(p.reaction, 0, 86400),
    after: number(p.after, 0, 86400),
  }
}
// Explicit allow-list. Credentials are never preferences.
export function preferences(p: Preferences): Preferences {
  if (!Object.hasOwn(catalog, p.provider) || typeof p.split !== 'boolean')
    throw Error('Invalid analysis settings.')
  const models = defaults().models
  for (const provider of Object.keys(models) as Provider[]) {
    if (!Object.hasOwn(catalog[provider], p.models[provider]))
      throw Error('Choose a supported model.')
    models[provider] = p.models[provider]
  }
  if (p.limit !== null && (!Number.isFinite(p.limit) || p.limit <= 0))
    throw Error('Use a positive USD limit or leave it empty.')
  const names = new Set(builtins.map((t) => t.name.toLowerCase()))
  const ids = new Set(builtins.map((t) => t.id))
  const custom = p.custom.map((t) => {
    if (
      typeof t.id !== 'string' ||
      !t.id ||
      ids.has(t.id) ||
      !t.name.trim() ||
      names.has(t.name.trim().toLowerCase())
    )
      throw Error('Use a new, unique instruction name.')
    if (!t.text.trim()) throw Error('Write an instruction first.')
    names.add(t.name.trim().toLowerCase())
    ids.add(t.id)
    return {
      id: t.id,
      name: t.name.trim(),
      text: t.text,
      padding: t.padding ? padding(t.padding) : undefined,
    }
  })
  selected(p)
  const minutes = number(p.minutes, 1, 1440)
  return {
    provider: p.provider,
    models,
    limit: p.limit,
    split: p.split,
    minutes,
    overlap: number(p.overlap, 0, minutes * 60 - 1),
    padding: padding(p.padding),
    selected: p.selected,
    custom,
  }
}
export function saveTemplate(p: Preferences, draft: Template, newId?: string) {
  const item = { ...draft, id: newId ?? draft.id }
  if (!newId && !p.custom.some((t) => t.id === item.id))
    throw Error('Built-in instructions cannot be replaced.')
  return preferences({
    ...p,
    selected: item.id,
    custom: newId ? [...p.custom, item] : p.custom.map((t) => (t.id === item.id ? item : t)),
  })
}
