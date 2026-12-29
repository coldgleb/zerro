import { describe, expect, it } from 'vitest'
import {
  makeAccount,
  makeStore,
  makeTag,
  makeTransaction,
} from '../../../../../support/testing/zenmoneyTestData'
import { applyPatch } from '../../model/applyPatch'
import {
  compileBulkEditTransactions,
  compileCombineToIncome,
  compileCombineToOutcome,
  compileDeleteTransactions,
  compileDeleteTransactionsPermanently,
  compileMergeTransactionsAsTransfer,
  compileRestoreTransaction,
  compileSplitTransaction,
} from './commands'
import { makeTransaction as makeCoreTransaction } from './factory'

describe('zenmoney transaction commands', () => {
  it('applies per-transaction categories, including clearing, without changing unspecified rows', () => {
    const source = makeStore({
      transaction: {
        first: makeTransaction({
          id: 'first',
          tag: ['food', 'trip'],
          comment: 'First',
        }),
        second: makeTransaction({ id: 'second', tag: ['food', 'work'] }),
        third: makeTransaction({ id: 'third', tag: ['other'] }),
      },
    })
    const patch = compileBulkEditTransactions(
      source.transaction,
      ['first', 'second', 'third'],
      {
        tagsById: { first: ['cafe', 'trip', 'cafe'], second: [] },
      }
    )
    const result = applyPatch(source, patch)
    expect(result.transaction.first.tag).toEqual(['cafe', 'trip'])
    expect(result.transaction.first.comment).toBe('First')
    expect(result.transaction.second.tag).toEqual([])
    expect(result.transaction.third.tag).toEqual(['other'])
    expect(source.transaction.first.tag).toEqual(['food', 'trip'])
  })

  it.each([
    { comment: undefined, expected: 'Lunch' },
    { comment: '', expected: '' },
    { comment: 'Edited $&', expected: 'Edited Lunch' },
  ])(
    'applies bulk comment $comment with omission semantics',
    ({ comment, expected }) => {
      const source = makeStore({
        transaction: { tr: makeTransaction({ id: 'tr', comment: 'Lunch' }) },
      })
      const patch = compileBulkEditTransactions(source.transaction, ['tr'], {
        comment,
      })
      expect(applyPatch(source, patch).transaction.tr.comment).toBe(expected)
      expect(source.transaction.tr.comment).toBe('Lunch')
    }
  )

  it('creates production transaction defaults through the transaction factory', () => {
    expect(
      makeCoreTransaction(
        {
          user: 1,
          date: '2026-02',
          incomeInstrument: 1,
          incomeAccount: 'cash',
          outcomeInstrument: 1,
          outcomeAccount: 'card',
        },
        {
          now: () => 1700000000000,
          uuid: () => 'tr-new',
        }
      )
    ).toEqual(
      makeTransaction({
        id: 'tr-new',
        changed: 1700000000000,
        created: 1700000000000,
        user: 1,
        date: '2026-02-01',
        incomeInstrument: 1,
        incomeAccount: 'cash',
        outcomeInstrument: 1,
        outcomeAccount: 'card',
        hold: false,
        viewed: true,
        opIncome: 0,
        opOutcome: 0,
      })
    )
  })

  it('preserves explicit writable falsy values in the transaction factory', () => {
    expect(
      makeCoreTransaction(
        {
          user: 1,
          date: '2026-02',
          incomeInstrument: 1,
          incomeAccount: 'cash',
          outcomeInstrument: 1,
          outcomeAccount: 'card',
          hold: null,
          comment: '',
          latitude: 0,
          longitude: 0,
          opIncome: null,
          opOutcome: null,
        },
        { now: () => 100, uuid: () => 'tr-new' }
      )
    ).toMatchObject({
      hold: null,
      comment: '',
      latitude: 0,
      longitude: 0,
      opIncome: null,
      opOutcome: null,
    })
  })

  it('soft-deletes transactions', () => {
    const data = makeStore({
      account: {
        card: makeAccount({ id: 'card', balance: 50 }),
      },
      transaction: {
        tr: makeTransaction({
          id: 'tr',
          deleted: false,
          outcome: 10,
          outcomeAccount: 'card',
          changed: 1,
        }),
      },
    })

    const patch = compileDeleteTransactions(data.transaction, 'tr')
    const next = applyPatch(data, patch)

    expect(patch.transaction?.[0]).toMatchObject({
      id: 'tr',
      deleted: true,
    })
    expect(next.transaction.tr.deleted).toBe(true)
    expect(patch.account).toBeUndefined()
    expect(next.account.card.balance).toBe(50)
    expect(data.transaction.tr.deleted).toBe(false)
  })

  it('permanently deletes transactions by zeroing visible amounts', () => {
    const data = makeStore({
      account: {
        cash: makeAccount({ id: 'cash', balance: 100 }),
        card: makeAccount({ id: 'card', balance: 50 }),
      },
      transaction: {
        tr: makeTransaction({ id: 'tr', income: 50, outcome: 10, changed: 1 }),
      },
    })

    const patch = compileDeleteTransactionsPermanently(data.transaction, 'tr')

    expect(patch.transaction?.[0]).toMatchObject({
      id: 'tr',
      income: 0.00001,
      outcome: 0.00001,
    })
    expect(patch.account).toBeUndefined()
  })

  it('restores transactions under a new id', () => {
    const data = makeStore({
      account: {
        card: makeAccount({ id: 'card', balance: 50 }),
      },
      transaction: {
        tr: makeTransaction({
          id: 'tr',
          deleted: true,
          outcome: 10,
          outcomeAccount: 'card',
          changed: 1,
        }),
      },
    })

    const patch = compileRestoreTransaction(data.transaction, 'tr', {
      now: () => 100,
      uuid: () => 'new-tr',
    })

    expect(patch.transaction?.[0]).toMatchObject({
      id: 'new-tr',
      deleted: false,
    })
    expect(patch.transaction?.[0]).not.toHaveProperty('changed')
    expect(patch.account).toBeUndefined()
  })

  it('replaces and normalizes tags while expanding comment placeholders', () => {
    const data = makeStore({
      transaction: {
        tr: makeTransaction({
          id: 'tr',
          tag: ['food', 'cash'],
          comment: 'Lunch',
          changed: 1,
        }),
      },
    })

    const patch = compileBulkEditTransactions(data.transaction, ['tr'], {
      tags: ['work', 'null', 'food', 'work'],
      comment: 'Team $&',
    })

    expect(patch.transaction?.[0]).toMatchObject({
      id: 'tr',
      tag: ['work', 'food'],
      comment: 'Team Lunch',
    })
  })

  it.each([
    {
      income: 0.02,
      outcome: 0.0201,
      field: 'outcome',
      combine: compileCombineToOutcome,
    },
    {
      income: 0.0201,
      outcome: 0.02,
      field: 'income',
      combine: compileCombineToIncome,
    },
  ])(
    'preserves a four-decimal $field when combining same-instrument postings',
    ({ income, outcome, field, combine }) => {
      const transactions = {
        income: makeTransaction({
          id: 'income',
          income,
          incomeAccount: 'card',
        }),
        outcome: makeTransaction({
          id: 'outcome',
          outcome,
          outcomeAccount: 'card',
        }),
      }
      const result = combine(transactions, ['income', 'outcome'])
      expect(result.transaction).toContainEqual({ id: field, [field]: 0.0001 })
    }
  )

  it('rejects a combination when the selected income and expense use different instruments', () => {
    const transactions = {
      income: makeTransaction({
        id: 'income',
        income: 0.01,
        incomeInstrument: 1,
      }),
      outcome: makeTransaction({
        id: 'outcome',
        outcome: 0.02,
        outcomeInstrument: 2,
      }),
    }
    expect(() =>
      compileCombineToOutcome(transactions, ['income', 'outcome'])
    ).toThrow(/single instrument/)
  })

  it('combines incomes into the outcome, deleting or transferring each', () => {
    const data = makeStore({
      transaction: {
        out: makeTransaction({
          id: 'out',
          income: 0,
          outcome: 100,
          outcomeInstrument: 1,
          outcomeAccount: 'card',
        }),
        inSame: makeTransaction({
          id: 'inSame',
          income: 30,
          incomeInstrument: 1,
          incomeAccount: 'card',
          outcome: 0,
        }),
        inOther: makeTransaction({
          id: 'inOther',
          income: 20,
          incomeInstrument: 1,
          incomeAccount: 'cash',
          outcome: 0,
        }),
      },
    })

    const patch = compileCombineToOutcome(data.transaction, [
      'out',
      'inSame',
      'inOther',
    ])
    const byId = Object.fromEntries(
      (patch.transaction ?? []).map(tr => [tr.id, tr])
    )

    expect(byId.inSame).toMatchObject({ deleted: true })
    expect(byId.inOther).toMatchObject({
      outcomeAccount: 'card',
      outcome: 20,
      outcomeInstrument: 1,
    })
    expect(byId.out).toMatchObject({ outcome: 50 })
  })

  it('combines outcomes into the income, deleting or transferring each', () => {
    const data = makeStore({
      transaction: {
        in: makeTransaction({
          id: 'in',
          income: 100,
          incomeInstrument: 1,
          incomeAccount: 'card',
          outcome: 0,
        }),
        outSame: makeTransaction({
          id: 'outSame',
          income: 0,
          outcome: 30,
          outcomeInstrument: 1,
          outcomeAccount: 'card',
        }),
        outOther: makeTransaction({
          id: 'outOther',
          income: 0,
          outcome: 20,
          outcomeInstrument: 1,
          outcomeAccount: 'cash',
        }),
      },
    })

    const patch = compileCombineToIncome(data.transaction, [
      'in',
      'outSame',
      'outOther',
    ])
    const byId = Object.fromEntries(
      (patch.transaction ?? []).map(tr => [tr.id, tr])
    )

    expect(byId.outSame).toMatchObject({ deleted: true })
    expect(byId.outOther).toMatchObject({
      incomeAccount: 'card',
      income: 20,
      incomeInstrument: 1,
    })
    expect(byId.in).toMatchObject({ income: 50 })
  })

  it('merges an income and outcome into a single transfer', () => {
    const data = makeStore({
      transaction: {
        out: makeTransaction({
          id: 'out',
          income: 0,
          outcome: 100,
          outcomeInstrument: 1,
          outcomeAccount: 'cash',
        }),
        in: makeTransaction({
          id: 'in',
          income: 100,
          incomeInstrument: 1,
          incomeAccount: 'card',
          outcome: 0,
        }),
      },
    })

    const patch = compileMergeTransactionsAsTransfer(data.transaction, [
      'out',
      'in',
    ])
    const byId = Object.fromEntries(
      (patch.transaction ?? []).map(tr => [tr.id, tr])
    )

    expect(byId.out).toMatchObject({ deleted: true })
    expect(byId.in).toMatchObject({
      outcome: 100,
      outcomeAccount: 'cash',
      outcomeInstrument: 1,
    })
  })

  it('rejects a transfer merge without one income and one outcome', () => {
    const data = makeStore({
      transaction: {
        out: makeTransaction({ id: 'out', income: 0, outcome: 100 }),
      },
    })

    expect(() =>
      compileMergeTransactionsAsTransfer(data.transaction, ['out'])
    ).toThrow('Transfer merge needs exactly one income and one outcome')
  })

  it('validates transaction existence', () => {
    expect(() =>
      compileDeleteTransactions(makeStore().transaction, 'missing')
    ).toThrow('Transaction not found')
  })
})

