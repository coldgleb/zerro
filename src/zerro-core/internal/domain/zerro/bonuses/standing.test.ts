import { describe, expect, it } from 'vitest'
import {
  makeAccount,
  makeStore,
  makeTransaction,
  makeUser,
} from '../../../../support/testing/zenmoneyTestData'
import { materializeTestInput } from '../../../../support/testing/commandTestData'
import type { TDataStore } from '../../../../types'
import { createProjectionGraph } from '../../../projections/graph'
import { applyPatch } from '../../zenmoney'
import type { TISODate, TISOMonth } from '../../zenmoney/primitives'
import { prepareZerro } from '../operations/prepare'
import { compileCopyTerms, getBundleIntents, toBonusBundle } from './bundle'
import { compileSetStanding, getStandingState } from './standing'
import type { TBonusIntent } from './types'

const currentMonth = '2026-12'
const graph = createProjectionGraph({
  now: () => new Date('2026-12-15T12:00:00').getTime(),
  uuid: () => '',
})
const all = { program: 'bank', category: 'all' }

function makeRules() {
  let uuid = 0
  const newId = () => `new-${++uuid}`
  const ctx = { now: () => 1_800_000_000_000, uuid: newId }
  const purchase = (id: string, date: string) =>
    makeTransaction({
      id,
      date: date as TISODate,
      outcome: 1000,
      outcomeAccount: 'card',
      incomeAccount: 'card',
      outcomeInstrument: 2,
      incomeInstrument: 2,
      mcc: 5411,
    })
  let data = makeStore({
    user: { 1: makeUser({ id: 1, parent: null, currency: 2 }) },
    account: {
      card: makeAccount({ id: 'card', instrument: 2 }),
      bonus: makeAccount({ id: 'bonus', instrument: 2, inBalance: false }),
    },
    transaction: {
      nov: purchase('nov', '2026-11-10'),
      dec: purchase('dec', '2026-12-10'),
      jan: purchase('jan', '2027-01-10'),
    },
  }) as TDataStore
  const run = (intents: TBonusIntent[]) => {
    data = applyPatch(
      data,
      materializeTestInput(data, prepareZerro(data, intents, ctx), ctx.now())
    )
  }
  const read = () => ({
    programs: graph.bonusPrograms(data),
    terms: graph.bonusTerms(data),
  })
  run([
    {
      type: 'bonuses.patchProgram',
      programId: 'bank',
      set: {
        name: 'Bank',
        payout: 'bonus',
        accounts: ['card'],
        unitRate: 1,
        unit: 'points',
        rounding: { base: 'bonus', mode: 'down', step: 1 },
      },
      categories: { all: { name: 'All', mcc: [], merchants: [], base: true } },
    },
    ...(['2026-11', '2026-12', '2027-01'] as const).map(
      (month): TBonusIntent => ({
        type: 'bonuses.patchTerms',
        month,
        rates: { all: { ...all, rate: 0.1 } },
        limits: {},
      })
    ),
  ])
  const setter =
    (kind: 'limit' | 'threshold') =>
    (month: TISOMonth, amount: number | null, onlyMonth = false) =>
      run(
        compileSetStanding(
          read(),
          { programId: 'bank', kind, month },
          amount,
          { onlyMonth, currentMonth },
          newId
        )
      )
  return {
    run,
    read,
    newId,
    setLimit: setter('limit'),
    setThreshold: setter('threshold'),
    copy: (from: TISOMonth, to: TISOMonth) =>
      run([compileCopyTerms(read(), from, to, ['bank'], newId)]),
    /** Bonuses of the three purchases, 100 each before the limit. */
    bonuses: () => {
      const { byId } = graph.bonusPlan(data)
      return ['nov', 'dec', 'jan'].map(id => byId[`bank:${id}`].amount)
    },
    thresholds: () =>
      graph
        .bonusPlan(data)
        .thresholds.map(({ month, amount }) => [month, amount]),
    limit: (month: TISOMonth) =>
      getStandingState(read(), 'bank', 'limit', month),
  }
}

const monthLimit = (month: TISOMonth, amount: number): TBonusIntent => ({
  type: 'bonuses.patchTerms',
  month,
  limits: { [`own-${month}`]: { program: 'bank', amount } },
})

