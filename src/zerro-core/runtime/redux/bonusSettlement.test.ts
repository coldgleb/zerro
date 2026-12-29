import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeStoryStore } from 'stories/fixtures/storyStore'
import { accrualsToCheck } from '@/6-shared/localFlag'
import { redoClientCommand, undoClientCommand } from '@/store/data'
import { core } from '@/zerro-core/redux'

const makeLedger = () => {
  const store = makeStoryStore('bonuses')
  const data = () => store.getState().data
  return {
    store,
    outbox: () => data().outbox,
    item: (id: string) =>
      core.bonuses.selectPlan(store.getState()).byId[`bank:${id}`],
    income: (payee: string) =>
      Object.values(data().current.transaction).filter(
        tr =>
          !tr.deleted &&
          tr.incomeAccount === 'points' &&
          tr.income > 0 &&
          tr.payee === payee
      ),
  }
}

beforeEach(() => {
  // The fixture lives in the current month.
  vi.useFakeTimers({ now: new Date('2026-12-15T12:00:00'), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  accrualsToCheck.set(false)
})

describe('bonuses of a user command', () => {
  it('accrues with the edit and undoes both in one step', () => {
    const { store, outbox, income, item } = makeLedger()
    store.dispatch(core.transactions.update({ id: 'Books', outcome: 900 }))
    expect(outbox()).toHaveLength(1)
    expect(outbox()[0].label?.verb).toBe('transaction-edited')
    expect(income('Books')).toMatchObject([{ income: 9 }])
    // Purchases that the user did not touch wait for a sync.
    expect(item('Market').status).toBe('create')
    expect(accrualsToCheck.get()).toBe(true)

    store.dispatch(undoClientCommand())
    expect(income('Books')).toEqual([])
    store.dispatch(redoClientCommand())
    expect(income('Books')).toHaveLength(1)
  })

  it('removes the accrual with its purchase', () => {
    const { store, outbox, income } = makeLedger()
    store.dispatch(core.transactions.update({ id: 'Books', outcome: 900 }))
    store.dispatch(core.transactions.remove(['Books']))
    expect(income('Books')).toEqual([])
    expect(outbox()).toHaveLength(2)
  })

  it('takes an accrual along when the purchase leaves the program', () => {
    const { store, income, item } = makeLedger()
    store.dispatch(core.transactions.update({ id: 'Books', outcome: 900 }))
    store.dispatch(
      core.transactions.update({
        id: 'Books',
        incomeAccount: 'N26 EUR',
        outcomeAccount: 'N26 EUR',
      })
    )
    expect(income('Books')).toEqual([])
    expect(item('Books')).toBeUndefined()
  })

  it('keeps entered points when a new time recreates the purchase', () => {
    const { store, income, item } = makeLedger()
    store.dispatch(core.bonuses.edit('bank:Books', { override: 33 }))
    const [{ id }] = income('Books')
    const copy = store.dispatch(
      core.transactions.recreate({
        id: 'Books',
        created: 1,
        income: 0,
        outcome: 700,
      })
    )
    expect(item(copy)).toMatchObject({ status: 'posted', override: 33 })
    expect(income('Books')).toMatchObject([{ id, income: 33 }])
  })

  it('splits a purchase in one step and keeps its accrual', () => {
    const { store, outbox, income, item } = makeLedger()
    store.dispatch(core.transactions.update({ id: 'Books', outcome: 900 }))
    const accrual = income('Books')
    const before = store.getState().data.current
    const parts = () =>
      Object.values(store.getState().data.current.transaction)
        .filter(tr => tr.payee === 'Books' && tr.outcome > 0)
        .map(tr => tr.outcome)

    store.dispatch(
      core.transactions.split('Books', [
        { amount: 599.9 },
        { amount: 200 },
        { amount: 100.1 },
      ])
    )
    expect(outbox()).toHaveLength(2)
    expect(outbox()[1].label).toEqual({
      verb: 'transaction-split',
      args: { id: 'Books' },
    })
    expect(parts().sort()).toEqual([100.1, 200, 599.9])
    expect(income('Books')).toEqual(accrual)
    expect(store.getState().data.current.account['HSBC USD'].balance).toBe(
      before.account['HSBC USD'].balance
    )

    store.dispatch(undoClientCommand())
    expect(parts()).toEqual([900])
    expect(item('Books')).toMatchObject({ status: 'posted', spent: 900 })
    store.dispatch(redoClientCommand())
    expect(parts()).toHaveLength(3)
  })

  it('does not split an accrual', () => {
    const { store, outbox } = makeLedger()
    const canSplit = (id: string) =>
      core.transactions.selectCanSplit(store.getState(), id)
    expect(canSplit('Books')).toBe(true)
    expect(canSplit('Gift')).toBe(true)
    expect(canSplit('posted')).toBe(false)
    expect(canSplit('edited')).toBe(false)
    expect(canSplit('Cashout')).toBe(false)
    expect(canSplit('missing')).toBe(false)
    expect(() =>
      store.dispatch(
        core.transactions.split('posted', [{ amount: 30 }, { amount: 30 }])
      )
    ).toThrow()
    expect(outbox()).toHaveLength(0)
  })

  it('does not accrue for unrelated edits', () => {
    const { store, income } = makeLedger()
    store.dispatch(
      core.transactions.update({ id: 'Books', comment: 'A present' })
    )
    expect(income('Books')).toEqual([])
  })
})

describe('bonuses after a sync', () => {
  it('accrues everything once and respects an undo', () => {
    const { store, outbox, income } = makeLedger()
    store.dispatch(core.bonuses.settle())
    expect(outbox()).toHaveLength(1)
    expect(outbox()[0].label?.verb).toBe('bonuses-accrued')
    expect(income('Books')).toHaveLength(1)
    store.dispatch(core.bonuses.settle())
    expect(outbox()).toHaveLength(1)

    store.dispatch(undoClientCommand())
    store.dispatch(core.bonuses.settle())
    expect(outbox()).toHaveLength(0)
  })
})

describe('a program with a new bonus account', () => {
  it('creates both in one step and accrues to the account', () => {
    const { store, outbox } = makeLedger()
    const account = () => store.getState().data.current.account.fresh
    const { status } = store.dispatch(
      core.bonuses.patchRules(
        [
          {
            type: 'bonuses.patchProgram',
            programId: 'second',
            set: {
              name: 'Second',
              payout: 'fresh',
              accounts: [],
              manual: { merchants: ['Kiosk'] },
              unit: '',
              unitRate: 1,
              rounding: { base: 'bonus', mode: 'down', step: 1 },
            },
            unset: [],
            categories: {},
            exceptions: {},
          },
        ],
        { id: 'fresh', title: 'Second', company: 4, startBalance: 150.5 }
      )
    )
    expect(status).toBe('applied')
    expect(outbox()).toHaveLength(1)
    const instrument = Object.values(
      store.getState().data.current.instrument
    ).find(({ shortTitle }) => shortTitle === 'RUB')
    expect(account()).toMatchObject({
      title: 'Second',
      company: 4,
      type: 'checking',
      instrument: instrument?.id,
      inBalance: false,
      startBalance: 150.5,
      balance: 150.5,
    })
    const item = core.bonuses
      .selectPlan(store.getState())
      .items.find(({ programId }) => programId === 'second')!
    store.dispatch(core.bonuses.edit(item.id, { override: 20 }))
    expect(account().balance).toBe(170.5)

    store.dispatch(undoClientCommand())
    store.dispatch(undoClientCommand())
    expect(account()).toBeUndefined()
    expect(core.bonuses.selectPrograms(store.getState()).second).toBeUndefined()
  })
})
