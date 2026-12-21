import { getMonthLength, nextMonth, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { core } from '@/zerro-core/redux'

type TItem = core.bonuses.TBonusItem

export const needsAction = (item: TItem) =>
  core.bonuses.isAccruable(item) ||
  item.status === 'review' ||
  needsAmount(item)

/** A person has to enter the bonus of a manual program. */
export const needsAmount = (item: TItem) => item.status === 'awaiting'

export const needsData = (item: TItem) => item.status === 'blocked'

export type TProgramTotal = {
  id: string
  program: core.bonuses.TBonusProgram
  total: number
  posted: number
  rubles: number
}

export function getProgramTotals(
  items: TItem[],
  programs: Record<string, core.bonuses.TBonusProgram>
): TProgramTotal[] {
  return Object.entries(programs)
    .map(([id, program]) => {
      const own = items.filter(item => item.programId === id)
      const sum = (list: TItem[]) =>
        list.reduce((total, item) => total + (item.amount ?? 0), 0)
      const total = sum(own)
      return {
        id,
        program,
        total,
        posted: sum(own.filter(item => item.status === 'posted')),
        rubles: total * program.unitRate,
      }
    })
    .filter(({ program, total }) => !program.archived || total > 0)
    .sort((a, b) => b.rubles - a.rubles)
}

/** Next month's rates are due once the current month is about to end. */
export function getMonthWithoutRates(
  programs: Record<string, core.bonuses.TBonusProgram>,
  terms: Partial<Record<TISOMonth, core.bonuses.TBonusTerms>>,
  now: Date
): { month: TISOMonth; programs: string[] } | null {
  const lacking = (month: TISOMonth) => {
    const rated = new Set(
      Object.values(terms[month]?.rates ?? {}).map(rate => rate.program)
    )
    return Object.entries(programs)
      .filter(([id, program]) => {
        const started = !program.start || program.start.slice(0, 7) <= month
        return started && !program.archived && !program.manual && !rated.has(id)
      })
      .map(([, program]) => program.name)
  }
  const current = toISOMonth(now)
  const names = lacking(current)
  if (names.length) return { month: current, programs: names }
  if (getMonthLength(now) - now.getDate() > 10) return null
  const next = toISOMonth(nextMonth(now))
  const nextNames = lacking(next)
  return nextNames.length ? { month: next, programs: nextNames } : null
}
