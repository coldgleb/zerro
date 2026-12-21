import type { TISOMonth } from '../../zenmoney/primitives'

type TPeriod = { from?: string; to?: string }

/** Places are compared in this form, so names equal in it are one place. */
export const normalizeName = (name: string | null | undefined) =>
  (name ?? '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')

export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>()
  return names.filter(name => {
    const key = normalizeName(name)
    return !seen.has(key) && seen.add(key)
  })
}

export const covers = (rule: TPeriod, date: string) =>
  (!rule.from || date >= rule.from) && (!rule.to || date <= rule.to)

/** ISO days compare as text, so `-31` is a safe end of any month. */
export const isInMonth = (rule: TPeriod, month: TISOMonth) =>
  (!rule.from || rule.from <= `${month}-31`) &&
  (!rule.to || rule.to >= `${month}-01`)
