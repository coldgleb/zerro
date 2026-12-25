import type { TISOMonth } from '@/6-shared/types'
import { toISODate } from '@/6-shared/helpers/date'
import { core } from '@/zerro-core/redux'
import type { TCardPage } from './cardPage'

type TMccRange = core.bonuses.TMccRange
type TProgram = core.bonuses.TBonusProgram
type TException = core.bonuses.TBonusException
type TTermsByMonth = Partial<Record<TISOMonth, core.bonuses.TBonusTerms>>

export type TCardChange = {
  key: string
  kind: 'changed' | 'new' | 'exceptions'
  /** Empty for exceptions. */
  name: string
  added: TMccRange[]
  removed: TMccRange[]
  /** The stored category that changes. */
  categoryId?: string
}

export type TCardComparison = {
  changes: TCardChange[]
  /** Number of categories with the same codes on both sides. */
  same: number
  /** The same codes under another name: a copy would only be a duplicate. */
  renamed: { name: string; own: string }[]
  /** Page data that the stored rules already have from a later month. An empty
   * name stands for exceptions. */
  planned: string[]
  /** Stored categories that the page does not have. They always stay. */
  onlyOwn: string[]
}

/** Compares MCC codes only. Places, cards, rates and limits are not on the page
 * in a usable form, so they never differ. */
export function compareWithCard(
  program: TProgram,
  page: TCardPage,
  month: TISOMonth
): TCardComparison {
  const own = Object.entries(program.categories).filter(
    ([, category]) => !category.base && core.bonuses.isInMonth(category, month)
  )
  const later = Object.values(program.categories).filter(category =>
    startsAfter(category, month)
  )
  const planned: string[] = []
  const changes: TCardChange[] = []
  const renamed: TCardComparison['renamed'] = []
  const matched = new Set<string>()
  let same = 0

  for (const { name, mcc } of page.categories) {
    const key = core.bonuses.normalizeName(name)
    const namesakes = own.filter(
      ([, category]) => core.bonuses.normalizeName(category.name) === key
    )
    namesakes.forEach(([categoryId]) => matched.add(categoryId))
    const isPlanned = later.some(
      category =>
        core.bonuses.normalizeName(category.name) === key &&
        isSame(category.mcc, mcc)
    )
    if (isPlanned && !namesakes.some(([, own]) => isSame(own.mcc, mcc))) {
      planned.push(name)
      continue
    }
    for (const [categoryId, category] of namesakes) {
      const added = subtract(mcc, category.mcc)
      const removed = subtract(category.mcc, mcc)
      if (added.length || removed.length)
        changes.push({
          key: categoryId,
          kind: 'changed',
          name: category.name,
          added,
          removed,
          categoryId,
        })
      else same++
    }
    if (namesakes.length) continue
    const twin = own.find(([, category]) => isSame(category.mcc, mcc))
    if (twin) {
      matched.add(twin[0])
      renamed.push({ name, own: twin[1].name })
    } else
      changes.push({
        key: `new:${key}`,
        kind: 'new',
        name,
        added: mcc,
        removed: [],
      })
  }

  if (page.exceptions) {
    const rules = getExceptions(program, month)
    const missing = subtract(
      page.exceptions,
      rules.flatMap(([, rule]) => rule.mcc)
    )
    const added = subtract(
      missing,
      Object.values(program.exceptions)
        .filter(rule => startsAfter(rule, month))
        .flatMap(rule => rule.mcc)
    )
    if (subtract(missing, added).length) planned.push('')
    // Lists of single cards are the owner's own and only grow by hand.
    const removed = subtract(
      rules.filter(([, rule]) => !rule.accounts).flatMap(([, r]) => r.mcc),
      page.exceptions
    )
    if (added.length || removed.length)
      changes.push({
        key: 'exceptions',
        kind: 'exceptions',
        name: '',
        added,
        removed,
      })
  }

  return {
    changes,
    same,
    renamed,
    planned,
    onlyOwn: own
      .filter(([id]) => !matched.has(id))
      .map(([, category]) => category.name),
  }
}

/** Selected changes start with the given month. A rule that earlier months rely
 * on is closed and goes on as a new one, so their bonuses stay as they were. */
