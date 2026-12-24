import type { TCompiled, TCoreContext, TOperation } from '../../../../types'
import type { ById } from '../../foundation/types'
import type { TDataStore } from '../../zenmoney/model/store'
import { toISOMonth } from '../../foundation/date'
import type { TISODate, TISOMonth } from '../../zenmoney/primitives'
import type { TTag } from '../../zenmoney/entities/tags'
import {
  compileDeleteTransactions,
  preparePosting,
  type TTransaction,
} from '../../zenmoney/entities/transactions'
import { entityOperations } from '../../zenmoney/operations'
import { prepareZerro } from '../operations/prepare'
import { getCommentMcc, isMcc, setCommentMcc } from './mcc'
import { roundBonus, toRubles, type TBonusItem, type TBonusPlan } from './plan'
import type { TBonusEntry, TBonusIntent, TBonusProgram } from './types'

type TContext = {
  data: TDataStore
  plan: TBonusPlan
  programs: Record<string, TBonusProgram>
}

type TEntryPatch = {
  item: Pick<TBonusItem, 'id' | 'month' | 'entry'>
  entry: TBonusEntry | null
}

export const isAccruable = (item: TBonusItem) =>
  item.status === 'create' ||
  item.status === 'link' ||
  item.status === 'update' ||
  item.status === 'cancel'

/** Bring the selected accruals in line with the calculation in one undo step. */
export function compileAccrueBonuses(
  { data, plan, programs }: TContext,
  itemIds: readonly string[],
  ctx: TCoreContext
): TCompiled {
  const operations: TOperation[] = []
  const entries: TEntryPatch[] = []

  for (const id of new Set(itemIds)) {
    const item = plan.byId[id]
    const program = programs[item?.programId]
    if (!item || !program || !isAccruable(item)) continue
    const amount = toRubles(item.amount ?? 0, program.unitRate)
    const save = (posting: TBonusEntry['posting']) =>
      entries.push({ item, entry: toEntry(item, { posting }) })

    if (item.status === 'cancel') {
      operations.push(
        ...entityOperations(
          data,
          compileDeleteTransactions(data.transaction, item.posting!.id)
        )
      )
      save(undefined)
    } else if (item.status === 'link') {
      save(toPosting(item.posting!))
    } else if (item.status === 'update') {
      const posting = item.posting!
      operations.push(
        ...entityOperations(data, {
          transaction: [
            {
              id: posting.id,
              income: amount,
              outcome: 0,
              date: item.date,
              comment: getAccrualComment(item, program),
            },
          ],
        })
      )
      save({
        id: posting.id,
        account: posting.incomeAccount!,
        amount,
        date: item.date,
      })
    } else {
      const tagId = findCashbackTag(data.tag)
      const { transaction } = preparePosting(
        data,
        {
          kind: 'income',
          accountId: program.payout,
          amount,
          date: item.date,
          comment: getAccrualComment(item, program),
          tagIds: tagId ? [tagId] : undefined,
          merchant: item.merchantId ? { id: item.merchantId } : null,
          payee: item.title || null,
        },
        ctx
      )
      operations.push({ type: 'transaction.create', value: transaction })
      save({
        id: transaction.id,
        account: program.payout,
        amount,
        date: item.date,
      })
    }
  }

  return { operations: [...operations, ...saveEntries(data, entries, ctx)] }
}

/** The merchant keeps the code for later purchases. A code that already sits
 * on the operation has priority, so then the comment overrides it. The `mcc`
 * of an existing operation is not a reliable place: a sync can drop it. */
export function compileSetPurchaseMcc(
  { data, plan }: TContext,
  itemId: string,
  mcc: number
): TCompiled {
  const item = plan.byId[itemId]
  if (!item) return { operations: [] }
  const parts = item.transactionIds.map(id => data.transaction[id])
  const onMerchant =
    item.merchantId &&
    parts.every(tr => !isMcc(tr.mcc) && getCommentMcc(tr.comment) === undefined)
  return {
    operations: entityOperations(
      data,
      onMerchant
        ? { merchant: [{ id: item.merchantId!, mcc }] }
        : {
            transaction: parts.map(tr => ({
              id: tr.id,
              comment: setCommentMcc(tr.comment, mcc),
            })),
          }
    ),
  }
}

export type TBonusEdit = {
  /** Null returns to the calculated value. */
  override?: number | null
  skipLimit?: boolean
}

export function compileEditBonus(
  { data, plan }: TContext,
  itemId: string,
  edit: TBonusEdit,
  ctx: TCoreContext
): TCompiled {
  const item = plan.byId[itemId]
  if (!item) return { operations: [] }
  const next: Partial<TBonusEntry> = {}
  if (edit.override !== undefined) next.override = edit.override ?? undefined
  if (edit.skipLimit !== undefined) next.skipLimit = edit.skipLimit
  return {
    operations: saveEntries(data, [{ item, entry: toEntry(item, next) }], ctx),
  }
}

