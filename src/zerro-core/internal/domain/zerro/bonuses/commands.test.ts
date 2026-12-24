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
import { prepareZerro } from '../operations/prepare'
import {
  compileAccrueBonuses,
  compileAdoptIncome,
  compileEditBonus,
  compileRemovePromo,
  compileResolveBonus,
  compileSavePromo,
  compileSetPurchaseMcc,
} from './commands'
import { quoteBonuses } from './plan'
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
      comment: '5411',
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
  const setMcc = (purchase: object, mcc: number) => {
    const ledger = makeLedger()
    ledger.data = {
      ...ledger.data,
      merchant: { shop: makeMerchant({ id: 'shop', title: 'Рынок' }) },
    }
    ledger.patch('food', purchase)
    ledger.run(compileSetPurchaseMcc(ledger.context(), ledger.item().id, mcc))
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
    ['no merchant', { mcc: null, comment: 'ЖКУ' }, 'ЖКУ [MCC 4900]'],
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
  ])('goes to the comment with %s', (_, purchase, comment) => {
    expect(setMcc(purchase, 4900)).toEqual({
      mcc: 4900,
      comment,
      merchantMcc: null,
    })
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
