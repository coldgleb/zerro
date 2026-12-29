import { describe, expect, it, vi } from 'vitest'
import type { TCompiled, TCoreContext, TDataStore } from '../../../../types'
import { materializeTestInput } from '../../../../support/testing/commandTestData'
import {
  makeAccount,
  makeMerchant,
  makeReminder,
  makeStore,
  makeTag,
  makeTransaction,
  makeUser,
} from '../../../../support/testing/zenmoneyTestData'
import { createProjectionGraph } from '../../../projections/graph'
import { applyPatch } from '../../zenmoney'
import { compileSplitTransaction } from '../../zenmoney/entities/transactions'
import { entityOperations } from '../../zenmoney/operations'
import { prepareZerro } from '../operations/prepare'
import {
  compileAccrueBonuses,
  compileAdoptIncome,
  compileConfirmBareMccs,
  compileEditBonus,
  compileMergeAccruals,
  compileRemovePromo,
  compileResolveBonus,
  compileSavePromo,
  compileSetPurchaseMcc,
  compileSettleBonuses,
} from './commands'
import { getBareMccs, isBacklog, quoteBonuses } from './plan'
import { getBundleIntents, toBonusBundle } from './bundle'
import type { TBonusIntent } from './types'

const graph = createProjectionGraph({ now: () => 0, uuid: () => '' })
const month = '2026-12'
const rounding = { base: 'bonus', mode: 'down', step: 1 } as const

const rules: TBonusIntent[] = [
  {
    type: 'bonuses.patchProgram',
    programId: 'bank',
    set: {
      name: 'Банк',
      payout: 'bonus',
      accounts: ['card'],
      unitRate: 1,
      unit: 'баллы',
      rounding,
    },
    categories: {
      all: { name: 'На всё', mcc: [], merchants: [], base: true },
      food: { name: 'Еда', mcc: [[5411, 5411]], merchants: [] },
    },
  },
  {
    type: 'bonuses.patchTerms',
    month,
    rates: {
      all: { program: 'bank', category: 'all', rate: 0.01 },
      food: { program: 'bank', category: 'food', rate: 0.05 },
    },
    limits: {},
  },
]

function makeLedger() {
  let uuid = 0
  let now = 1_800_000_000_000
  const ctx: TCoreContext = { now: () => now, uuid: () => `new-${++uuid}` }
  const ledger = {
    ctx,
    data: makeStore({
      user: { 1: makeUser({ id: 1, parent: null, currency: 2 }) },
      account: {
        card: makeAccount({ id: 'card', instrument: 2 }),
        bonus: makeAccount({ id: 'bonus', instrument: 2, inBalance: false }),
      },
      tag: { cash: makeTag({ id: 'cash', title: 'Кешбэк' }) },
      transaction: {
        food: makeTransaction({
          id: 'food',
          date: '2026-12-10',
          outcome: 1000,
          outcomeAccount: 'card',
          incomeAccount: 'card',
          outcomeInstrument: 2,
          incomeInstrument: 2,
          payee: 'Рынок',
          mcc: 5411,
        }),
      },
    }) as TDataStore,
    run(compiled: TCompiled<any>) {
      now += 5000
      ledger.data = applyPatch(
        ledger.data,
        materializeTestInput(ledger.data, compiled, now)
      )
    },
    rules: (intents: TBonusIntent[]) =>
      ledger.run(prepareZerro(ledger.data, intents, ctx)),
    context: () => ({
      data: ledger.data,
      plan: graph.bonusPlan(ledger.data),
      programs: graph.bonusPrograms(ledger.data),
    }),
    item: () => graph.bonusPlan(ledger.data).items[0],
    accrue: () =>
      ledger.run(
        compileAccrueBonuses(
          ledger.context(),
          graph.bonusPlan(ledger.data).items.map(item => item.id),
          ctx
        )
      ),
    edit: (change: Parameters<typeof compileEditBonus>[2]) =>
      ledger.run(
        compileEditBonus(ledger.context(), ledger.item().id, change, ctx)
      ),
    resolve: (decision: 'keep' | 'recalculate') =>
      ledger.run(
        compileResolveBonus(ledger.context(), ledger.item().id, decision, ctx)
      ),
    savePromo: (
      id: string | null,
      promo: Partial<Parameters<typeof compileSavePromo>[2]>
    ) =>
      ledger.run(
        compileSavePromo(
          ledger.context(),
          id,
          { programId: 'bank', amount: 300, date: '2026-12-20', ...promo },
          ctx
        )
      ),
    removePromo: () =>
      ledger.run(compileRemovePromo(ledger.context(), ledger.promo().id, ctx)),
    promo: () => graph.bonusPlan(ledger.data).items.find(item => item.promo)!,
    patch: (id: string, change: object) => {
      ledger.data = {
        ...ledger.data,
        transaction: {
          ...ledger.data.transaction,
          [id]: { ...ledger.data.transaction[id], ...change },
        },
      }
    },
    income: () =>
      Object.values(ledger.data.transaction).filter(
        tr => tr.incomeAccount === 'bonus' && !tr.deleted
      ),
  }
  ledger.rules(rules)
  return ledger
}