describe('standing amounts', () => {
  it('hold from the month on and leave earlier months alone', () => {
    const rules = makeRules()
    rules.setLimit('2026-12', 30)
    rules.setThreshold('2026-12', 500)
    expect(rules.bonuses()).toEqual([100, 30, 30])
    expect(rules.thresholds()).toEqual([
      ['2026-12', 500],
      ['2027-01', 500],
    ])

    rules.setLimit('2027-01', 40)
    expect(rules.bonuses()).toEqual([100, 30, 40])
    expect(rules.limit('2026-12').next).toEqual({
      month: '2027-01',
      amount: 40,
    })
  })

  it('change a past month alone', () => {
    const rules = makeRules()
    rules.setLimit('2026-12', 30)
    rules.setLimit('2026-11', 20)
    expect(rules.bonuses()).toEqual([20, 30, 30])
    rules.setLimit('2026-11', null)
    expect(rules.bonuses()).toEqual([100, 30, 30])
  })

  it('return after a month with an amount of its own', () => {
    const rules = makeRules()
    rules.setLimit('2026-12', 30)
    rules.setLimit('2026-12', 50, true)
    expect(rules.bonuses()).toEqual([100, 50, 30])
    rules.setLimit('2026-12', null)
    expect(rules.bonuses()).toEqual([100, 30, 30])
  })

  it('stay off after a single month when nothing held before', () => {
    const rules = makeRules()
    rules.setLimit('2026-12', 50, true)
    rules.setThreshold('2026-12', 500, true)
    rules.copy('2026-12', '2027-01')
    expect(rules.bonuses()).toEqual([100, 50, 100])
    expect(rules.thresholds()).toEqual([['2026-12', 500]])
  })

  it('replace monthly copies of the old amount but not other amounts', () => {
    const rules = makeRules()
    rules.run([
      monthLimit('2026-11', 30),
      monthLimit('2026-12', 30),
      monthLimit('2027-01', 30),
      monthLimit('2027-02', 70),
    ])
    rules.setLimit('2026-12', 40)
    expect(rules.bonuses()).toEqual([30, 40, 40])
    expect(rules.limit('2027-02').amount).toBe(70)
    expect(rules.limit('2027-03').amount).toBe(40)
  })

  it('keep the old monthly amount for later when one month differs', () => {
    const rules = makeRules()
    rules.run([monthLimit('2026-12', 30)])
    rules.setLimit('2026-12', 50, true)
    expect(rules.bonuses()).toEqual([100, 50, 30])
  })

  it('stop from the month they are removed in', () => {
    const rules = makeRules()
    rules.setLimit('2026-12', 30)
    rules.setLimit('2027-01', null)
    expect(rules.bonuses()).toEqual([100, 30, 100])
    rules.setLimit('2026-12', null)
    expect(rules.bonuses()).toEqual([100, 100, 100])
    expect(rules.read().programs.bank).not.toHaveProperty('standingLimit')
  })

  it('survive a copy of the terms and a file without them', () => {
    const rules = makeRules()
    rules.setLimit('2026-12', 30)
    rules.setThreshold('2026-12', 500)
    rules.setLimit('2026-12', 50, true)
    rules.copy('2026-12', '2027-01')
    expect(rules.bonuses()).toEqual([100, 50, 30])

    const { programs, terms } = rules.read()
    const { standingLimit: _, standingThreshold: __, ...bank } = programs.bank
    const file = toBonusBundle({
      programs: { bank },
      terms: { '2026-12': { ...terms['2026-12']!, limits: {} } },
      entries: [],
    })
    rules.run(getBundleIntents(file, { ...rules.read(), entries: [] }))
    expect(rules.bonuses()).toEqual([100, 50, 30])
    expect(rules.thresholds()).toHaveLength(2)
  })

  it('leave monthly amounts to the copy until a standing one exists', () => {
    const rules = makeRules()
    rules.run([monthLimit('2026-12', 30)])
    rules.copy('2026-12', '2027-01')
    expect(rules.bonuses()).toEqual([100, 30, 30])
  })
})
