import { z } from 'zod'
import type { TCompiled, TCoreContext } from '../../../../types'
import type { TDataStore } from '../../zenmoney/model/store'
import { entityOperations } from '../../zenmoney/operations'
import { prepareZerro } from '../operations/prepare'
import { isISOMonth } from '../../foundation/date'
import type { ByMonth } from '../../foundation/types'
import type { TISOMonth } from '../../zenmoney/primitives'
import { isInMonth, normalizeName } from './matching'
import type { TStoredBonusEntry } from './read'
import { getStandingAmount, isOverallLimit } from './standing'
import {
  bonusEntrySchema,
  bonusProgramSchema,
  bonusTermsSchema,
  type TBonusEntry,
  type TBonusIntent,
  type TBonusProgram,
  type TBonusTerms,
} from './types'

const id = z.string().min(1)
const month = z.string().refine(isISOMonth, 'Invalid month')

/** Portable copy of the rules. Files prepared from the spreadsheet use it too. */
export const bonusBundleSchema = z
  .object({
    format: z.literal('zerro-bonuses'),
    version: z.literal(1),
    programs: z.record(id, bonusProgramSchema),
    terms: z.record(month, bonusTermsSchema),
    entries: z.record(month, z.record(id, bonusEntrySchema)),
    /** Codes a person set for merchants, by merchant id. */
    merchants: z.record(id, z.number().int().min(1).max(9999)).optional(),
  })
  .strict()
export type TBonusBundle = z.infer<typeof bonusBundleSchema>

type TRules = {
  programs: Record<string, TBonusProgram>
  terms: ByMonth<TBonusTerms>
  entries: TStoredBonusEntry[]
}

export function toBonusBundle(rules: TRules): TBonusBundle {
  const entries: TBonusBundle['entries'] = {}
  for (const { id, month, ...entry } of rules.entries)
    (entries[month] ??= {})[id] = entry
  return {
    format: 'zerro-bonuses',
    version: 1,
    programs: rules.programs,
    terms: rules.terms,
    entries,
  }
}

/** Programs of the file replace the stored ones, and so do their terms of the
 * months in the file. Terms of other programs stay. Accrual links are only
 * added, so an import cannot detach an accrual. */
export function getBundleIntents(
  bundle: TBonusBundle,
  rules: TRules
): TBonusIntent[] {
  // Offers have their own ids and may share a purchase with its usual bonus.
  const getKeys = (id: string, entry: TBonusEntry) =>
    entry.promo || entry.burn
      ? [id]
      : entry.purchases.map(id => `${entry.program}:${id}`)
  const known = new Set(
    rules.entries.flatMap(entry => getKeys(entry.id, entry))
  )
  return [
    ...Object.entries(bundle.programs).map(
      ([programId, program]): TBonusIntent => {
        const { categories, exceptions, ...set } = program
        const stored = rules.programs[programId]
        return {
          type: 'bonuses.patchProgram',
          programId,
          set,
          // Bank documents rarely name a minimum transfer, so it is kept.
          unset: (['start', 'archived', 'manual'] as const).filter(
            key => !(key in set)
          ),
          categories: replaceAll(stored?.categories, categories),
          exceptions: replaceAll(stored?.exceptions, exceptions),
        }
      }
    ),
    ...Object.entries(bundle.terms).map(([key, next]): TBonusIntent => {
      const month = key as TISOMonth
      const named = new Set([
        ...Object.keys(bundle.programs),
        ...getTermsPrograms(next),
      ])
      const stored = filterTerms(rules.terms[month], id => named.has(id))
      return {
        type: 'bonuses.patchTerms',
        month,
        rates: replaceAll(stored.rates, next.rates),
        // Bank documents rarely name an overall limit or a threshold, so a
        // file never drops them.
        limits: replaceAll(
          filterValues(
            stored.limits,
            limit =>
              !isOverallLimit(limit) ||
              Object.values(next.limits).some(
                item => item.program === limit.program && isOverallLimit(item)
              )
          ),
          next.limits
        ),
        ...(next.thresholds && { thresholds: next.thresholds }),
      }
    }),
    ...Object.entries(bundle.entries).map(([month, entries]): TBonusIntent => ({
      type: 'bonuses.patchEntries',
      month: month as TISOMonth,
      entries: Object.fromEntries(
        Object.entries(entries).filter(
          ([id, entry]) => !getKeys(id, entry).some(key => known.has(key))
        )
      ),
    })),
  ]
}

/** Rules and merchant codes of a file in one undo step. Merchants that this
 * user does not have are skipped. */
export function compileImportRules(
  data: TDataStore,
  bundle: TBonusBundle,
  rules: TRules,
  ctx: TCoreContext
): TCompiled {
  const merchant = Object.entries(bundle.merchants ?? {})
    .filter(([id, mcc]) => data.merchant[id] && data.merchant[id].mcc !== mcc)
    .map(([id, mcc]) => ({ id, mcc }))
  return {
    operations: [
      ...prepareZerro(data, getBundleIntents(bundle, rules), ctx).operations,
      ...(merchant.length ? entityOperations(data, { merchant }) : []),
    ],
  }
}