describe('bonus accruals', () => {
  it('creates one tagged income and does not repeat it', () => {
    const ledger = makeLedger()
    expect(ledger.item()).toMatchObject({ status: 'create', amount: 50 })
    ledger.accrue()
    expect(ledger.income()).toMatchObject([
      {
        income: 50,
        outcome: 0,
        date: '2026-12-10',
        tag: ['cash'],
        payee: 'Рынок',
        comment: '5% · Еда',
      },
    ])
    expect(ledger.item().status).toBe('posted')
    ledger.accrue()
    expect(ledger.income()).toHaveLength(1)
  })

  it('names the edited place and forgets a cleared one', () => {
    const ledger = makeLedger()
    ledger.data = {
      ...ledger.data,
      merchant: { mts: makeMerchant({ id: 'mts', title: 'МТС' }) },
    }
    const originalPayee = 'MTS. MOSCOW RUS'
    ledger.patch('food', { originalPayee, payee: originalPayee })
    expect(ledger.item().title).toBe(originalPayee)
    ledger.patch('food', { merchant: 'mts', payee: 'МТС' })
    expect(ledger.item().title).toBe('МТС')
    ledger.patch('food', { merchant: null, payee: null })
    expect(ledger.item().title).toBe('')
  })

  it('names a transfer purchase after the account that receives it', () => {
    const ledger = makeLedger()
    ledger.data = {
      ...ledger.data,
      account: {
        ...ledger.data.account,
        sim: makeAccount({ id: 'sim', title: 'МТС - Сим-карта' }),
      },
    }
    ledger.patch('food', {
      income: 1000,
      incomeAccount: 'sim',
      payee: null,
      originalPayee: 'MTS. MOSCOW RUS',
      comment: '[MCC 5411]',
    })
    expect(ledger.item()).toMatchObject({
      title: 'МТС - Сим-карта',
      amount: 50,
    })
  })

  it('updates the same income when the purchase changes', () => {
    const ledger = makeLedger()
    ledger.accrue()
    const [{ id }] = ledger.income()
    ledger.patch('food', { outcome: 2000, date: '2026-12-11' })
    expect(ledger.item()).toMatchObject({ status: 'update', amount: 100 })
    ledger.accrue()
    expect(ledger.income()).toMatchObject([
      { id, income: 100, date: '2026-12-11' },
    ])
    expect(ledger.item().status).toBe('posted')
  })

  it('offers to cancel an accrual whose purchase was deleted', () => {
    const ledger = makeLedger()
    ledger.accrue()
    ledger.patch('food', { deleted: true })
    expect(ledger.item().status).toBe('cancel')
    ledger.accrue()
    expect(ledger.income()).toEqual([])
    expect(graph.bonusPlan(ledger.data).items).toEqual([])
  })

  it('asks for review when the purchase stops matching the program', () => {
    const ledger = makeLedger()
    ledger.accrue()
    ledger.rules([
      {
        type: 'bonuses.patchProgram',
        programId: 'bank',
        set: { start: '2026-12-15' },
      },
    ])
    expect(ledger.item()).toMatchObject({
      status: 'review',
      review: 'notEligible',
    })
    ledger.accrue()
    expect(ledger.income()).toHaveLength(1)
  })

  it('never overwrites an income edited elsewhere', () => {
    const ledger = makeLedger()
    ledger.accrue()
    ledger.patch(ledger.income()[0].id, { income: 45 })
    expect(ledger.item()).toMatchObject({ status: 'review', review: 'edited' })
    ledger.accrue()
    expect(ledger.income()[0].income).toBe(45)

    ledger.resolve('keep')
    expect(ledger.item()).toMatchObject({ status: 'posted', override: 45 })
    ledger.edit({ override: null })
    ledger.accrue()
    expect(ledger.income()).toMatchObject([{ income: 50 }])
  })

  it.each([
    ['keep', 'none', 0],
    ['recalculate', 'create', 50],
  ] as const)(
    'lets a person %s a deleted accrual',
    (decision, status, amount) => {
      const ledger = makeLedger()
      ledger.accrue()
      ledger.patch(ledger.income()[0].id, { deleted: true })
      expect(ledger.item().review).toBe('deleted')
      ledger.accrue()
      expect(ledger.income()).toEqual([])
      ledger.resolve(decision)
      expect(ledger.item()).toMatchObject({ status, amount })
    }
  )

  it('links an existing equal income instead of adding a duplicate', () => {
    const ledger = makeLedger()
    ledger.patch('old', {
      ...makeTransaction({
        id: 'old',
        date: '2026-12-10',
        income: 50,
        incomeAccount: 'bonus',
        outcomeAccount: 'bonus',
      }),
    })
    expect(ledger.item().status).toBe('link')
    ledger.accrue()
    expect(ledger.income()).toHaveLength(1)
    expect(ledger.item()).toMatchObject({
      status: 'posted',
      entry: { posting: { id: 'old' } },
    })
  })

  it('spends a limit on manual amounts before calculated ones', () => {
    const ledger = makeLedger()
    ledger.patch('late', {
      ...ledger.data.transaction.food,
      id: 'late',
      date: '2026-12-20',
    })
    ledger.rules([
      {
        type: 'bonuses.patchTerms',
        month,
        limits: { total: { program: 'bank', amount: 70 } },
      },
    ])
    const amounts = () =>
      graph.bonusPlan(ledger.data).items.map(item => item.amount)
    expect(amounts()).toEqual([50, 20])
    ledger.run(
      compileEditBonus(
        ledger.context(),
        'bank:late',
        { override: 60 },
        { now: () => 0, uuid: () => 'manual' }
      )
    )
    expect(amounts()).toEqual([10, 60])
  })

  it('reports a missing rate or MCC instead of a silent zero', () => {
    const ledger = makeLedger()
    ledger.patch('food', { date: '2027-01-01' })
    expect(ledger.item()).toMatchObject({
      status: 'blocked',
      reason: 'noRates',
    })
    ledger.patch('food', { date: '2026-12-10', mcc: null })
    expect(ledger.item()).toMatchObject({ status: 'blocked', reason: 'noMcc' })
  })
})