/** Settle an accrual that was changed or deleted outside the calculation. */
export function compileResolveBonus(
  { data, plan, programs }: TContext,
  itemId: string,
  decision: 'keep' | 'recalculate',
  ctx: TCoreContext
): TCompiled {
  const item = plan.byId[itemId]
  if (item?.status !== 'review') return { operations: [] }
  const { posting } = item
  let next: Partial<TBonusEntry>
  if (item.review === 'deleted') {
    next = { posting: undefined }
    if (decision === 'keep') next.override = 0
  } else if (item.review === 'edited' && posting) {
    next = { posting: toPosting(posting) }
    if (decision === 'keep') {
      const { unitRate } = programs[item.programId]
      next.override = roundBonus(next.posting!.amount / unitRate)
      if (item.promo) next.promo = { ...item.promo, date: posting.date }
    }
  } else return { operations: [] }
  return {
    operations: saveEntries(data, [{ item, entry: toEntry(item, next) }], ctx),
  }
}

export type TBonusPromo = {
  programId: string
  /** In program units. */
  amount: number
  date: TISODate
  name?: string
  transactionId?: string | null
}

/** Add points of an offer, or change them when `itemId` is given. */
export function compileSavePromo(
  { data, plan, programs }: TContext,
  itemId: string | null,
  { programId, amount, date, name, transactionId }: TBonusPromo,
  ctx: TCoreContext
): TCompiled {
  const item = itemId === null ? undefined : plan.byId[itemId]
  if (itemId !== null && !item?.promo) return { operations: [] }
  if (!programs[programId]) return { operations: [] }
  const posting = item?.entry?.posting
  const entry: TBonusEntry = {
    program: programId,
    purchases: transactionId ? [transactionId] : [],
    override: amount,
    promo: { date, ...(name && { name }) },
    ...(posting && { posting }),
  }
  const target = item ?? { id: ctx.uuid(), month: toISOMonth(date) }
  return { operations: saveEntries(data, [{ item: target, entry }], ctx) }
}

/** Count an income that already exists as an offer. It is only linked, so the
 * bonus account does not change. */
export function compileAdoptIncome(
  { data, plan }: TContext,
  transactionId: string,
  ctx: TCoreContext
): TCompiled {
  const income = plan.unmatched.find(
    ({ transaction }) => transaction.id === transactionId
  )
  if (!income) return { operations: [] }
  const { transaction, programId, month, amount } = income
  const name =
    data.merchant[transaction.merchant ?? '']?.title ||
    transaction.payee ||
    transaction.comment
  const entry: TBonusEntry = {
    program: programId,
    purchases: [],
    override: amount,
    promo: { date: transaction.date, ...(name && { name }) },
    posting: toPosting(transaction),
  }
  const item = { id: ctx.uuid(), month }
  return { operations: saveEntries(data, [{ item, entry }], ctx) }
}

/** Forget an offer together with the income it created. */
export function compileRemovePromo(
  { data, plan }: TContext,
  itemId: string,
  ctx: TCoreContext
): TCompiled {
  const item = plan.byId[itemId]
  if (!item?.promo) return { operations: [] }
  // `item.posting` may be an income that is only offered for linking.
  const posting = data.transaction[item.entry?.posting?.id ?? '']
  return {
    operations: [
      ...(posting && !posting.deleted
        ? entityOperations(
            data,
            compileDeleteTransactions(data.transaction, posting.id)
          )
        : []),
      ...saveEntries(data, [{ item, entry: null }], ctx),
    ],
  }
}

function toPosting(tr: TTransaction): NonNullable<TBonusEntry['posting']> {
  return {
    id: tr.id,
    account: tr.incomeAccount!,
    amount: Math.max(0, roundBonus(tr.income - tr.outcome)),
    date: tr.date,
  }
}

/** An entry that adds nothing to the calculation is removed. */
function toEntry(
  item: TBonusItem,
  change: Partial<TBonusEntry>
): TBonusEntry | null {
  const { override, skipLimit, posting, promo } = {
    ...item.entry,
    ...change,
  }
  if (override === undefined && !skipLimit && !posting) return null
  return {
    program: item.programId,
    purchases: item.transactionIds,
    ...(override !== undefined && { override }),
    ...(skipLimit && { skipLimit }),
    ...(promo && { promo }),
    ...(posting && { posting }),
  }
}

function saveEntries(
  data: TDataStore,
  patches: TEntryPatch[],
  ctx: TCoreContext
): TOperation[] {
  const byMonth = new Map<TISOMonth, Record<string, TBonusEntry | null>>()
  for (const { item, entry } of patches) {
    // Keep the document and key of an existing entry when its purchase moves.
    const month = item.entry?.month ?? item.month
    const key = item.entry?.id ?? item.id
    const entries = byMonth.get(month) ?? {}
    entries[key] = entry
    byMonth.set(month, entries)
  }
  const intents = [...byMonth].map(([month, entries]): TBonusIntent => ({
    type: 'bonuses.patchEntries',
    month,
    entries,
  }))
  return prepareZerro(data, intents, ctx).operations
}

function getAccrualComment(item: TBonusItem, program: TBonusProgram) {
  if (item.promo) return item.promo.name ?? null
  if (item.override !== undefined || item.rate === undefined) return null
  const percent = String(roundBonus(item.rate * 100)).replace('.', ',')
  const category = item.categoryId && program.categories[item.categoryId]?.name
  return [`${percent}%`, category].filter(Boolean).join(' · ')
}

function findCashbackTag(tags: ById<TTag>) {
  return Object.values(tags).find(tag =>
    /^к[еэ]шб[еэ]к$/i.test(tag.title.trim())
  )?.id
}