export function getCardIntents(
  programId: string,
  program: TProgram,
  terms: TTermsByMonth,
  month: TISOMonth,
  changes: TCardChange[],
  newId: () => string
): core.bonuses.TBonusIntent[] {
  const isUsedBefore = (categoryId?: string) =>
    Object.entries(terms).some(
      ([key, value]) =>
        key < month &&
        [
          ...Object.values(value?.rates ?? {}),
          ...Object.values(value?.limits ?? {}),
        ].some(
          item =>
            item.program === programId &&
            (!categoryId || item.category === categoryId)
        )
    )
  const categories: Record<string, core.bonuses.TBonusCategory | null> = {}
  const exceptions: Record<string, TException | null> = {}
  /** Category ids that go on under a new id. */
  const successors = new Map<string, string>()

  for (const change of changes) {
    if (change.kind === 'new')
      categories[newId()] = {
        name: change.name,
        mcc: change.added,
        merchants: [],
      }
    else if (change.kind === 'exceptions')
      Object.assign(
        exceptions,
        changeExceptions(program, month, change, isUsedBefore(), newId)
      )
    else {
      const id = change.categoryId!
      const category = program.categories[id]
      const next = { ...category, mcc: applyChange(category.mcc, change) }
      if (isUsedBefore(id) && startsBefore(category, month)) {
        const nextId = newId()
        successors.set(id, nextId)
        categories[id] = { ...category, to: dayBefore(month) }
        categories[nextId] = { ...next, from: `${month}-01` }
      } else categories[id] = next
    }
  }

  return [
    { type: 'bonuses.patchProgram', programId, categories, exceptions },
    ...Object.entries(terms).flatMap(([key, value]) => {
      if (key < month || !value) return []
      const rates = moveToSuccessors(value.rates, programId, successors)
      const limits = moveToSuccessors(value.limits, programId, successors)
      if (!Object.keys({ ...rates, ...limits }).length) return []
      const intent: core.bonuses.TBonusIntent = {
        type: 'bonuses.patchTerms',
        month: key as TISOMonth,
        rates,
        limits,
      }
      return [intent]
    }),
  ]
}

const getExceptions = (program: TProgram, month: TISOMonth) =>
  Object.entries(program.exceptions).filter(([, rule]) =>
    core.bonuses.isInMonth(rule, month)
  )

/** New codes join the first list that serves every card. */
function changeExceptions(
  program: TProgram,
  month: TISOMonth,
  change: TCardChange,
  usedBefore: boolean,
  newId: () => string
) {
  const result: Record<string, TException | null> = {}
  const start = `${month}-01`
  let { added } = change
  for (const [id, rule] of getExceptions(program, month)) {
    if (rule.accounts) continue
    // A list for a part of the month cannot take codes of the whole month.
    const whole = (!rule.from || rule.from <= start) && !rule.to
    const mcc = applyChange(rule.mcc, {
      added: whole ? added : [],
      removed: change.removed,
    })
    if (whole) added = []
    if (isSame(mcc, rule.mcc)) continue
    const next =
      mcc.length || rule.merchants.length ? { ...rule, mcc } : undefined
    if (usedBefore && startsBefore(rule, month)) {
      result[id] = { ...rule, to: dayBefore(month) }
      if (next) result[newId()] = { ...next, from: start }
    } else result[id] = next ?? null
  }
  if (added.length)
    result[newId()] = {
      name: '',
      mcc: added,
      merchants: [],
      ...(usedBefore && { from: start }),
    }
  return result
}

function moveToSuccessors<T extends { program: string; category?: string }>(
  items: Record<string, T>,
  programId: string,
  successors: Map<string, string>
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(items).flatMap(([id, item]) => {
      const category =
        item.program === programId && successors.get(item.category ?? '')
      return category ? [[id, { ...item, category }]] : []
    })
  )
}

const startsBefore = (rule: { from?: string }, month: TISOMonth) =>
  !rule.from || rule.from < `${month}-01`

const startsAfter = (rule: { from?: string }, month: TISOMonth) =>
  !!rule.from && rule.from > `${month}-31`

function dayBefore(month: TISOMonth) {
  const [year, number] = month.split('-').map(Number)
  return toISODate(new Date(year, number - 1, 0))
}

const applyChange = (
  mcc: TMccRange[],
  { added, removed }: Pick<TCardChange, 'added' | 'removed'>
) => subtract([...mcc, ...added], removed)

function toCodes(ranges: readonly TMccRange[]) {
  const codes = new Set<number>()
  for (const [from, to] of ranges)
    for (let code = from; code <= to; code++) codes.add(code)
  return codes
}

function subtract(from: TMccRange[], what: TMccRange[]): TMccRange[] {
  const excluded = toCodes(what)
  return core.bonuses.cleanMccRanges(
    [...toCodes(from)]
      .filter(code => !excluded.has(code))
      .map(code => [code, code])
  )
}

const isSame = (a: TMccRange[], b: TMccRange[]) =>
  a.length > 0 && !subtract(a, b).length && !subtract(b, a).length
