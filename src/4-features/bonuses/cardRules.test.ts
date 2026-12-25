import { expect, it } from 'vitest'
import type { core } from '@/zerro-core/redux'
import type { TCardPage } from './cardPage'
import { compareWithCard, getCardIntents } from './cardRules'

type TProgram = core.bonuses.TBonusProgram
const program: TProgram = {
  name: 'Bank',
  payout: 'points',
  accounts: ['card'],
  unit: '',
  unitRate: 1,
  rounding: { base: 'bonus', mode: 'down', step: 1 },
  categories: {
    all: { name: 'All', mcc: [], merchants: [], base: true },
    food: { name: 'Food', mcc: [[5411, 5412]], merchants: ['Market'] },
    cars: { name: 'Cars', mcc: [[5531, 5533]], merchants: [] },
    shop: { name: 'Shop', mcc: [], merchants: ['Shop'] },
    old: { name: 'Pets', mcc: [[742, 742]], merchants: [], to: '2026-10-31' },
  },
  exceptions: {
    main: { name: '', mcc: [[6010, 6011]], merchants: ['Kiosk'] },
    card: { name: '', mcc: [[4900, 4900]], merchants: [], accounts: ['card'] },
  },
}
const page: TCardPage = {
  title: 'Card',
  notes: [],
  categories: [
    {
      name: 'food',
      mcc: [
        [5411, 5411],
        [5499, 5499],
      ],
    },
    { name: 'Auto', mcc: [[5531, 5533]] },
    { name: 'Pets', mcc: [[742, 742]] },
  ],
  exceptions: [[6011, 6012]],
}
const rate = (category: string) => ({ program: 'bank', category, rate: 0.05 })
const makeIds = () => {
  let number = 0
  return () => `id${++number}`
}

it('finds differences without offering duplicates or removals', () => {
  expect(compareWithCard(program, page, '2026-12')).toEqual({
    changes: [
      {
        key: 'food',
        kind: 'changed',
        name: 'Food',
        added: [[5499, 5499]],
        removed: [[5412, 5412]],
        categoryId: 'food',
      },
      {
        key: 'new:pets',
        kind: 'new',
        name: 'Pets',
        added: [[742, 742]],
        removed: [],
      },
      {
        key: 'exceptions',
        kind: 'exceptions',
        name: '',
        added: [[6012, 6012]],
        removed: [[6010, 6010]],
      },
    ],
    same: 0,
    renamed: [{ name: 'Auto', own: 'Cars' }],
    planned: [],
    onlyOwn: ['Shop'],
  })
  const { exceptions: _, ...withoutExceptions } = page
  expect(
    compareWithCard(program, withoutExceptions, '2026-12').changes
  ).toHaveLength(2)
})

it('changes rules in place when no earlier month uses them', () => {
  const { changes } = compareWithCard(program, page, '2026-12')
  const terms = { '2026-12': { rates: { r: rate('food') }, limits: {} } }
  expect(
    getCardIntents('bank', program, terms, '2026-12', changes, makeIds())
  ).toEqual([
    {
      type: 'bonuses.patchProgram',
      programId: 'bank',
      categories: {
        food: {
          name: 'Food',
          mcc: [
            [5411, 5411],
            [5499, 5499],
          ],
          merchants: ['Market'],
        },
        id1: { name: 'Pets', mcc: [[742, 742]], merchants: [] },
      },
      exceptions: {
        main: { name: '', mcc: [[6011, 6012]], merchants: ['Kiosk'] },
      },
    },
  ])
})

it('keeps earlier months and moves later rates to the new rule', () => {
  const { changes } = compareWithCard(program, page, '2026-12')
  const terms = {
    '2026-11': { rates: { a: rate('food') }, limits: {} },
    '2026-12': {
      rates: { b: rate('food'), c: rate('cars') },
      limits: { d: { program: 'bank', category: 'food', amount: 100 } },
    },
    '2027-01': { rates: { e: rate('food') }, limits: {} },
  }
  const chosen = changes.filter(({ kind }) => kind !== 'new')
  expect(
    getCardIntents('bank', program, terms, '2026-12', chosen, makeIds())
  ).toEqual([
    {
      type: 'bonuses.patchProgram',
      programId: 'bank',
      categories: {
        food: { ...program.categories.food, to: '2026-11-30' },
        id1: {
          name: 'Food',
          mcc: [
            [5411, 5411],
            [5499, 5499],
          ],
          merchants: ['Market'],
          from: '2026-12-01',
        },
      },
      exceptions: {
        main: { ...program.exceptions.main, to: '2026-11-30' },
        id2: {
          name: '',
          mcc: [[6011, 6012]],
          merchants: ['Kiosk'],
          from: '2026-12-01',
        },
      },
    },
    {
      type: 'bonuses.patchTerms',
      month: '2026-12',
      rates: { b: rate('id1') },
      limits: { d: { program: 'bank', category: 'id1', amount: 100 } },
    },
    {
      type: 'bonuses.patchTerms',
      month: '2027-01',
      rates: { e: rate('id1') },
      limits: {},
    },
  ])
})

it('adds exceptions to a program that has none', () => {
  const empty = { ...program, exceptions: {} }
  const { changes } = compareWithCard(empty, page, '2026-12')
  const [intent] = getCardIntents(
    'bank',
    empty,
    { '2026-11': { rates: { a: rate('food') }, limits: {} } },
    '2026-12',
    changes.filter(({ kind }) => kind === 'exceptions'),
    makeIds()
  )
  expect(intent).toMatchObject({
    categories: {},
    exceptions: { id1: { mcc: [[6011, 6012]], from: '2026-12-01' } },
  })
})

it('does not bring rules of a later month forward', () => {
  const from = '2027-01-01'
  const next: TProgram = {
    ...program,
    categories: {
      ...program.categories,
      food: { ...program.categories.food, to: '2026-12-31' },
      food2: { name: 'Food', mcc: page.categories[0].mcc, merchants: [], from },
    },
    exceptions: {
      main: { name: '', mcc: [[6011, 6011]], merchants: [] },
      next: { name: '', mcc: [[6012, 6012]], merchants: [], from },
    },
  }
  const december = compareWithCard(next, page, '2026-12')
  expect(december.planned).toEqual(['food', ''])
  expect(december.changes.map(({ key }) => key)).toEqual(['new:pets'])
  expect(compareWithCard(next, page, '2027-01')).toMatchObject({
    same: 1,
    planned: [],
  })
})
