import { describe, expect, it } from 'vitest'
import type { TOperation } from '../../../types'
import {
  makeAccount,
  makeMerchant,
  makeStore,
  makeTag,
  makeTransaction,
  makeUser,
  usdInstruments,
} from '../../../support/testing/zenmoneyTestData'
import { validateDataStore } from '../../domain/zenmoney/model/validateStore'
import type { TCommand } from '../materialization'
import { listOutboxChanges } from './commandChanges'
import { redoOutbox, replayOutbox } from './outbox'
import { planOutboxRevert, revertOutbox } from './outboxRevert'

const base = makeStore({
  instrument: usdInstruments,
  user: { 1: makeUser({ id: 1, parent: null, currency: 1, country: null }) },
  account: {
    cash: makeAccount({ id: 'cash' }),
    debt: makeAccount({ id: 'debt', type: 'debt' }),
  },
  tag: { a: makeTag({ id: 'a' }), b: makeTag({ id: 'b' }) },
  transaction: {
    t1: makeTransaction({
      id: 't1',
      incomeAccount: 'cash',
      outcomeAccount: 'cash',
      outcome: 10,
    }),
  },
})
let time = 0
const command = (...operations: TOperation[]): TCommand => ({
  issuedAt: ++time * 1000,
  operations,
})
const patchT1 = (value: object) =>
  command({
    type: 'transaction.patch',
    value: { id: 't1', ...value },
  } as TOperation)
const newMerchant = command({
  type: 'merchant.create',
  value: makeMerchant({ id: 'shop', title: 'Shop' }),
})
const budget = (envelopeId: 'tag#a' | 'tag#b', amount: number) =>
  command({
    type: 'budgets.set',
    month: '2026-01',
    values: [{ envelopeId, amount }],
    nativeTags: false,
    storage: { accountId: 'data', reminderId: 'budgets' },
  } as TOperation)

describe('reverting one pending command', () => {
  it('keeps independent later commands and their values', () => {
    const outbox = [patchT1({ comment: 'x' }), patchT1({ payee: 'y' })]
    expect(planOutboxRevert(base, outbox, 0)).toEqual([0])
    const next = replayOutbox(base, revertOutbox(outbox, [], [0]).outbox)
    expect(next.transaction.t1).toMatchObject({ comment: null, payee: 'y' })
  })

  it('takes commands that mention a created entity, and their dependents', () => {
    const outbox = [
      newMerchant,
      patchT1({ comment: 'x' }),
      patchT1({ merchant: 'shop' }),
    ]
    expect(planOutboxRevert(base, outbox, 0)).toEqual([0, 2])
    expect(planOutboxRevert(base, outbox, 2)).toEqual([2])
  })

  it('does not tie budgets together through their shared document', () => {
    const outbox = [budget('tag#a', 1), budget('tag#b', 2)]
    expect(planOutboxRevert(base, outbox, 0)).toEqual([0])
    const next = replayOutbox(base, outbox.slice(1))
    const [document] = Object.values(next.reminder)
    expect(JSON.parse(document.comment!).payload).toEqual({ 'tag#b': 2 })
  })

  it('takes a command that would otherwise make the data invalid', () => {
    const nested = makeStore({
      ...base,
      tag: {
        a: makeTag({ id: 'a', parent: 'b' }),
        b: makeTag({ id: 'b' }),
      },
    })
    const outbox = [
      command({ type: 'tag.patch', value: { id: 'a', parent: null } }),
      command({ type: 'tag.patch', value: { id: 'b', parent: 'a' } }),
    ]
    expect(validateDataStore(nested)).toEqual({ ok: true })
    expect(planOutboxRevert(nested, outbox, 0)).toEqual([0, 1])
  })

  it('takes a command that has nothing left to change', () => {
    const outbox = [patchT1({ outcome: 20 }), patchT1({ outcome: 10 })]
    expect(planOutboxRevert(base, outbox, 0)).toEqual([0, 1])
  })

  it('reapplies reverted commands oldest first', () => {
    const outbox = [newMerchant, patchT1({ merchant: 'shop' })]
    const reverted = revertOutbox(outbox, [], [0, 1])
    const once = redoOutbox(reverted.outbox, reverted.redo)
    expect(once.outbox).toEqual([outbox[0]])
    expect(redoOutbox(once.outbox, once.redo).outbox).toEqual(outbox)
  })
})

it('lists edits, additions and removals without predicted balances', () => {
  const [edited, added, removed] = listOutboxChanges(base, [
    patchT1({ outcome: 20 }),
    newMerchant,
    command({ type: 'entity.delete', entity: 'transaction', id: 't1' }),
  ])
  expect(edited).toMatchObject([
    { entity: 'transaction', kind: 'updated', fields: ['outcome'] },
  ])
  expect(added).toMatchObject([{ entity: 'merchant', kind: 'created' }])
  expect(removed).toMatchObject([
    { entity: 'transaction', kind: 'removed', before: { outcome: 20 } },
  ])
})
