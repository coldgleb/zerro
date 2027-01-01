import { describe, expect, it } from 'vitest'
import type { TISODate, TISOMonth } from '@/6-shared/types'
import type { core } from '@/zerro-core/redux'
import {
  getEnteredRate,
  getFrequentPlaces,
  getListEntries,
  getMonthWithoutRates,
  getPlaces,
  getPlacesWithoutMcc,
  getProgramTotals,
  getTightestLimit,
} from './model'

const visit = (title: string, date: string, id: string) => ({
  title,
  date: date as TISODate,
  promo: undefined,
  transactionIds: [id],
})

describe('getFrequentPlaces', () => {
  it('counts a purchase once, whatever programs it belongs to', () => {
    const items = [
      visit('Market', '2026-12-01', 'a'),
      visit('Market', '2026-12-01', 'a'),
      visit('Cafe', '2026-12-02', 'b'),
      visit('Cafe', '2026-12-03', 'c'),
      visit('Old', '2026-01-01', 'd'),
      visit('Unknown', '2026-12-03', 'e'),
    ]
    expect(
      getFrequentPlaces(items, name => name !== 'Unknown', '2026-10-01')
    ).toEqual(['Cafe', 'Market'])
  })
})

describe('getPlaces', () => {
  const expense = (payee: string, patch: object = {}) => ({
    id: payee,
    date: '2026-12-01',
    created: 0,
    payee,
    merchant: null,
    comment: null,
    mcc: null,
    outcome: 100,
    income: 0,
    incomeAccount: 'card',
    outcomeAccount: 'card',
    ...patch,
  })
  const read = (...expenses: object[]) =>
    getPlaces(
      {
        bank: {
          payout: 'bonus',
          categories: { food: { merchants: ['Diner'] } },
        },
      } as unknown as Record<string, core.bonuses.TBonusProgram>,
      {
        market: { title: 'Market', mcc: 5411 },
        bad: { title: 'Bad', mcc: -1 },
      } as never,
      Object.fromEntries(expenses.map((tr, i) => [i, tr])) as never,
      '2026-01-01'
    )

  it('puts the most visited first and equal ones by name', () => {
    const places = read(
      expense('Hostshop', { mcc: 7372, date: '2026-12-02' }),
      expense('HOSTSHOP ', { mcc: 4816 }),
      expense('Zoo', { date: '2025-12-31' }),
      expense('Split', { id: 'a', created: 5 }),
      expense('Split', { id: 'b', created: 5 }),
      expense('Imported', { merchant: 'bad', comment: '[MCC 5812]' }),
      expense('MARKET', { id: 'c' }),
      expense('Market', { id: 'd' }),
      expense('Market', { id: 'e' })
    )
    expect(places).toEqual([
      { name: 'Market', mcc: 5411, visits: 3, codes: [] },
      { name: 'Hostshop', mcc: undefined, visits: 2, codes: [7372, 4816] },
      { name: 'Bad', mcc: undefined, visits: 1, codes: [5812] },
      { name: 'Split', mcc: undefined, visits: 1, codes: [] },
      { name: 'Diner', mcc: undefined, visits: 0, codes: [] },
      { name: 'Zoo', mcc: undefined, visits: 0, codes: [] },
    ])
    expect(getPlacesWithoutMcc(places).map(({ name }) => name)).toEqual([
      'Hostshop',
      'Bad',
      'Split',
    ])
  })

  it('reads only expenses', () => {
    const places = read(
      expense('Deleted', { deleted: true }),
      expense('Salary', { income: 100, outcome: 0 }),
      expense('Transfer', { incomeAccount: 'cash' }),
      expense('Spent points', {
        incomeAccount: 'bonus',
        outcomeAccount: 'bonus',
      })
    )
    expect(places.map(({ name }) => name)).toEqual(['Bad', 'Diner', 'Market'])
  })
})

