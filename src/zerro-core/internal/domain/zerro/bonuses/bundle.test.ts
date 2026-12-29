import { describe, expect, it } from 'vitest'
import { makeMerchant } from '../../../../support/testing/zenmoneyTestData'
import {
  bonusBundleSchema,
  compileImportRules,
  compileCopyTerms,
  getBundleIntents,
  toBonusBundle,
} from './bundle'
import { createEmptyDataStore } from '../../zenmoney/model/store'
import type { TBonusProgram } from './types'

const program = (name: string): TBonusProgram => ({
  name,
  payout: 'bonus',
  accounts: ['card'],
  unitRate: 1,
  unit: '',
  rounding: { base: 'bonus', mode: 'down', step: 1 },
  categories: { [name]: { name, mcc: [[1, 2]], merchants: [] } },
  exceptions: {},
})
const entry = { program: 'p', purchases: ['t'], override: 5 }

it('round-trips rules through a file', () => {
  const rules = {
    programs: { p: program('a') },
    terms: { '2026-12': { rates: {}, limits: {} } },
    entries: [{ ...entry, id: 'p:t', month: '2026-12' as const }],
  }
  const file = JSON.parse(JSON.stringify(toBonusBundle(rules)))
  expect(bonusBundleSchema.parse(file)).toEqual({
    format: 'zerro-bonuses',
    version: 1,
    programs: rules.programs,
    terms: rules.terms,
    entries: { '2026-12': { 'p:t': entry } },
  })
})

it('replaces a program but keeps stored accrual links', () => {
  const intents = getBundleIntents(
    toBonusBundle({
      programs: { p: program('new') },
      terms: {},
      entries: [{ ...entry, override: 9, id: 'x', month: '2026-12' }],
    }),
    {
      programs: { p: { ...program('old'), start: '2026-01-01' } },
      terms: {},
      entries: [{ ...entry, id: 'p:t', month: '2026-12' }],
    }
  )
  expect(intents).toMatchObject([
    {
      programId: 'p',
      unset: ['start', 'archived', 'manual'],
      categories: { old: null, new: { name: 'new' } },
    },
    { type: 'bonuses.patchEntries', entries: {} },
  ])
})

it('keeps a minimum transfer that the file does not name', () => {
  const [intent] = getBundleIntents(
    toBonusBundle({ programs: { p: program('new') }, terms: {}, entries: [] }),
    {
      programs: { p: { ...program('old'), minTransfer: 500 } },
      terms: {},
      entries: [],
    }
  )
  expect(intent).not.toHaveProperty('set.minTransfer')
  expect(intent).toHaveProperty(
    'unset',
    expect.not.arrayContaining(['minTransfer'])
  )
})

it('replaces terms of the programs in the file only', () => {
  const rate = (program: string) => ({ program, category: 'c', rate: 0.05 })
  const intents = getBundleIntents(
    toBonusBundle({
      programs: {},
      terms: { '2027-01': { rates: { new: rate('p') }, limits: {} } },
      entries: [],
    }),
    {
      programs: {},
      terms: {
        '2027-01': { rates: { old: rate('p'), other: rate('q') }, limits: {} },
      },
      entries: [],
    }
  )
  expect(intents).toMatchObject([{ rates: { old: null, new: rate('p') } }])
  expect(intents[0]).not.toHaveProperty('rates.other')
})

it('drops partner codes and repeated places from a file', () => {
  const file = toBonusBundle({
    programs: {
      p: {
        ...program('a'),
        exceptions: {
          x: {
            name: '',
            mcc: [[3989, 3993]],
            merchants: ['Okko', ' OKKO', 'Ёж', 'еж'],
          },
        },
      },
    },
    terms: {},
    entries: [],
  })
  expect(bonusBundleSchema.parse(file).programs.p.exceptions.x).toMatchObject({
    mcc: [
      [3989, 3989],
      [3993, 3993],
    ],
    merchants: ['Okko', 'Ёж'],
  })
})

describe('copying terms', () => {
  const rate = { program: 'p', category: 'c', rate: 0.05 }
  const copy = (
    rates: Record<string, typeof rate>,
    options: { programs?: Record<string, TBonusProgram>; ids?: string[] } = {}
  ) => {
    let id = 0
    return compileCopyTerms(
      {
        programs: options.programs ?? {},
        terms: {
          '2027-01': { rates, limits: {} },
          '2027-02': {
            rates: { old: rate, other: { ...rate, program: 'q' } },
            limits: {},
          },
        },
      },
      '2027-01',
      '2027-02',
      options.ids ?? ['p'],
      () => `n${++id}`
    )
  }

  it('fits dates into a shorter month', () => {
    const whole = { ...rate, from: '2027-01-01', to: '2027-01-31' }
    const part = { ...rate, from: '2027-01-15', to: '2027-01-30' }
    expect(copy({ whole, part })).toMatchObject({
      month: '2027-02',
      rates: {
        old: null,
        n1: rate,
        n2: { ...rate, from: '2027-02-15', to: '2027-02-28' },
      },
    })
  })

  it('leaves other programs alone', () => {
    const copied = copy({ a: rate, b: { ...rate, program: 'q' } })
    expect(copied).toHaveProperty('rates', { old: null, n1: rate })
  })

  it('follows a category that the bank replaced', () => {
    const category = { name: 'Food', mcc: [], merchants: ['Shop'] }
    const programs = {
      p: {
        ...program('p'),
        categories: {
          c: { ...category, to: '2027-01-31' },
          next: { ...category, name: 'food', from: '2027-02-01' },
          gone: { ...category, name: 'Books', to: '2027-01-31' },
        },
      },
    }
    expect(
      copy({ a: rate, b: { ...rate, category: 'gone' } }, { programs })
    ).toHaveProperty('rates', { old: null, n1: { ...rate, category: 'next' } })
  })
})

it('sets merchant codes only for known merchants that differ', () => {
  const data = {
    ...createEmptyDataStore(),
    merchant: {
      new: makeMerchant({ id: 'new', mcc: null }),
      same: makeMerchant({ id: 'same', mcc: 5411 }),
    },
  }
  const { operations } = compileImportRules(
    data,
    {
      ...toBonusBundle({ programs: {}, terms: {}, entries: [] }),
      merchants: { new: 5411, same: 5411, gone: 5411 },
    },
    { programs: {}, terms: {}, entries: [] },
    { now: () => 1, uuid: () => 'id' }
  )
  expect(operations).toHaveLength(1)
  expect(JSON.stringify(operations)).toContain('"new"')
})

it('copies a threshold and keeps it when a file has none', () => {
  const rules = {
    programs: { p: program('a') },
    terms: {
      '2026-12': { rates: {}, limits: {}, thresholds: { p: 10000, other: 5 } },
    },
    entries: [],
  }
  expect(
    compileCopyTerms(rules, '2026-12', '2027-01', ['p'], () => 'new')
  ).toMatchObject({ month: '2027-01', thresholds: { p: 10000 } })
  const [, terms] = getBundleIntents(
    toBonusBundle({
      ...rules,
      terms: { '2026-12': { rates: {}, limits: {} } },
    }),
    rules
  )
  expect(terms).toMatchObject({ type: 'bonuses.patchTerms' })
  expect(terms).not.toHaveProperty('thresholds')
})
