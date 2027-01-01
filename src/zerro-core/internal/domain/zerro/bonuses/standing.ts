import type { ByMonth } from '../../foundation/types'
import { nextMonth, toISOMonth } from '../../foundation/date'
import type { TISOMonth } from '../../zenmoney/primitives'
import type {
  TBonusIntent,
  TBonusLimit,
  TBonusProgram,
  TBonusTerms,
} from './types'

type TRules = {
  programs: Record<string, TBonusProgram>
  terms: ByMonth<TBonusTerms>
}

/** Amounts of a whole program that rarely change: the overall limit in bonus
 * units and the spending threshold in rubles. */
export type TStandingKind = 'limit' | 'threshold'

export type TStandingState = {
  /** What holds in the month. Undefined means nothing does. */
  amount?: number
  /** Set for this month alone. It beats the standing amount. */
  own?: number
  /** Standing amount of the month. Zero means that it was switched off, and
   * undefined that it was never set. */
  standing?: number
  /** The next change that is already planned. Zero switches it off. */
  next?: { month: TISOMonth; amount: number }
}

const fields = {
  limit: 'standingLimit',
  threshold: 'standingThreshold',
} as const

/** A bonus limit without a category, a card or dates covers the whole program. */
export const isOverallLimit = (limit: TBonusLimit) =>
  !limit.spending &&
  !limit.category &&
  !limit.account &&
  !limit.from &&
  !limit.to

const getOverallLimits = (terms: TBonusTerms | undefined, programId: string) =>
  Object.entries(terms?.limits ?? {}).filter(
    ([, limit]) => limit.program === programId && isOverallLimit(limit)
  )

function getOwn(
  terms: TBonusTerms | undefined,
  programId: string,
  kind: TStandingKind
): number | undefined {
  if (kind === 'threshold') return terms?.thresholds?.[programId]
  const amounts = getOverallLimits(terms, programId).map(([, l]) => l.amount)
  return amounts.length ? Math.min(...amounts) : undefined
}

export function getStandingAmount(
  program: TBonusProgram | undefined,
  kind: TStandingKind,
  month: TISOMonth
): number | undefined {
  const changes: Record<string, number> = program?.[fields[kind]] ?? {}
  const last = Object.keys(changes)
    .filter(key => key <= month)
    .sort()
    .at(-1)
  return last === undefined ? undefined : changes[last]
}

export function getStandingState(
  { programs, terms }: TRules,
  programId: string,
  kind: TStandingKind,
  month: TISOMonth
): TStandingState {
  const program = programs[programId]
  const own = getOwn(terms[month], programId, kind)
  const standing = getStandingAmount(program, kind, month)
  const next = Object.entries(program?.[fields[kind]] ?? {})
    .filter(([key, amount]) => key > month && amount !== (standing ?? 0))
    .sort(([a], [b]) => a.localeCompare(b))[0]
  return {
    amount: own ?? (standing || undefined),
    own,
    standing,
    ...(next && { next: { month: next[0] as TISOMonth, amount: next[1] } }),
  }
}

/** What holds after a month that gets an amount of its own. A month that had
 * one before standing amounts existed passes the old amount on. */
export const getUsualAmount = (
  { own, standing }: TStandingState,
  amount: number
): number => standing ?? (own === amount ? 0 : (own ?? 0))

/** Stored terms of the month together with the standing amounts. */
export function getMonthTerms(
  { programs, terms }: TRules,
  month: TISOMonth
): TBonusTerms {
  const stored = terms[month]
  const limits = { ...stored?.limits }
  const thresholds = { ...stored?.thresholds }
  for (const [id, program] of Object.entries(programs)) {
    if (program.manual) continue
    const limit = getStandingAmount(program, 'limit', month)
    if (limit && getOwn(stored, id, 'limit') === undefined)
      limits[`${id}:limit`] = { program: id, amount: limit }
    const threshold = getStandingAmount(program, 'threshold', month)
    if (threshold) thresholds[id] ??= threshold
  }
  return { rates: stored?.rates ?? {}, limits, thresholds }
}

