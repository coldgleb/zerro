import { describe, expect, it } from 'vitest'
import {
  makeAccount,
  makeTransaction,
} from '../../../../support/testing/zenmoneyTestData'
import type { TISODate } from '../../zenmoney/primitives'
import { buildBonusPlan, quoteBonuses, type TBonusPlanInput } from './plan'
import { isOverallLimit } from './standing'
import {
  bonusProgramSchema,
  type TBonusEntry,
  type TBonusLimit,
  type TBonusRounding,
} from './types'

const month = '2026-12'

const spending = (amount: number, patch: Partial<TBonusLimit> = {}) => ({
  program: 'bank',
  category: 'food',
  amount,
  spending: true as const,
  ...patch,
})

/** Purchases of food at 5%, one a day from the first day of the month. */
function makeInput(
  outcomes: number[],
  limits: Record<string, TBonusLimit>,
  options: { entry?: Partial<TBonusEntry>; rounding?: TBonusRounding } = {}
): TBonusPlanInput {
  const purchase = (outcome: number, index: number) => {
    const id = `p${index}`
    return makeTransaction({
      id,
      date: `2026-12-0${index + 1}`,
      outcome,
      outcomeAccount: 'card',
      incomeAccount: 'card',
      mcc: 5411,
    })
  }
  return {
    accounts: { card: makeAccount({ id: 'card' }) },
    transactions: Object.fromEntries(
      outcomes.map(purchase).map(tr => [tr.id, tr])
    ),
    merchants: {},
    tags: {},
    programs: {
      bank: bonusProgramSchema.parse({
        name: 'Bank',
        payout: 'bonus',
        accounts: ['card'],
        unitRate: 1,
        unit: 'points',
        rounding: options.rounding ?? { base: 'bonus', mode: 'down', step: 1 },
        categories: {
          food: { name: 'Food', mcc: [[5411, 5411]], merchants: [] },
        },
        exceptions: {},
      }),
    },
    terms: {
      [month]: {
        rates: { food: { program: 'bank', category: 'food', rate: 0.05 } },
        limits,
      },
    },
    entries: options.entry
      ? [
          {
            id: 'entry',
            month,
            program: 'bank',
            purchases: ['p0'],
            ...options.entry,
          },
        ]
      : [],
    currentMonth: month,
  } as TBonusPlanInput
}

const read = (input: TBonusPlanInput) => {
  const plan = buildBonusPlan(input)
  return {
    amounts: plan.items.map(item => item.amount),
    cuts: plan.items.map(item => item.cut),
    left: plan.limits.map(limit => limit.remaining),
  }
}

describe('limit on purchases', () => {
  it('pays for the part of a purchase that fits', () => {
    expect(read(makeInput([600, 600, 600], { food: spending(1000) }))).toEqual({
      amounts: [30, 20, 0],
      cuts: [0, 10, 30],
      left: [-800],
    })
  })

  it('never rounds an exhausted limit up', () => {
    const rounding = { base: 'bonus', mode: 'up', step: 1 } as const
    expect(
      read(makeInput([990, 100], { food: spending(990) }, { rounding })).amounts
    ).toEqual([50, 0])
  })

  it('works together with an overall bonus limit', () => {
    const limits = {
      food: spending(1000),
      all: { program: 'bank', amount: 40 },
    }
    expect(read(makeInput([600, 600], limits))).toMatchObject({
      amounts: [30, 10],
      left: [-200, 0],
    })
  })

  it('counts a corrected purchase, but not one without a bonus', () => {
    const limits = { food: spending(1000) }
    const withOverride = (override: number) =>
      read(makeInput([600, 600], limits, { entry: { override } })).amounts
    expect(withOverride(7)).toEqual([7, 20])
    expect(withOverride(0)).toEqual([0, 30])
  })

  it('ignores purchases outside its dates', () => {
    const limits = { food: spending(100, { from: '2026-12-02' }) }
    expect(read(makeInput([600, 600], limits)).amounts).toEqual([30, 5])
  })

  it('shortens the bonus of the next purchase', () => {
    const input = makeInput([600], { food: spending(1000) })
    const [quote] = quoteBonuses(buildBonusPlan(input), input, {
      date: '2026-12-09' as TISODate,
      names: [],
      mcc: 5411,
      spent: 1000,
    })
    expect(quote).toMatchObject({ amount: 20, cut: 30 })
  })

  it('is not taken for the overall limit in bonuses', () => {
    expect(isOverallLimit({ program: 'bank', amount: 1, spending: true })).toBe(
      false
    )
  })
})