describe('getTightestLimit', () => {
  const limit = (patch: object) =>
    ({
      id: 'limit',
      program: 'bank',
      month: '2026-12' as TISOMonth,
      amount: 1000,
      remaining: 500,
      ...patch,
    }) as core.bonuses.TBonusPlan['limits'][number]
  const quote = {
    programId: 'bank',
    account: 'card',
    categoryId: 'cafe',
    rate: 0.05,
  }
  const find = (limits: ReturnType<typeof limit>[]) =>
    getTightestLimit(limits, quote, '2026-12-24')?.id

  it('takes the smallest rest among limits of this purchase', () => {
    expect(
      find([
        limit({ id: 'overall' }),
        limit({ id: 'cafe', category: 'cafe', remaining: 100 }),
        limit({ id: 'food', category: 'food', remaining: 1 }),
        limit({ id: 'other card', account: 'other', remaining: 1 }),
        limit({ id: 'past', to: '2026-12-10', remaining: 1 }),
        limit({ id: 'other month', month: '2026-11', remaining: 1 }),
      ])
    ).toBe('cafe')
  })

  it('compares a limit on purchases by the bonuses it leaves', () => {
    const spending = (remaining: number) =>
      limit({ id: 'spending', spending: true, remaining })
    expect(find([limit({ id: 'overall' }), spending(9000)])).toBe('spending')
    expect(find([limit({ id: 'overall' }), spending(11000)])).toBe('overall')
  })

  it('finds nothing without limits', () => {
    expect(find([])).toBeUndefined()
  })
})

describe('getMonthWithoutRates', () => {
  const program = { name: 'Bank' } as core.bonuses.TBonusProgram
  const december = {
    '2026-12': {
      rates: { all: { program: 'bank', category: 'all', rate: 0.01 } },
      limits: {},
    },
  }

  it('names the next month only when the current one is about to end', () => {
    const at = (day: number) =>
      getMonthWithoutRates(
        { bank: program },
        december,
        new Date(2026, 11, day, 12)
      )
    expect(at(10)).toBeNull()
    expect(at(24)).toEqual({ month: '2027-01', programIds: ['bank'] })
  })
})

describe('getListEntries', () => {
  const programs = {
    // Its id and its bonus come first, but a person enters its bonuses.
    store: { name: 'Store', unitRate: 1, manual: { merchants: ['Market'] } },
    bank: { name: 'Bank', unitRate: 1 },
  } as unknown as Record<string, core.bonuses.TBonusProgram>
  const item = (id: string, patch: object) =>
    ({
      id,
      programId: 'bank',
      transactionIds: ['a'],
      date: '2026-12-24',
      month: '2026-12',
      created: 1,
      amount: 10,
      reason: 'category',
      ...patch,
    }) as unknown as core.bonuses.TBonusItem
  const list = (items: core.bonuses.TBonusItem[]) =>
    getListEntries(items, programs).map(entry => [
      entry.item.id,
      ...entry.offers.map(offer => offer.id),
    ])
  const promo = { date: '2026-12-24' }

  it('puts offers under the purchase of the same program and month', () => {
    expect(
      list([
        item('purchase', { transactionIds: ['a', 'b'] }),
        item('late', { transactionIds: ['c'], month: '2026-11' }),
        item('offer', { promo, transactionIds: ['b'] }),
        item('next month', { promo, transactionIds: ['c'], created: 0 }),
        item('no purchase', { promo, transactionIds: [], date: '2026-12-25' }),
        item('other program', { promo, programId: 'store' }),
      ])
    ).toEqual([
      ['no purchase'],
      ['late'],
      ['purchase', 'offer'],
      ['other program'],
      ['next month'],
    ])
  })

  it('shows a manual program after the bank for one purchase', () => {
    expect(
      list([item('store', { programId: 'store' }), item('bank', {})])
    ).toEqual([['bank'], ['store']])
  })

  it('orders totals the same way and separates offers', () => {
    const totals = getProgramTotals(
      [
        item('store', { programId: 'store', amount: 500 }),
        item('bank', { amount: 12 }),
        item('offer', { promo, amount: 200 }),
      ],
      programs
    )
    expect(totals.map(({ id, total, offers }) => [id, total, offers])).toEqual([
      ['bank', 212, 200],
      ['store', 500, 0],
    ])
  })
})

describe('getEnteredRate', () => {
  const store = { manual: { merchants: ['Market'] }, unitRate: 0.1 }

  it('compares the bonus in rubles with the purchase', () => {
    const rate = getEnteredRate({ amount: 2737, spent: 3597.49 }, store)
    expect(rate).toBeCloseTo(0.0761, 4)
  })

  it('has nothing to show before the bonus is entered', () => {
    expect(getEnteredRate({ spent: 100 }, store)).toBeUndefined()
  })
})