describe('splitting a transaction', () => {
  const splitStore = (
    source: Parameters<typeof makeTransaction>[0],
    parts: Parameters<typeof compileSplitTransaction>[2]
  ) => {
    const data = makeStore({
      account: {
        card: makeAccount({ id: 'card' }),
        cash: makeAccount({ id: 'cash' }),
        debt: makeAccount({ id: 'debt', type: 'debt' }),
      },
      tag: {
        food: makeTag({ id: 'food' }),
        home: makeTag({ id: 'home' }),
      },
      transaction: {
        tr: makeTransaction({
          id: 'tr',
          incomeAccount: 'card',
          outcomeAccount: 'card',
          ...source,
        }),
      },
    })
    let next = 0
    const { transaction } = compileSplitTransaction(data, 'tr', parts, {
      now: () => 5000,
      uuid: () => `part-${++next}`,
    })
    return transaction
  }

  it('keeps the bank link on the first part and copies the purchase to the others', () => {
    const shared = {
      created: 1000,
      date: '2026-12-10',
      payee: 'Shop',
      originalPayee: 'SHOP 42',
      merchant: 'shop',
      comment: '[MCC 5411]',
      mcc: 5411,
      latitude: 55.7,
      longitude: 37.6,
      viewed: false,
      incomeInstrument: 2,
      outcomeInstrument: 2,
    } as const
    const [first, second, ...rest] = splitStore(
      {
        ...shared,
        outcome: 500,
        tag: ['food'],
        hold: true,
        outcomeBankID: 'bank-1',
        incomeBankID: 'bank-2',
        qrCode: 'receipt',
        reminderMarker: 'marker',
      },
      [
        { amount: 300, tagIds: ['food'] },
        { amount: 200, tagIds: ['home'] },
      ]
    )
    expect(rest).toEqual([])
    expect(first).toEqual({
      id: 'tr',
      outcome: 300,
      tag: ['food'],
      opIncome: 0,
      opOutcome: 0,
    })
    expect(second).toMatchObject({
      ...shared,
      id: 'part-1',
      income: 0,
      outcome: 200,
      incomeAccount: 'card',
      outcomeAccount: 'card',
      tag: ['home'],
      hold: false,
      outcomeBankID: null,
      incomeBankID: null,
      qrCode: null,
      reminderMarker: null,
    })
  })

  it('splits an income', () => {
    expect(
      splitStore({ income: 2500 }, [{ amount: 2000 }, { amount: 500 }])
    ).toMatchObject([
      { id: 'tr', income: 2000, tag: null },
      { id: 'part-1', income: 500, outcome: 0, tag: null },
    ])
  })

  it('accepts three parts whose kopecks do not add up in binary', () => {
    const amounts = [0.1, 0.2, 0.0001]
    expect(
      splitStore(
        { outcome: 0.3001 },
        amounts.map(amount => ({ amount }))
      ).map(part => part.outcome)
    ).toEqual(amounts)
  })

  it('shares the amount in the purchase currency without a remainder', () => {
    const parts = splitStore(
      { outcome: 900, opOutcome: 10, opOutcomeInstrument: 3 },
      [{ amount: 300 }, { amount: 300 }, { amount: 300 }]
    )
    expect(parts.map(part => part.opOutcome)).toEqual([3.33, 3.33, 3.34])
    expect(parts[1]).toMatchObject({ opOutcomeInstrument: 3 })
  })

  it.each([
    ['one part', [100]],
    ['a smaller sum', [60, 39.99]],
    ['a larger sum', [60, 40.01]],
    ['a zero part', [100, 0]],
    ['a negative part', [110, -10]],
    ['an invalid number', [100, NaN]],
    ['too many decimals', [99.99999, 0.00001]],
  ])('rejects %s', (_, amounts) => {
    expect(() =>
      splitStore(
        { outcome: 100 },
        amounts.map(amount => ({ amount }))
      )
    ).toThrow()
  })

  it('rejects an unknown category', () => {
    expect(() =>
      splitStore({ outcome: 100 }, [
        { amount: 50, tagIds: ['missing'] },
        { amount: 50 },
      ])
    ).toThrow(/tag not found/)
  })

  it.each([
    ['a transfer', { income: 100, outcome: 100, incomeAccount: 'cash' }],
    ['a debt', { income: 100, outcome: 100, incomeAccount: 'debt' }],
    ['a deleted expense', { outcome: 100, deleted: true }],
  ])('rejects %s', (_, source) => {
    expect(() => splitStore(source, [{ amount: 50 }, { amount: 50 }])).toThrow(
      /Only an income or an expense/
    )
  })
})
