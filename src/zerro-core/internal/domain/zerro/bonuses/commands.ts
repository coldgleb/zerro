import type { TCompiled, TCoreContext, TOperation } from '../../../../types'
import type { ById } from '../../foundation/types'
import type { TDataStore } from '../../zenmoney/model/store'
import { toISOMonth } from '../../foundation/date'
import type { TISODate, TISOMonth } from '../../zenmoney/primitives'
import type { TTag } from '../../zenmoney/entities/tags'
import {
  compileCreateMerchant,
  normalizePayee,
} from '../../zenmoney/entities/merchants'
import {
  compileDeleteTransactions,
  preparePosting,
  type TTransaction,
} from '../../zenmoney/entities/transactions'
import { entityOperations } from '../../zenmoney/operations'
import { prepareZerro } from '../operations/prepare'
import { getBareMcc, setCommentMcc } from './mcc'
import {
  getFreeAccrualId,
  getOwnMcc,
  getPostedAmount,
  isAccruable,
  isBacklog,
  roundBonus,
  toRubles,
  type TBonusItem,
  type TBonusPlan,
} from './plan'
import type { TStoredBonusEntry } from './read'
import type { TBonusEntry, TBonusIntent, TBonusProgram } from './types'

export type TBonusContext = {
  data: TDataStore
  plan: TBonusPlan
  programs: Record<string, TBonusProgram>
}

type TEntryPatch = {
  item: Pick<TBonusItem, 'id' | 'month' | 'entry'>
  entry: TBonusEntry | null
}

/** Accrue without a request. After a sync `before` is null and every bonus is
 * brought up to date. Next to a user command it holds the state before that
 * command, and only the bonuses that the command changed are touched. */
export function compileSettleBonuses(
  after: TBonusContext,
  before: TBonusContext | null,
  ctx: TCoreContext
): TCompiled {
  const plan = before ? releaseMovedPurchases(after, before) : after.plan
  const itemIds = plan.items
    .filter(item => {
      if (!isAccruable(item)) return false
      if (!before) return !isBacklog(item) && !waitsForCode(after.data, item)
      return (
        !isSameBonus(findEarlier(before.plan, item), item) &&
        (!!item.entry || !isBacklog(item))
      )
    })
    .map(item => item.id)
  return compileAccrueBonuses({ ...after, plan }, itemIds, ctx, before?.plan)
}

/** An accrual made while bare digits counted as a code stays as it is until a
 * person says what the digits mean. */
const waitsForCode = (data: TDataStore, item: TBonusItem) =>
  !!item.entry?.posting &&
  item.transactionIds.some(
    id => getBareMcc(data.transaction[id]?.comment) !== undefined
  )

/** A split can change which part names the purchase. */
const findEarlier = (plan: TBonusPlan, item: TBonusItem) =>
  plan.byId[item.id] ??
  item.transactionIds
    .flatMap(id => plan.byTransaction[id] ?? [])
    .find(({ programId, promo }) => programId === item.programId && !promo)

const isSameBonus = (a: TBonusItem | undefined, b: TBonusItem) =>
  !!a &&
  a.status === b.status &&
  a.amount === b.amount &&
  a.date === b.date &&
  JSON.stringify(a.entry) === JSON.stringify(b.entry)

/** A purchase that the user moved out of a program takes its accrual along.
 * When the program itself changed, the accrual still waits for a review. */
function releaseMovedPurchases(
  after: TBonusContext,
  before: TBonusContext
): TBonusPlan {
  const release = (item: TBonusItem): TBonusItem => {
    const { id, programId, transactionIds } = item
    const moved =
      item.review === 'notEligible' &&
      before.plan.byId[id]?.review !== 'notEligible' &&
      JSON.stringify(before.programs[programId]) ===
        JSON.stringify(after.programs[programId]) &&
      transactionIds.some(
        tr => before.data.transaction[tr] !== after.data.transaction[tr]
      )
    return moved ? { ...item, status: 'cancel', review: undefined } : item
  }
  const items = after.plan.items.map(release)
  return {
    ...after.plan,
    items,
    byId: Object.fromEntries(items.map(item => [item.id, item])),
  }
}