// The ID of a part can sort on either side of the ID of its source.
describe.each(['a-part', 'z-part'])('a purchase split into %s', partId => {
  const split = (ledger: ReturnType<typeof makeLedger>) => {
    const before = ledger.context()
    const patch = compileSplitTransaction(
      ledger.data,
      'food',
      [{ amount: 330 }, { amount: 670 }],
      { ...ledger.ctx, uuid: () => partId }
    )
    ledger.run({ operations: entityOperations(ledger.data, patch) })
    ledger.run(compileSettleBonuses(ledger.context(), before, ledger.ctx))
  }
  const settle = (ledger: ReturnType<typeof makeLedger>) =>
    ledger.run(compileSettleBonuses(ledger.context(), null, ledger.ctx))
  const items = (ledger: ReturnType<typeof makeLedger>) =>
    graph.bonusPlan(ledger.data).items

  it('keeps one accrual with the bonus of the whole purchase', () => {
    const ledger = makeLedger()
    ledger.accrue()
    const accrual = ledger.income()
    split(ledger)
    settle(ledger)
    expect(items(ledger)).toMatchObject([
      { status: 'posted', amount: 50, spent: 1000 },
    ])
    expect(items(ledger)[0].transactionIds).toEqual(['food', partId].sort())
    expect(ledger.income()).toEqual(accrual)
  })

  it('keeps an amount entered by a person', () => {
    const ledger = makeLedger()
    ledger.edit({ override: 77 })
    ledger.accrue()
    const accrual = ledger.income()
    split(ledger)
    settle(ledger)
    expect(items(ledger)).toMatchObject([{ status: 'posted', override: 77 }])
    expect(ledger.income()).toEqual(accrual)
  })

  it('finds the accrual by its ID when the entry is lost', () => {
    const ledger = makeLedger()
    const { reminder } = ledger.data
    ledger.accrue()
    const [{ id }] = ledger.income()
    // Another device replaced the entries, and the amount has changed since.
    ledger.data = { ...ledger.data, reminder }
    ledger.patch(id, { income: 45 })
    split(ledger)
    settle(ledger)
    expect(ledger.income()).toMatchObject([{ id, income: 50 }])
    expect(items(ledger)).toMatchObject([{ status: 'posted' }])
  })

  it('accrues once when the purchase had no accrual yet', () => {
    const ledger = makeLedger()
    split(ledger)
    settle(ledger)
    expect(ledger.income()).toMatchObject([{ income: 50 }])
  })

  it('leaves an older bonus without an accrual to a person', () => {
    const ledger = makeLedger()
    ledger.rules([
      {
        type: 'bonuses.patchTerms',
        month: '2026-11',
        rates: { food: { program: 'bank', category: 'food', rate: 0.05 } },
        limits: {},
      },
    ])
    ledger.patch('food', { date: '2026-11-10' })
    ledger.edit({ skipLimit: true })
    split(ledger)
    expect(ledger.income()).toEqual([])
    expect(items(ledger)).toMatchObject([{ status: 'create', amount: 50 }])
  })
})

describe('manual programs', () => {
  function makeStoreLedger() {
    const ledger = makeLedger()
    ledger.rules([
      { type: 'bonuses.removeProgram', programId: 'bank' },
      {
        type: 'bonuses.patchProgram',
        programId: 'store',
        set: {
          name: 'Клуб',
          payout: 'bonus',
          accounts: [],
          manual: { merchants: ['Пятёрочка'] },
          unitRate: 0.1,
          unit: 'баллы',
          rounding,
        },
        categories: {},
        exceptions: {},
      },
    ])
    // Neither the card nor the MCC matters, and other places are left out.
    ledger.patch('food', { payee: 'ПЯТЕРОЧКА', mcc: null })
    ledger.patch('other', {
      ...ledger.data.transaction.food,
      id: 'other',
      payee: 'Рынок',
    })
    return ledger
  }

  it('waits for an amount and accrues it in rubles', () => {
    const ledger = makeStoreLedger()
    expect(graph.bonusPlan(ledger.data).items).toHaveLength(1)
    expect(ledger.item()).toMatchObject({
      status: 'awaiting',
      reason: 'manual',
    })
    ledger.accrue()
    expect(ledger.income()).toEqual([])

    ledger.edit({ override: 120.5 })
    expect(ledger.item().status).toBe('create')
    ledger.accrue()
    expect(ledger.income()).toMatchObject([{ income: 12.05 }])
    expect(ledger.item()).toMatchObject({ status: 'posted', amount: 120.5 })

    ledger.edit({ override: 200 })
    ledger.accrue()
    expect(ledger.income()).toMatchObject([{ income: 20 }])
    expect(ledger.item().status).toBe('posted')
  })

  it('treats zero as nothing earned', () => {
    const ledger = makeStoreLedger()
    ledger.edit({ override: 0 })
    expect(ledger.item().status).toBe('none')
  })

  it('turns an income edited elsewhere back into points', () => {
    const ledger = makeStoreLedger()
    ledger.edit({ override: 120 })
    ledger.accrue()
    ledger.patch(ledger.income()[0].id, { income: 15.3 })
    expect(ledger.item().review).toBe('edited')
    ledger.resolve('keep')
    expect(ledger.item()).toMatchObject({ status: 'posted', override: 153 })
  })

  it('links an income of the same value in rubles', () => {
    const ledger = makeStoreLedger()
    ledger.patch(
      'old',
      makeTransaction({
        id: 'old',
        date: '2026-12-10',
        income: 12,
        incomeAccount: 'bonus',
        outcomeAccount: 'bonus',
      })
    )
    ledger.edit({ override: 120 })
    expect(ledger.item()).toMatchObject({
      status: 'link',
      posting: { id: 'old' },
    })
  })

  it('stays out of the card comparison', () => {
    const { plan, programs } = makeStoreLedger().context()
    expect(
      quoteBonuses(
        plan,
        { programs, terms: {} },
        { date: '2026-12-10', names: ['Пятёрочка'], spent: 100 }
      )
    ).toEqual([])
  })
})