/** Terms of every month up to the next one, or further if some are stored. */
export function getEffectiveTerms(
  rules: TRules,
  currentMonth: TISOMonth
): ByMonth<TBonusTerms> {
  const starts = Object.values(rules.programs).flatMap(program =>
    Object.values(fields).flatMap(field => Object.keys(program[field] ?? {}))
  )
  if (!starts.length) return rules.terms
  const months = Object.keys(rules.terms)
  const last = [...months, toISOMonth(nextMonth(currentMonth))].sort().at(-1)!
  let month = starts.sort()[0] as TISOMonth
  const result = { ...rules.terms }
  while (month <= last) {
    result[month] = getMonthTerms(rules, month)
    month = toISOMonth(nextMonth(month))
  }
  return result
}

/** Sets the amount from the month on, or for this month alone. Null removes
 * what holds in the month. A past month changes alone, and a change made now
 * never reaches the months before it. */
export function compileSetStanding(
  rules: TRules,
  target: { programId: string; kind: TStandingKind; month: TISOMonth },
  amount: number | null,
  options: { onlyMonth: boolean; currentMonth: TISOMonth },
  newId: () => string
): TBonusIntent[] {
  const { programId, kind, month } = target
  const program = rules.programs[programId]
  if (!program) return []
  const state = getStandingState(rules, programId, kind, month)
  const changes = { ...program[fields[kind]] }
  const isPast = month < options.currentMonth
  const setChanges = (next: Record<string, number>): TBonusIntent[] =>
    JSON.stringify(next) === JSON.stringify(changes)
      ? []
      : [
          {
            type: 'bonuses.patchProgram',
            programId,
            ...(Object.keys(next).length
              ? { set: { [fields[kind]]: next } }
              : { unset: [fields[kind]] }),
          },
        ]
  const setOwn = (key: TISOMonth, value: number | null): TBonusIntent[] => {
    if (kind === 'threshold') {
      if (value === null && getOwn(rules.terms[key], programId, kind) == null)
        return []
      return [
        {
          type: 'bonuses.patchTerms',
          month: key,
          thresholds: { [programId]: value },
        },
      ]
    }
    const [first, ...others] = getOverallLimits(rules.terms[key], programId)
    if (!first && value === null) return []
    return [
      {
        type: 'bonuses.patchTerms',
        month: key,
        limits: {
          ...Object.fromEntries(others.map(([id]) => [id, null])),
          [first?.[0] ?? newId()]:
            value === null ? null : { program: programId, amount: value },
        },
      },
    ]
  }

  if (amount !== null && (options.onlyMonth || isPast)) {
    // The usual amount has to be known for the months that follow.
    const next =
      isPast || state.standing !== undefined
        ? changes
        : { ...changes, [month]: getUsualAmount(state, amount) }
    return [...setChanges(next), ...setOwn(month, amount)]
  }
  // Without the amount of its own the month goes back to the standing one.
  if (
    amount === null &&
    (isPast || (state.own !== undefined && state.standing))
  )
    return setOwn(month, null)

  // Later months may hold copies of the old amount. Others were set on purpose.
  const copies = Object.keys(rules.terms).filter(key => {
    const own = getOwn(rules.terms[key as TISOMonth], programId, kind)
    return (
      key === month ||
      (key > month &&
        own !== undefined &&
        (own === state.amount || own === amount))
    )
  }) as TISOMonth[]
  const earlier = Object.fromEntries(
    Object.entries(changes).filter(([key]) => key < month)
  )
  const next =
    amount !== null
      ? { ...changes, [month]: amount }
      : Object.keys(earlier).length
        ? { ...earlier, [month]: 0 }
        : {}
  return [...setChanges(next), ...copies.flatMap(key => setOwn(key, null))]
}