const filterValues = <T>(
  items: Record<string, T>,
  test: (item: T, id: string) => boolean
): Record<string, T> =>
  Object.fromEntries(Object.entries(items).filter(([id, v]) => test(v, id)))

function replaceAll<T>(
  stored: Record<string, T> | undefined,
  next: Record<string, T>
): Record<string, T | null> {
  const removed = Object.keys(stored ?? {}).filter(key => !(key in next))
  return { ...Object.fromEntries(removed.map(key => [key, null])), ...next }
}

export const getTermsPrograms = (terms: TBonusTerms | undefined) => [
  ...new Set([
    ...[
      ...Object.values(terms?.rates ?? {}),
      ...Object.values(terms?.limits ?? {}),
    ].map(item => item.program),
    ...Object.keys(terms?.thresholds ?? {}),
  ]),
]

function filterTerms(
  terms: TBonusTerms | undefined,
  test: (programId: string) => boolean
): TBonusTerms {
  const pick = <T extends { program: string }>(
    items: Record<string, T> | undefined
  ) =>
    Object.fromEntries(
      Object.entries(items ?? {}).filter(([, item]) => test(item.program))
    )
  return {
    rates: pick(terms?.rates),
    limits: pick(terms?.limits),
    thresholds: Object.fromEntries(
      Object.entries(terms?.thresholds ?? {}).filter(([id]) => test(id))
    ),
  }
}

/** Rates, limits and thresholds of one month copied over another, for the given programs.
 * Terms of other programs stay. A standing amount needs no copy, and what one
 * month sets against it is not repeated. */
export function compileCopyTerms(
  { programs, terms }: Pick<TRules, 'programs' | 'terms'>,
  from: TISOMonth,
  to: TISOMonth,
  programIds: string[],
  newId: () => string
): TBonusIntent {
  const getTerms = (month: TISOMonth): TBonusTerms => {
    const own = filterTerms(terms[month], id => programIds.includes(id))
    return {
      ...own,
      limits: filterValues(
        own.limits,
        limit =>
          !isOverallLimit(limit) ||
          getStandingAmount(programs[limit.program], 'limit', to) === undefined
      ),
      thresholds: filterValues(
        own.thresholds ?? {},
        (_, id) =>
          getStandingAmount(programs[id], 'threshold', to) === undefined
      ),
    }
  }
  const stored = getTerms(to)
  const next = moveTerms(getTerms(from), to, programs, newId)
  const thresholds = replaceAll(stored.thresholds, next.thresholds ?? {})
  return {
    type: 'bonuses.patchTerms',
    month: to,
    rates: replaceAll(stored.rates, next.rates),
    limits: replaceAll(stored.limits, next.limits),
    ...(Object.keys(thresholds).length > 0 && { thresholds }),
  }
}

/** Dates that covered the whole month are dropped, others keep their day. */
function moveTerms(
  terms: TBonusTerms,
  to: TISOMonth,
  programs: Record<string, TBonusProgram>,
  newId: () => string
): TBonusTerms {
  const move = <
    T extends {
      program: string
      category?: string
      from?: string
      to?: string
    },
  >(
    items: Record<string, T>
  ) =>
    Object.fromEntries(
      Object.values(items).flatMap(({ from, to: until, ...rest }) =>
        getSuccessors(programs[rest.program], rest.category, to).map(
          category => [
            newId(),
            {
              ...rest,
              ...(category && { category }),
              ...(from && !from.endsWith('-01') && { from: moveDay(from, to) }),
              ...(until && !isMonthEnd(until) && { to: moveDay(until, to) }),
            } as unknown as T,
          ]
        )
      )
    )
  return {
    ...terms,
    rates: move(terms.rates),
    limits: move(terms.limits),
  }
}

/** The bank may replace the contents of a category from some day. Its terms
 * then go on with the category of the same name that starts later. */
function getSuccessors(
  program: TBonusProgram | undefined,
  categoryId: string | undefined,
  month: TISOMonth
): (string | undefined)[] {
  const category = categoryId && program?.categories[categoryId]
  if (!category) return [categoryId]
  const cards = (rule: { accounts?: string[] }) =>
    [...(rule.accounts ?? [])].sort().join()
  return Object.entries(program.categories)
    .filter(
      ([id, rule]) =>
        isInMonth(rule, month) &&
        (id === categoryId ||
          (!!category.to &&
            !!rule.from &&
            rule.from > category.to &&
            normalizeName(rule.name) === normalizeName(category.name) &&
            cards(rule) === cards(category)))
    )
    .map(([id]) => id)
}

const monthLength = (date: string) =>
  new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate()

const isMonthEnd = (date: string) =>
  Number(date.slice(8, 10)) === monthLength(date)

function moveDay(date: string, month: TISOMonth) {
  const day = Math.min(Number(date.slice(8, 10)), monthLength(month))
  return `${month}-${String(day).padStart(2, '0')}`
}