describe('offer points', () => {
  const makeOffer = (
    promo: Partial<Parameters<typeof compileSavePromo>[2]> = {}
  ) => {
    const ledger = makeLedger()
    ledger.savePromo(null, promo)
    return ledger
  }

  it('accrues points without a purchase', () => {
    const ledger = makeOffer({ name: 'Подписка' })
    expect(ledger.promo()).toMatchObject({
      status: 'create',
      amount: 300,
      transactionIds: [],
    })
    ledger.accrue()
    expect(ledger.income()).toContainEqual(
      expect.objectContaining({
        income: 300,
        date: '2026-12-20',
        payee: null,
        comment: 'Подписка',
      })
    )
    expect(ledger.promo().status).toBe('posted')
  })

  it('adds up with the usual bonus of a linked purchase', () => {
    const ledger = makeOffer({ transactionId: 'food' })
    ledger.savePromo(null, { transactionId: 'food', amount: 40 })
    const { byTransaction } = ledger.context().plan
    expect(byTransaction.food.map(item => item.amount).sort()).toEqual([
      300, 40, 50,
    ])
    ledger.accrue()
    expect(ledger.income().map(tr => tr.payee)).toEqual([
      'Рынок',
      'Рынок',
      'Рынок',
    ])
  })

  it('does not use up limits', () => {
    const ledger = makeOffer({ transactionId: 'food' })
    ledger.rules([
      {
        type: 'bonuses.patchTerms',
        month,
        limits: { all: { program: 'bank', amount: 60 } },
      },
    ])
    expect(ledger.item()).toMatchObject({ amount: 50, cut: 0 })
    expect(ledger.context().plan.limits[0].remaining).toBe(10)
  })

  it('stays when its purchase is deleted', () => {
    const ledger = makeOffer({ transactionId: 'food' })
    ledger.patch('food', { deleted: true })
    expect(ledger.promo()).toMatchObject({ status: 'create', amount: 300 })
  })

  it('updates the same income after an edit, even in another month', () => {
    const ledger = makeOffer()
    ledger.accrue()
    ledger.savePromo(ledger.promo().id, { amount: 350, date: '2027-01-05' })
    expect(ledger.promo()).toMatchObject({
      status: 'update',
      month: '2027-01',
    })
    ledger.accrue()
    expect(ledger.income()).toHaveLength(2)
    expect(ledger.income()).toContainEqual(
      expect.objectContaining({ income: 350, date: '2027-01-05' })
    )
    expect(ledger.promo().status).toBe('posted')
  })

  it('keeps an amount and date edited elsewhere', () => {
    const ledger = makeOffer()
    ledger.accrue()
    const { id } = ledger.promo().posting!
    ledger.patch(id, { income: 280, date: '2026-12-22' })
    ledger.run(
      compileResolveBonus(ledger.context(), ledger.promo().id, 'keep', {
        now: () => 0,
        uuid: () => '',
      })
    )
    expect(ledger.promo()).toMatchObject({
      status: 'posted',
      amount: 280,
      date: '2026-12-22',
    })
  })

  it('is removed together with its income', () => {
    const ledger = makeOffer()
    ledger.accrue()
    ledger.removePromo()
    expect(ledger.promo()).toBeUndefined()
    expect(ledger.income()).toMatchObject([{ income: 50 }])
  })

  it('leaves an income that was only offered for linking', () => {
    const ledger = makeOffer({ date: '2026-12-10', amount: 300 })
    ledger.accrue()
    const { id } = ledger.promo().posting!
    ledger.removePromo()
    ledger.patch(id, { deleted: false })
    ledger.savePromo(null, { date: '2026-12-10' })
    expect(ledger.promo().status).toBe('link')
    ledger.removePromo()
    expect(ledger.data.transaction[id].deleted).toBe(false)
  })

  it('counts an unexplained income without adding another one', () => {
    const ledger = makeLedger()
    ledger.accrue()
    const [food] = ledger.income()
    ledger.data = {
      ...ledger.data,
      transaction: {
        ...ledger.data.transaction,
        gift: { ...food, id: 'gift', income: 100, date: '2026-12-19' },
      },
    }
    expect(ledger.context().plan.unmatched).toMatchObject([
      { programId: 'bank', amount: 100, month },
    ])
    ledger.run(
      compileAdoptIncome(ledger.context(), 'gift', {
        now: () => 0,
        uuid: () => 'adopted',
      })
    )
    expect(ledger.context().plan.unmatched).toEqual([])
    expect(ledger.promo()).toMatchObject({
      status: 'posted',
      amount: 100,
      date: '2026-12-19',
      promo: { name: 'Рынок' },
    })
    expect(ledger.income()).toHaveLength(2)
  })

  it('does not report income offered for linking or before the start', () => {
    const ledger = makeOffer()
    ledger.accrue()
    const { id } = ledger.promo().posting!
    ledger.removePromo()
    ledger.patch(id, { deleted: false })
    expect(ledger.context().plan.unmatched).toHaveLength(1)
    ledger.savePromo(null, {})
    expect(ledger.promo().status).toBe('link')
    expect(ledger.context().plan.unmatched).toEqual([])
    ledger.removePromo()
    ledger.rules([
      {
        type: 'bonuses.patchProgram',
        programId: 'bank',
        set: { start: '2027-01-01' },
      },
    ])
    expect(ledger.context().plan.unmatched).toEqual([])
  })

  it('survives a rules file next to the bonus of the same purchase', () => {
    const ledger = makeOffer({ transactionId: 'food' })
    const read = () => ({
      programs: graph.bonusPrograms(ledger.data),
      terms: graph.bonusTerms(ledger.data),
      entries: graph.bonusEntries(ledger.data),
    })
    const bundle = toBonusBundle(read())
    const { id } = ledger.promo()
    ledger.removePromo()
    ledger.accrue()
    ledger.rules(getBundleIntents(bundle, read()))
    expect(ledger.promo()).toMatchObject({ id, amount: 300 })
    // A file cannot detach an accrual made since.
    ledger.accrue()
    ledger.rules(getBundleIntents(bundle, read()))
    expect(ledger.promo().status).toBe('posted')
  })
})