/** Bring the selected accruals in line with the calculation in one undo step. */
export function compileAccrueBonuses(
  { data, plan, programs }: TBonusContext,
  itemIds: readonly string[],
  ctx: TCoreContext,
  before?: TBonusPlan
): TCompiled {
  const operations: TOperation[] = []
  const entries: TEntryPatch[] = []

  for (const id of new Set(itemIds)) {
    const item = plan.byId[id]
    const program = programs[item?.programId]
    if (!item || !program || !isAccruable(item)) continue
    const amount = toRubles(Math.abs(item.amount ?? 0), program.unitRate)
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
      save(toPosting(item, item.posting!))
    } else if (item.status === 'update') {
      const posting = item.posting!
      operations.push(
        ...entityOperations(data, {
          transaction: [
            {
              id: posting.id,
              income: item.burn ? 0 : amount,
              outcome: item.burn ? amount : 0,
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
      // The bonus account may have been deleted in Zenmoney.
      if (!data.account[program.payout]) continue
      const freeId = getFreeAccrualId(item.id, data.transaction)
      // The server can drop a deleted accrual, and its ID stays unusable.
      const lost = before?.byId[id]?.entry?.posting?.id === freeId
      const accrualId = lost ? ctx.uuid() : freeId
      const tagId = item.burn ? findFeeTag(data.tag) : findCashbackTag(data.tag)
      const { transaction } = preparePosting(
        data,
        {
          kind: item.burn ? 'expense' : 'income',
          accountId: program.payout,
          amount,
          date: item.date,
          comment: getAccrualComment(item, program),
          tagIds: tagId ? [tagId] : undefined,
          merchant: item.merchantId ? { id: item.merchantId } : null,
          payee: item.title || null,
        },
        { ...ctx, uuid: () => accrualId }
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

/** The place keeps the code for every purchase there without its own one. A
 * place that was only named in plain text is created. */
export function compileSetPlaceMcc(
  data: TDataStore,
  title: string,
  mcc: number,
  ctx: TCoreContext
): TCompiled {
  const { patch, receipt } = compileCreateMerchant(data.merchant, title, ctx)
  const [created] = patch.merchant ?? []
  return {
    operations: entityOperations(data, {
      merchant: [{ ...created, id: receipt.merchantId, mcc }],
    }),
  }
}

/** Set the code of the whole place, or of one purchase through its comment.
 * An own code of a purchase is stronger than the code of its place, so then
 * the comment has to override it. The `mcc` of an existing operation is not a
 * reliable place: a sync can drop it. */
export function compileSetPurchaseMcc(
  { data, plan }: TBonusContext,
  itemId: string,
  mcc: number,
  scope: 'place' | 'purchase',
  ctx: TCoreContext
): TCompiled {
  const item = plan.byId[itemId]
  if (!item) return { operations: [] }
  const parts = item.transactionIds.map(id => data.transaction[id])
  const place = scope === 'place' ? getPurchasePlace(data, item) : null
  const changed = parts.filter(tr => {
    const own = getOwnMcc(tr)
    return own === undefined ? !place : own !== mcc
  })
  const onPlace = !place
    ? []
    : place.id
      ? entityOperations(data, { merchant: [{ id: place.id, mcc }] })
      : compileSetPlaceMcc(data, place.title, mcc, ctx).operations
  return {
    operations: [
      ...onPlace,
      ...entityOperations(data, {
        transaction: changed.map(tr => ({
          id: tr.id,
          comment: setCommentMcc(tr.comment, mcc),
        })),
      }),
    ],
  }
}

/** Turn comments of four digits into `[MCC 1234]`. */
export function compileConfirmBareMccs(
  data: TDataStore,
  transactionIds: readonly string[]
): TCompiled {
  const transaction = transactionIds.flatMap(id => {
    const comment = data.transaction[id]?.comment
    const mcc = getBareMcc(comment)
    return mcc === undefined
      ? []
      : [{ id, comment: setCommentMcc(comment, mcc) }]
  })
  return {
    operations: transaction.length
      ? entityOperations(data, { transaction })
      : [],
  }
}

/** Null for a purchase that names no place, such as a transfer. */
export function getPurchasePlace(
  data: Pick<TDataStore, 'merchant' | 'transaction'>,
  item: Pick<TBonusItem, 'merchantId' | 'transactionIds'>
): { id?: string; title: string } | null {
  const merchant = item.merchantId && data.merchant[item.merchantId]
  if (merchant) return { id: merchant.id, title: merchant.title }
  const title = data.transaction[item.transactionIds[0]]?.payee?.trim()
  return title && normalizePayee(title) ? { title } : null
}

export type TBonusEdit = {
  /** Null returns to the calculated value. */
  override?: number | null
  skipLimit?: boolean
}

export function compileEditBonus(
  { data, plan }: TBonusContext,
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

/** Never accrue the selected bonuses. */
export function compileDeclineBonuses(
  { data, plan }: TBonusContext,
  itemIds: readonly string[],
  ctx: TCoreContext
): TCompiled {
  const patches = itemIds.flatMap(id => {
    const item = plan.byId[id]
    return item ? [{ item, entry: toEntry(item, { override: 0 }) }] : []
  })
  return { operations: saveEntries(data, patches, ctx) }
}

/** An edit can replace a transaction with a copy under a new ID. Its amounts
 * entered by a person, offers and accruals move to the copy. */
export function compileFollowPurchase(
  data: TDataStore,
  stored: readonly TStoredBonusEntry[],
  sourceId: string,
  replacementId: string,
  ctx: TCoreContext
): TCompiled {
  const patches = stored
    .filter(entry => entry.purchases.includes(sourceId))
    .map((item): TEntryPatch => {
      const { id, month, ...entry } = item
      const purchases = entry.purchases.map(purchase =>
        purchase === sourceId ? replacementId : purchase
      )
      return {
        item: { id, month, entry: item },
        entry: { ...entry, purchases },
      }
    })
  return { operations: saveEntries(data, patches, ctx) }
}

/** Parts of a purchase that were accrued apart get one accrual. The first one
 * stays and takes the whole sum, the others are deleted in Zenmoney too. */
export function compileMergeAccruals(
  { data, plan }: TBonusContext,
  itemId: string,
  ctx: TCoreContext
): TCompiled {
  const item = plan.byId[itemId]
  if (item?.review !== 'multiple' || !item.entry || !item.extras)
    return { operations: [] }
  const all = [item.entry, ...item.extras]
  // Amounts entered by a person add up, unless a part has only a calculated one.
  const entered = all.flatMap(({ override }) => override ?? [])
  const override =
    entered.length === all.length
      ? roundBonus(entered.reduce((sum, value) => sum + value, 0))
      : undefined
  const kept = all.find(({ posting }) => posting) ?? item.entry
  const rest = all.filter(entry => entry !== kept)
  const postings = rest.flatMap(({ posting }) => posting?.id ?? [])
  const next = toEntry(
    { ...item, entry: kept },
    { override, skipLimit: all.some(({ skipLimit }) => skipLimit) }
  )
  return {
    operations: [
      ...postings.flatMap(id =>
        entityOperations(data, compileDeleteTransactions(data.transaction, id))
      ),
      ...saveEntries(
        data,
        [
          ...rest.map(entry => ({ item: { ...item, entry }, entry: null })),
          { item: { ...item, entry: kept }, entry: next },
        ],
        ctx
      ),
    ],
  }
}

/** Settle an accrual that was changed or deleted outside the calculation. */
export function compileResolveBonus(
  { data, plan, programs }: TBonusContext,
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
    next = { posting: toPosting(item, posting) }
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
  { data, plan, programs }: TBonusContext,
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
  { data, plan }: TBonusContext,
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
    posting: toPosting({}, transaction),
  }
  const item = { id: ctx.uuid(), month }
  return { operations: saveEntries(data, [{ item, entry }], ctx) }
}

/** Forget an offer together with the income it created. */
export function compileRemovePromo(
  { data, plan }: TBonusContext,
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

function toPosting(
  item: Pick<TBonusItem, 'burn'>,
  tr: TTransaction
): NonNullable<TBonusEntry['posting']> {
  return {
    id: tr.id,
    account: tr.incomeAccount!,
    amount: Math.max(0, getPostedAmount(item, tr)),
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
    ...(item.burn && { burn: true as const }),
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
  if (item.burn) return 'Сгорание кешбэка'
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

function findFeeTag(tags: ById<TTag>) {
  const fees = Object.values(tags).filter(tag => /комисси/i.test(tag.title))
  return (fees.find(tag => /^комисси/i.test(tag.title.trim())) ?? fees[0])?.id
}