describe('purchase MCC', () => {
  const setMcc = (
    purchase: object,
    mcc: number,
    scope: 'place' | 'purchase' = 'place'
  ) => {
    const ledger = makeLedger()
    ledger.data = {
      ...ledger.data,
      merchant: { shop: makeMerchant({ id: 'shop', title: 'Рынок' }) },
    }
    ledger.patch('food', purchase)
    ledger.run(
      compileSetPurchaseMcc(
        ledger.context(),
        ledger.item().id,
        mcc,
        scope,
        ledger.ctx
      )
    )
    return {
      mcc: ledger.item().mcc,
      comment: ledger.data.transaction.food.comment,
      merchantMcc: ledger.data.merchant.shop.mcc ?? null,
    }
  }

  it.each([null, -1])(
    'is kept by the merchant when the own code is %s',
    own => {
      const purchase = { merchant: 'shop', mcc: own, comment: null }
      expect(setMcc(purchase, 4900)).toEqual({
        mcc: 4900,
        comment: null,
        merchantMcc: 4900,
      })
    }
  )

  it.each([
    [
      'an own code',
      { merchant: 'shop', mcc: 5411, comment: null },
      '[MCC 4900]',
    ],
    [
      'a code in the comment',
      { merchant: 'shop', mcc: null, comment: 'ЖКУ [MCC 5411]' },
      'ЖКУ [MCC 4900]',
    ],
  ])('also overrides %s in the comment', (_, purchase, comment) => {
    expect(setMcc(purchase, 4900)).toEqual({
      mcc: 4900,
      comment,
      merchantMcc: 4900,
    })
  })

  it('stays with one purchase on request', () => {
    const purchase = { merchant: 'shop', mcc: null, comment: 'ЖКУ' }
    expect(setMcc(purchase, 4900, 'purchase')).toEqual({
      mcc: 4900,
      comment: 'ЖКУ [MCC 4900]',
      merchantMcc: null,
    })
  })

  it('goes to the comment when the purchase names no place', () => {
    const purchase = { payee: null, mcc: null, comment: null }
    expect(setMcc(purchase, 4900)).toEqual({
      mcc: 4900,
      comment: '[MCC 4900]',
      merchantMcc: null,
    })
  })

  it('creates a place named in plain text and serves its purchases', () => {
    const ledger = makeLedger()
    ledger.patch('food', { payee: 'HOSTSHOP', mcc: 5411 })
    ledger.data.transaction.next = makeTransaction({
      ...ledger.data.transaction.food,
      id: 'next',
      date: '2026-12-11',
      payee: 'Hostshop',
      mcc: null,
    })
    const mccs = () =>
      graph.bonusPlan(ledger.data).items.map(item => item.mcc ?? null)
    ledger.data = {
      ...ledger.data,
      transaction: { ...ledger.data.transaction },
    }
    expect(mccs()).toEqual([5411, null])
    const save = (mcc: number) =>
      ledger.run(
        compileSetPurchaseMcc(
          ledger.context(),
          ledger.item().id,
          mcc,
          'place',
          ledger.ctx
        )
      )
    // The code of the bank is right, so only the place has to learn it.
    save(5411)
    expect(ledger.data.transaction.food.comment).toBeNull()
    expect(mccs()).toEqual([5411, 5411])
    save(4900)
    expect(Object.values(ledger.data.merchant)).toMatchObject([
      { title: 'HOSTSHOP', mcc: 4900 },
    ])
    expect(mccs()).toEqual([4900, 4900])
  })
})

describe('an MCC in both a category and the exceptions', () => {
  const exclude = (exception: object, foodRate = true) => {
    const ledger = makeLedger()
    ledger.rules([
      {
        type: 'bonuses.patchProgram',
        programId: 'bank',
        exceptions: { x: { name: '', mcc: [], merchants: [], ...exception } },
      },
      ...(foodRate
        ? []
        : [
            {
              type: 'bonuses.patchTerms',
              month,
              rates: { food: null },
            } as const,
          ]),
    ])
    return ledger.item()
  }

  it('earns the category rate', () => {
    expect(exclude({ mcc: [[5411, 5411]] })).toMatchObject({
      reason: 'category',
      amount: 50,
    })
  })

  it('stays excluded while the category has no rate', () => {
    expect(exclude({ mcc: [[5411, 5411]] }, false)).toMatchObject({
      reason: 'exception',
      amount: 0,
    })
  })

  it('stays excluded when the exception names the place', () => {
    expect(exclude({ merchants: ['Рынок'] })).toMatchObject({
      reason: 'exception',
      amount: 0,
    })
  })
})

describe('bonus documents', () => {
  it('keeps independent edits made against an older snapshot', () => {
    const ledger = makeLedger()
    const ctx = { now: () => 0, uuid: () => 'unused' }
    const patch = (id: string) =>
      prepareZerro(
        before,
        [
          {
            type: 'bonuses.patchProgram',
            programId: 'bank',
            categories: { [id]: { name: id, mcc: [], merchants: [] } },
          },
        ],
        ctx
      )
    const before = ledger.data
    const first = patch('phone')
    const second = patch('laptop')
    ledger.run(first)
    ledger.run(second)
    expect(
      Object.keys(graph.bonusPrograms(ledger.data).bank.categories).sort()
    ).toEqual(['all', 'food', 'laptop', 'phone'])
  })

  it('stores each program separately and removes only the requested one', () => {
    const ledger = makeLedger()
    ledger.rules([{ ...rules[0], programId: 'other' } as TBonusIntent])
    expect(Object.keys(graph.bonusPrograms(ledger.data)).sort()).toEqual([
      'bank',
      'other',
    ])
    ledger.rules([{ type: 'bonuses.removeProgram', programId: 'bank' }])
    expect(Object.keys(graph.bonusPrograms(ledger.data))).toEqual(['other'])
  })

  it('skips an unreadable document and keeps the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ledger = makeLedger()
    ledger.data = {
      ...ledger.data,
      reminder: {
        ...ledger.data.reminder,
        bad: makeReminder({
          id: 'bad',
          comment: '{"type":"bonusProgram","key":"bad","payload":{"name":1}}',
        }),
      },
    }
    expect(Object.keys(graph.bonusPrograms(ledger.data))).toEqual(['bank'])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('automatic accruals', () => {
  const settle = (ledger: ReturnType<typeof makeLedger>) =>
    ledger.run(
      compileSettleBonuses(ledger.context(), null, {
        now: () => 1_900_000_000_000,
        uuid: () => 'random',
      })
    )

  it('gives one purchase the same accrual on two devices', () => {
    const phone = makeLedger()
    const laptop = makeLedger()
    settle(phone)
    settle(laptop)
    expect(phone.income()).toHaveLength(1)
    expect(phone.income()[0].id).toBe(laptop.income()[0].id)
  })

  it('finds its accrual again when another device overwrote the entry', () => {
    const ledger = makeLedger()
    settle(ledger)
    const [{ id }] = ledger.income()
    const { reminder } = makeLedger().data
    ledger.data = { ...ledger.data, reminder }
    ledger.patch('food', { outcome: 2000 })
    expect(graph.bonusPlan(ledger.data).unmatched).toEqual([])
    settle(ledger)
    expect(ledger.income()).toMatchObject([{ id, income: 100 }])
    expect(ledger.item().status).toBe('posted')
  })

  it('uses a new ID after a deletion, which Zenmoney cannot undo', () => {
    const ledger = makeLedger()
    settle(ledger)
    const [{ id }] = ledger.income()
    ledger.edit({ override: 0 })
    settle(ledger)
    expect(ledger.income()).toEqual([])
    ledger.edit({ override: null })
    settle(ledger)
    expect(ledger.income()).toMatchObject([{ income: 50 }])
    expect(ledger.income()[0].id).not.toBe(id)
  })

  it('leaves older purchases and edited accruals to a person', () => {
    const ledger = makeLedger()
    settle(ledger)
    ledger.patch(ledger.income()[0].id, { income: 45 })
    settle(ledger)
    expect(ledger.item().review).toBe('edited')

    const old = makeLedger()
    old.patch('food', { date: '2026-11-10' })
    old.rules([
      {
        type: 'bonuses.patchTerms',
        month: '2026-11',
        rates: { all: { program: 'bank', category: 'all', rate: 0.01 } },
      },
    ])
    expect(isBacklog(old.item())).toBe(true)
    settle(old)
    expect(old.income()).toEqual([])
  })

  it('skips a program whose bonus account is gone', () => {
    const ledger = makeLedger()
    const { bonus: _gone, ...account } = ledger.data.account
    ledger.data = { ...ledger.data, account }
    settle(ledger)
    expect(ledger.income()).toEqual([])
  })
})

describe('spending threshold', () => {
  const january = createProjectionGraph({
    now: () => new Date('2027-01-05T12:00:00').getTime(),
    uuid: () => '',
  })
  const setThreshold = (amount: number | null): TBonusIntent => ({
    type: 'bonuses.patchTerms',
    month,
    thresholds: { bank: amount },
  })

  function makeThresholdLedger(amount = 1500) {
    const ledger = makeLedger()
    ledger.rules([setThreshold(amount)])
    ledger.data = {
      ...ledger.data,
      tag: {
        ...ledger.data.tag,
        fee: makeTag({ id: 'fee', title: 'Комиссия' }),
        refund: makeTag({ id: 'refund', title: 'Возврат: Еда' }),
        food: makeTag({ id: 'food', title: 'Еда', showOutcome: true }),
        salary: makeTag({ id: 'salary', title: 'Доход', showIncome: true }),
      },
    }
    const add = (id: string, patch: object) => {
      ledger.data = {
        ...ledger.data,
        transaction: {
          ...ledger.data.transaction,
          [id]: makeTransaction({
            id,
            date: '2026-12-12',
            outcomeAccount: 'card',
            incomeAccount: 'card',
            outcomeInstrument: 2,
            incomeInstrument: 2,
            mcc: 5411,
            ...patch,
          }),
        },
      }
    }
    const context = (now = january) => ({
      data: ledger.data,
      plan: now.bonusPlan(ledger.data),
      programs: now.bonusPrograms(ledger.data),
    })
    return {
      ledger,
      add,
      context,
      state: () => january.bonusPlan(ledger.data).thresholds[0],
      burn: () => january.bonusPlan(ledger.data).items.find(i => i.burn),
      settle: (now = january) =>
        ledger.run(compileSettleBonuses(context(now), null, ledger.ctx)),
      resolve: (decision: 'keep' | 'recalculate') =>
        ledger.run(
          compileResolveBonus(
            context(),
            'bank:burn:2026-12',
            decision,
            ledger.ctx
          )
        ),
      expenses: () =>
        Object.values(ledger.data.transaction).filter(
          tr => tr.outcomeAccount === 'bonus' && tr.outcome > 0 && !tr.deleted
        ),
    }
  }

  it('counts purchases with an MCC outside exceptions, less refunds', () => {
    const { ledger, add, state } = makeThresholdLedger()
    ledger.rules([
      {
        type: 'bonuses.patchProgram',
        programId: 'bank',
        exceptions: {
          cash: { name: 'Наличные', mcc: [[6011, 6011]], merchants: [] },
        },
      },
    ])
    add('noMcc', { outcome: 10, mcc: null })
    add('excepted', { outcome: 20, mcc: 6011 })
    add('other', { outcome: 40, mcc: 5999 })
    add('november', { outcome: 80, date: '2026-11-30' })
    expect(state()).toMatchObject({ amount: 1500, spent: 1040 })

    add('refund', { income: 100, tag: ['refund'] })
    add('byCategory', { income: 200, tag: ['food'] })
    expect(state().spent).toBe(740)
    add('refundNoMcc', { income: 1, tag: ['refund'], mcc: null })
    add('refundExcepted', { income: 2, tag: ['refund'], mcc: 6011 })
    add('salary', { income: 4, tag: ['salary'] })
    add('untagged', { income: 8 })
    add('later', { income: 16, tag: ['refund'], date: '2027-01-02' })
    expect(state().spent).toBe(740)
    ledger.patch('food', { outcome: 900 })
    expect(state().spent).toBe(640)
  })

  it('accrues at once and burns only after the month is over', () => {
    const { ledger, settle, expenses } = makeThresholdLedger()
    ledger.savePromo(null, {})
    const december = createProjectionGraph({
      now: () => new Date('2026-12-31T12:00:00').getTime(),
      uuid: () => '',
    })
    settle(december)
    expect(ledger.income()).toHaveLength(2)
    expect(expenses()).toEqual([])
    settle()
    // The offer of 300 stays.
    expect(expenses()).toMatchObject([
      {
        outcome: 50,
        income: 0,
        incomeAccount: 'bonus',
        date: '2027-01-01',
        tag: ['fee'],
        comment: 'Сгорание кешбэка',
      },
    ])
    settle()
    expect(expenses()).toHaveLength(1)
  })

  it('accrues and burns a late month in one step', () => {
    const { ledger, settle, burn, expenses } = makeThresholdLedger()
    settle()
    expect(ledger.income()).toMatchObject([{ income: 50 }, { outcome: 50 }])
    expect(expenses()).toMatchObject([{ outcome: 50 }])
    expect(burn()).toMatchObject({ amount: -50, status: 'posted' })
  })

  it('burns a bonus entered by a person', () => {
    const { ledger, settle, expenses } = makeThresholdLedger()
    ledger.edit({ override: 70 })
    settle()
    expect(expenses()).toMatchObject([{ outcome: 70 }])
  })

  it('follows late purchases and disappears at the threshold', () => {
    const { add, settle, expenses } = makeThresholdLedger()
    settle()
    const [{ id }] = expenses()
    add('late', { outcome: 200 })
    settle()
    expect(expenses()).toMatchObject([{ id, outcome: 60 }])
    add('last', { outcome: 300 })
    settle()
    expect(expenses()).toEqual([])
    // A refund found later makes a new record: a deleted ID stays unusable.
    add('refund', { income: 300, tag: ['refund'] })
    settle()
    expect(expenses()).toMatchObject([{ outcome: 75 }])
    expect(expenses()[0].id).not.toBe(id)
  })

  it('goes away together with the threshold', () => {
    const { ledger, settle, expenses } = makeThresholdLedger()
    settle()
    ledger.rules([setThreshold(null)])
    settle()
    expect(expenses()).toEqual([])
  })

  it('makes the same record on two devices and finds a lost entry', () => {
    const first = makeThresholdLedger()
    const second = makeThresholdLedger()
    first.settle()
    second.settle()
    const [posted] = first.expenses()
    expect(second.expenses()[0].id).toBe(posted.id)
    second.ledger.rules([
      {
        type: 'bonuses.patchEntries',
        month,
        entries: { 'bank:burn:2026-12': null },
      },
    ])
    expect(second.burn()?.status).toBe('link')
    second.settle()
    expect(second.expenses()).toHaveLength(1)
    expect(second.burn()?.status).toBe('posted')
  })

  it('asks about an expense that was edited or deleted', () => {
    const { ledger, settle, burn, resolve, expenses } = makeThresholdLedger()
    settle()
    const [{ id }] = expenses()
    ledger.patch(id, { outcome: 20 })
    settle()
    expect(burn()).toMatchObject({ status: 'review', review: 'edited' })
    resolve('keep')
    expect(burn()).toMatchObject({ status: 'posted', amount: -20 })
    ledger.patch(id, { outcome: 30 })
    resolve('recalculate')
    settle()
    expect(expenses()).toMatchObject([{ id, outcome: 20 }])

    ledger.patch(id, { deleted: true })
    settle()
    expect(burn()).toMatchObject({ review: 'deleted' })
    expect(expenses()).toEqual([])
    resolve('keep')
    settle()
    expect(expenses()).toEqual([])
    expect(burn()).toBeUndefined()
  })
})

describe('four digits as a comment', () => {
  const settle = (ledger: ReturnType<typeof makeLedger>) =>
    ledger.run(compileSettleBonuses(ledger.context(), null, ledger.ctx))
  const listed = (ledger: ReturnType<typeof makeLedger>) =>
    getBareMccs(ledger.data.transaction, ledger.context().programs).map(
      ({ transaction, mcc, likely }) => [transaction.id, mcc, likely]
    )

  it('count as a code only after a person confirms them', () => {
    const ledger = makeLedger()
    ledger.patch('food', { mcc: null, comment: '5411' })
    expect(ledger.item()).toMatchObject({ status: 'blocked', reason: 'noMcc' })
    expect(listed(ledger)).toEqual([['food', 5411, true]])

    ledger.run(compileConfirmBareMccs(ledger.data, ['food']))
    expect(ledger.data.transaction.food.comment).toBe('[MCC 5411]')
    expect(ledger.item()).toMatchObject({ amount: 50, mcc: 5411 })
    expect(listed(ledger)).toEqual([])
  })

  it('do not turn a year, a sum or a transfer into a code', () => {
    const ledger = makeLedger()
    ledger.patch('food', { comment: '2026' })
    expect(ledger.item().mcc).toBe(5411)
    expect(listed(ledger)).toEqual([['food', 2026, false]])
    ledger.patch('food', { outcome: 1500, comment: '1500' })
    expect(listed(ledger)).toEqual([['food', 1500, false]])
    ledger.patch('food', { incomeAccount: 'savings', income: 1500 })
    ledger.patch('food', { comment: '5000' })
    expect(ledger.item()).toBeUndefined()
    expect(listed(ledger)).toEqual([['food', 5000, false]])
  })

  it('keep an accrual made earlier until they are confirmed', () => {
    const ledger = makeLedger()
    ledger.patch('food', { mcc: 5812, comment: '[MCC 5411]' })
    settle(ledger)
    ledger.patch('food', { comment: '5411' })
    settle(ledger)
    expect(ledger.income()).toMatchObject([{ income: 50 }])
    ledger.run(compileConfirmBareMccs(ledger.data, ['food']))
    expect(ledger.item().status).toBe('posted')
  })
})

describe('parts of a purchase that were accrued apart', () => {
  function makeParts() {
    const ledger = makeLedger()
    ledger.data = {
      ...ledger.data,
      transaction: {
        ...ledger.data.transaction,
        part: { ...ledger.data.transaction.food, id: 'part', outcome: 300 },
      },
    }
    ledger.patch('food', { created: 5, comment: '[MCC 5812]' })
    ledger.patch('part', { created: 5 })
    return ledger
  }
  const settle = (ledger: ReturnType<typeof makeLedger>) =>
    ledger.run(compileSettleBonuses(ledger.context(), null, ledger.ctx))
  const join = (ledger: ReturnType<typeof makeLedger>) =>
    ledger.patch('food', { comment: null })
  const merge = (ledger: ReturnType<typeof makeLedger>) => {
    const { id } = ledger.item()
    ledger.run(compileMergeAccruals(ledger.context(), id, ledger.ctx))
    settle(ledger)
  }

  it('merge into one accrual of the whole sum', () => {
    const ledger = makeParts()
    settle(ledger)
    expect(ledger.income().map(tr => tr.income)).toEqual([10, 15])
    join(ledger)
    expect(ledger.item()).toMatchObject({ review: 'multiple', amount: 65 })
    merge(ledger)
    expect(ledger.income()).toMatchObject([{ income: 65 }])
    expect(ledger.item()).toMatchObject({ status: 'posted' })
    expect(ledger.item().review).toBeUndefined()
  })

  it('add up amounts entered by a person', () => {
    const ledger = makeParts()
    for (const id of ['bank:food', 'bank:part'])
      ledger.run(
        compileEditBonus(ledger.context(), id, { override: 20 }, ledger.ctx)
      )
    settle(ledger)
    join(ledger)
    merge(ledger)
    expect(ledger.income()).toMatchObject([{ income: 40 }])
  })

  it.each([0, 1])('follow a deletion of either accrual in Zenmoney', index => {
    const ledger = makeParts()
    settle(ledger)
    join(ledger)
    ledger.patch(ledger.income()[index].id, { deleted: true })
    expect(ledger.item().review).toBeUndefined()
    settle(ledger)
    expect(ledger.income()).toMatchObject([{ income: 65 }])
    settle(ledger)
    expect(ledger.income()).toHaveLength(1)
  })

  it('ask only once when both accruals were deleted', () => {
    const ledger = makeParts()
    settle(ledger)
    join(ledger)
    ledger.income().forEach(({ id }) => ledger.patch(id, { deleted: true }))
    expect(ledger.item().review).toBe('deleted')
  })
})
