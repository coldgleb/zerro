import { v5 as uuidv5 } from 'uuid'
import type { ById, ByMonth } from '../../foundation/types'
import { nextMonth, toISODate, toISOMonth } from '../../foundation/date'
import type { TISODate, TISOMonth } from '../../zenmoney/primitives'
import type { TAccount, TAccountId } from '../../zenmoney/entities/accounts'
import {
  normalizePayee,
  type TMerchant,
} from '../../zenmoney/entities/merchants'
import type { TTag } from '../../zenmoney/entities/tags'
import type {
  TTransaction,
  TTransactionId,
} from '../../zenmoney/entities/transactions'
import { covers, normalizeName } from './matching'
import { getBareMcc, getCommentMcc, hasMcc, isMcc } from './mcc'
import type { TStoredBonusEntry } from './read'
import { getEffectiveTerms } from './standing'
import type {
  TBonusCategory,
  TBonusEntry,
  TBonusException,
  TBonusLimit,
  TBonusProgram,
  TBonusRounding,
  TBonusTerms,
} from './types'

/** Why the calculated bonus is what it is. */
export type TBonusReason =
  | 'category'
  | 'base'
  | 'exception'
  | 'noCategory'
  | 'noMcc'
  | 'noRates'
  | 'manual'
  | 'promo'
  | 'burn'

export type TBonusReview = 'edited' | 'deleted' | 'notEligible' | 'multiple'

export type TBonusStatus =
  /** The accrual matches the calculation. */
  | 'posted'
  | 'create'
  /** An unlinked income already carries the same date and amount. */
  | 'link'
  | 'update'
  | 'cancel'
  /** Someone changed the accrual elsewhere, so a person decides. */
  | 'review'
  /** Data is missing, so nothing can be calculated yet. */
  | 'blocked'
  /** The program is manual and nobody has entered the bonus yet. */
  | 'awaiting'
  /** Nothing to accrue. */
  | 'none'

/** Zerro accrues by itself from this month on. Older purchases may have been
 * recorded by hand, so a person decides about them. */
export const automaticAccrualsSince: TISOMonth = '2026-12'

export const isAccruable = (item: TBonusItem) =>
  item.status === 'create' ||
  item.status === 'link' ||
  item.status === 'update' ||
  item.status === 'cancel'

/** An older bonus that was never accrued. */
export const isBacklog = (item: TBonusItem) =>
  isAccruable(item) &&
  !item.burn &&
  item.month < automaticAccrualsSince &&
  !item.entry?.posting

export type TBonusEvaluation = {
  reason: TBonusReason
  categoryId?: string
  rate?: number
  /** In program units, before limits. Undefined when data is missing. */
  value?: number
}

export type TBonusItem = TBonusEvaluation & {
  id: string
  programId: string
  account: TAccountId | null
  transactionIds: TTransactionId[]
  date: TISODate
  month: TISOMonth
  created: number
  merchantId: string | null
  title: string
  mcc?: number
  /** Purchase total. */
  spent: number
  /** Whether the purchase counts toward the spending threshold. */
  counted: boolean
  /** What limits took away from the calculated value. */
  cut: number
  override?: number
  skipLimit: boolean
  /** Final bonus in program units. Undefined when it cannot be calculated. */
  amount?: number
  status: TBonusStatus
  review?: TBonusReview
  entry?: TStoredBonusEntry
  /** Entries of the other parts of a purchase that were accrued apart. */
  extras?: TStoredBonusEntry[]
  /** Set for points of an offer, which no purchase rule calculates. */
  promo?: TBonusEntry['promo']
  /** Bonuses taken back for a month below the threshold. The amount is
   * negative, and the date is the first day after that month. */
  burn?: boolean
  /** The accrual itself, or the income offered for linking. */
  posting?: TTransaction
}

export type TBonusLimitState = TBonusLimit & {
  id: string
  month: TISOMonth
  /** In the same units as the amount. */
  remaining: number
}

export type TBonusThresholdState = {
  programId: string
  month: TISOMonth
  /** Rubles to spend in the month. */
  amount: number
  /** Counted purchases less counted refunds. */
  spent: number
  /** The month is over and its bonuses are lost. */
  missed: boolean
}

/** Income on a bonus account that no bonus explains. */
export type TUnmatchedIncome = {
  transaction: TTransaction
  programId: string
  month: TISOMonth
  /** In program units. */
  amount: number
}

export type TBonusPlan = {
  items: TBonusItem[]
  byId: Record<string, TBonusItem>
  byTransaction: Record<TTransactionId, TBonusItem[]>
  limits: TBonusLimitState[]
  thresholds: TBonusThresholdState[]
  unmatched: TUnmatchedIncome[]
}

export type TBonusPlanInput = {
  accounts: ById<TAccount>
  transactions: ById<TTransaction>
  merchants: ById<TMerchant>
  programs: Record<string, TBonusProgram>
  terms: ByMonth<TBonusTerms>
  entries: TStoredBonusEntry[]
  tags: ById<TTag>
  /** Bonuses burn once their month is over. */
  currentMonth: TISOMonth
}

export type TBonusPurchase = {
  account: TAccountId
  date: TISODate
  names: (string | null | undefined)[]
  mcc?: number
  spent: number
}

export const roundBonus = (value: number) =>
  Math.round((value + Number.EPSILON) * 10000) / 10000

/** Bonus accounts are kept in rubles, so accruals are whole kopecks. */
export const toRubles = (amount: number, unitRate: number) =>
  Math.round(roundBonus(amount * unitRate * 100)) / 100

const matchesPlace = (
  rule: { merchants: string[] },
  names: TBonusPurchase['names']
) => {
  const places = new Set(names.map(normalizeName).filter(Boolean))
  return rule.merchants.some(name => places.has(normalizeName(name)))
}

const roundingModes = {
  down: Math.floor,
  up: Math.ceil,
  nearest: Math.round,
} as const

const servesAccount = (rule: { accounts?: string[] }, account: TAccountId) =>
  !rule.accounts || rule.accounts.includes(account)

/** From strongest to weakest: a place named by a category, a place named by an
 * exception, an MCC of a category, an MCC of an exception, the base category.
 * Only categories with a rate count. The highest rate wins a tie. */
function evaluatePurchase(
  programId: string,
  program: TBonusProgram,
  terms: TBonusTerms | undefined,
  purchase: TBonusPurchase
): TBonusEvaluation {
  const { account, date, mcc, spent } = purchase
  const applies = (rule: TBonusCategory | TBonusException) =>
    servesAccount(rule, account) && covers(rule, date)

  const rateByCategory = new Map<string, number>()
  for (const rate of Object.values(terms?.rates ?? {})) {
    if (rate.program !== programId || !covers(rate, date)) continue
    if (rate.account && rate.account !== account) continue
    const category = program.categories[rate.category]
    if (!category || !applies(category)) continue
    rateByCategory.set(
      rate.category,
      Math.max(rate.rate, rateByCategory.get(rate.category) ?? 0)
    )
  }
  if (!rateByCategory.size) return { reason: 'noRates' }

  const isNamed = (rule: { merchants: string[] }) =>
    matchesPlace(rule, purchase.names)
  const best = (test: (category: TBonusCategory) => boolean) =>
    [...rateByCategory]
      .filter(([id]) => test(program.categories[id]))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]

  let found = best(isNamed)
  if (!found) {
    const exceptions = Object.values(program.exceptions).filter(applies)
    if (exceptions.some(isNamed)) return { reason: 'exception', value: 0 }
    if (mcc === undefined) return { reason: 'noMcc' }
    found = best(category => hasMcc(category.mcc, mcc))
    if (!found && exceptions.some(rule => hasMcc(rule.mcc, mcc)))
      return { reason: 'exception', value: 0 }
  }
  const reason = found ? 'category' : 'base'
  found ??= best(category => !!category.base)
  if (!found) return { reason: 'noCategory', value: 0 }

  const [categoryId, rate] = found
  const rounding = getRounding(program, categoryId)
  return { reason, categoryId, rate, value: applyRate(spent, rate, rounding) }
}

const getRounding = (program: TBonusProgram, categoryId: string) =>
  program.categories[categoryId]?.rounding ?? program.rounding

/** Purchases with an MCC count toward the threshold unless they are excepted.
 * The rate does not matter, so months without rates are read too. */
function countsAsSpending(
  program: TBonusProgram,
  { reason }: Pick<TBonusEvaluation, 'reason'>,
  { account, date, mcc, names }: TBonusPurchase
): boolean {
  if (mcc === undefined || program.manual || reason === 'exception')
    return false
  return (
    reason !== 'noRates' ||
    !Object.values(program.exceptions).some(
      rule =>
        servesAccount(rule, account) &&
        covers(rule, date) &&
        (matchesPlace(rule, names) || hasMcc(rule.mcc, mcc))
    )
  )
}

function applyRate(spent: number, rate: number, rounding: TBonusRounding) {
  const { base, mode, step } = rounding
  // The nudge keeps values such as 2.9999999 on the intended side of a step.
  const round = (value: number) =>
    roundingModes[mode](value / step + 1e-10) * step
  return roundBonus(
    base === 'purchase' ? round(spent) * rate : round(spent * rate)
  )
}

/** Codes that places keep, by the canonical name of the place. */
export function getPlaceMccs(merchants: ById<TMerchant>): Map<string, number> {
  const codes = new Map<string, number>()
  Object.values(merchants).forEach(({ title, mcc }) => {
    if (isMcc(mcc)) codes.set(normalizePayee(title), mcc)
  })
  return codes
}

/** The code of the purchase itself. A person's comment beats the bank. */
export const getOwnMcc = (
  transaction: Pick<TTransaction, 'comment' | 'mcc'>
): number | undefined =>
  getCommentMcc(transaction.comment) ??
  (isMcc(transaction.mcc) ? transaction.mcc : undefined)

/** A place can be linked, named in plain text, or stored twice under one name,
 * and its code serves all of them. */
function getPurchaseMcc(
  transaction: Pick<TTransaction, 'comment' | 'mcc' | 'merchant' | 'payee'>,
  merchants: ById<TMerchant>,
  placeMccs: ReadonlyMap<string, number>
): number | undefined {
  const own = getOwnMcc(transaction)
  if (own !== undefined) return own
  const { merchant, payee } = transaction
  const linked = merchant ? merchants[merchant] : undefined
  if (isMcc(linked?.mcc)) return linked.mcc
  return placeMccs.get(normalizePayee(merchant ? linked?.title : payee))
}

export function buildBonusPlan(stored: TBonusPlanInput): TBonusPlan {
  const input = {
    ...stored,
    terms: getEffectiveTerms(stored, stored.currentMonth),
  }
  const { transactions, programs, terms, entries } = input
  const items = collectPurchases(input)
  attachEntries(
    items,
    entries.filter(entry => !entry.promo && !entry.burn),
    input
  )
  items.push(...collectPromos(input))

  items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.created - b.created ||
      a.id.localeCompare(b.id)
  )
  const limits = applyLimits(items, programs, terms)

  const linked = new Set(entries.flatMap(entry => entry.posting?.id ?? []))
  const loose = findLooseIncome(transactions, programs, linked)
  const own = claimOwnIncome(items, programs, transactions, loose)
  items.forEach(item => {
    if (item.review) return
    Object.assign(
      item,
      resolveStatus(item, programs, transactions, loose, own.get(item.id))
    )
  })
  const thresholds = getThresholds(items, input)
  items.push(...collectBurns(items, thresholds, input))

  const byTransaction: TBonusPlan['byTransaction'] = {}
  items.forEach(item =>
    item.transactionIds.forEach(id => {
      ;(byTransaction[id] ??= []).push(item)
    })
  )
  return {
    items,
    byId: Object.fromEntries(items.map(item => [item.id, item])),
    byTransaction,
    limits,
    thresholds,
    unmatched: getUnmatchedIncome([...loose.values()].flat(), programs),
  }
}

const getPurchaseNames = (tr: TTransaction, merchants: ById<TMerchant>) => [
  tr.merchant ? merchants[tr.merchant]?.title : undefined,
  tr.payee,
  tr.originalPayee,
]

function collectPurchases(input: TBonusPlanInput): TBonusItem[] {
  const { accounts, transactions, merchants, programs, terms } = input
  const payouts = new Set(Object.values(programs).map(p => p.payout))
  const active = Object.entries(programs).filter(([, p]) => !p.archived)
  const placeMccs = getPlaceMccs(merchants)
  const groups = new Map<
    string,
    { programId: string; parts: TTransaction[]; mcc?: number }
  >()

  for (const tr of Object.values(transactions)) {
    const { incomeAccount, outcomeAccount: account } = tr
    if (tr.deleted || !(tr.outcome > 0) || !account || !incomeAccount) continue
    if (payouts.has(account) || payouts.has(incomeAccount)) continue
    // A transfer is a purchase only when its comment names an MCC.
    if (incomeAccount !== account) {
      if (getCommentMcc(tr.comment) === undefined) continue
    } else if (tr.income !== 0) continue

    const mcc = getPurchaseMcc(tr, merchants, placeMccs)
    for (const [programId, program] of active) {
      const served = program.manual
        ? matchesPlace(program.manual, getPurchaseNames(tr, merchants))
        : program.accounts.includes(account)
      if (!served) continue
      if (program.start && tr.date < program.start) continue
      // Parts of one split purchase share the moment, place and MCC.
      const key = JSON.stringify([
        programId,
        account,
        tr.date,
        tr.created || tr.id,
        tr.merchant ?? tr.payee,
        mcc,
      ])
      const group = groups.get(key)
      if (group) group.parts.push(tr)
      else groups.set(key, { programId, parts: [tr], mcc })
    }
  }

  return [...groups.values()].map(({ programId, parts, mcc }) => {
    const first = parts[0]
    const account = first.outcomeAccount!
    const month = toISOMonth(first.date)
    const transactionIds = parts.map(tr => tr.id).sort()
    const merchant = first.merchant ? merchants[first.merchant] : undefined
    // Zenmoney keeps no place on a transfer, so its destination names it.
    const destination =
      first.incomeAccount !== account
        ? accounts[first.incomeAccount!]?.title
        : undefined
    const spent = roundBonus(parts.reduce((sum, tr) => sum + tr.outcome, 0))
    const program = programs[programId]
    const purchase = {
      account,
      date: first.date,
      names: getPurchaseNames(first, merchants),
      mcc,
      spent,
    }
    const evaluation: TBonusEvaluation = program.manual
      ? { reason: 'manual' }
      : evaluatePurchase(programId, program, terms[month], purchase)
    return {
      ...evaluation,
      id: `${programId}:${transactionIds[0]}`,
      programId,
      account,
      transactionIds,
      date: first.date,
      month,
      created: first.created,
      merchantId: merchant ? first.merchant : null,
      // The bank's original text only matches rules: a cleared place stays clear.
      title: merchant?.title ?? first.payee ?? destination ?? '',
      mcc,
      spent,
      counted: countsAsSpending(program, evaluation, purchase),
      cut: 0,
      skipLimit: false,
      amount: evaluation.value,
      status: 'none',
    }
  })
}

function attachEntries(
  items: TBonusItem[],
  entries: TStoredBonusEntry[],
  { programs, transactions }: TBonusPlanInput
) {
  const itemByPurchase = new Map<string, TBonusItem>()
  items.forEach(item =>
    item.transactionIds.forEach(id =>
      itemByPurchase.set(`${item.programId}:${id}`, item)
    )
  )
  // Without an accrual an entry still holds what a person decided.
  const isLive = ({ posting }: TStoredBonusEntry) => {
    const stored = posting && transactions[posting.id]
    return !posting || (!!stored && !stored.deleted)
  }
  for (const entry of entries) {
    const program = programs[entry.program]
    if (!program || program.archived) continue
    const item = entry.purchases
      .map(id => itemByPurchase.get(`${entry.program}:${id}`))
      .find(Boolean)
    if (item) {
      if (item.entry) {
        // An accrual deleted in Zenmoney settles which of the two stays.
        if (!isLive(entry)) continue
        if (isLive(item.entry)) {
          ;(item.extras ??= []).push(entry)
          item.review = 'multiple'
          item.status = 'review'
          continue
        }
      }
      item.entry = entry
      item.override = entry.override
      item.skipLimit = !!entry.skipLimit
      item.amount = entry.override ?? item.value
      continue
    }

    // The purchase is gone or no longer belongs to the program.
    const posting = entry.posting && transactions[entry.posting.id]
    if (!entry.posting || !posting || posting.deleted) continue
    const alive = entry.purchases
      .map(id => transactions[id])
      .find(tr => tr && !tr.deleted)
    items.push({
      id: `${entry.program}:${entry.purchases[0]}`,
      programId: entry.program,
      account: alive?.outcomeAccount ?? null,
      transactionIds: entry.purchases,
      date: entry.posting.date as TISODate,
      month: toISOMonth(entry.posting.date as TISODate),
      created: posting.created,
      merchantId: posting.merchant,
      title: posting.payee ?? '',
      spent: 0,
      counted: false,
      reason: 'noCategory',
      cut: 0,
      skipLimit: true,
      amount: 0,
      status: alive ? 'review' : 'cancel',
      review: alive ? 'notEligible' : undefined,
      entry,
      posting,
    })
  }
}

/** Offers stay outside limits and the start date: a person entered each one. */
function collectPromos(input: TBonusPlanInput): TBonusItem[] {
  const { transactions, merchants, programs, entries } = input
  return entries.flatMap((entry): TBonusItem[] => {
    const { promo } = entry
    const program = programs[entry.program]
    if (!promo || !program || program.archived) return []
    const purchase = entry.purchases
      .map(id => transactions[id])
      .find(tr => tr && !tr.deleted)
    const merchant = purchase?.merchant
      ? merchants[purchase.merchant]
      : undefined
    const date = promo.date as TISODate
    return [
      {
        id: entry.id,
        programId: entry.program,
        account: purchase?.outcomeAccount ?? null,
        transactionIds: entry.purchases,
        date,
        month: toISOMonth(date),
        created: purchase?.created ?? 0,
        merchantId: merchant?.id ?? null,
        title: merchant?.title ?? purchase?.payee ?? '',
        spent: 0,
        counted: false,
        reason: 'promo',
        cut: 0,
        override: entry.override,
        skipLimit: true,
        amount: entry.override,
        status: 'none',
        entry,
        promo,
      },
    ]
  })
}

/** Zenmoney shows an income of an expense category as "Возврат: <category>".
 * A person can also name a category that way. */
const isRefundTag = (tag: TTag | undefined) =>
  !!tag &&
  (/^возврат\s*:/i.test(tag.title.trim()) ||
    (tag.showOutcome && !tag.showIncome))

/** Refunds lower the spending of the month they came in. Bonuses of returned
 * purchases are corrected by a person. */
function getRefunds(
  programId: string,
  month: TISOMonth,
  input: TBonusPlanInput,
  placeMccs: ReadonlyMap<string, number>
): number {
  const { transactions, merchants, programs, terms, tags } = input
  const program = programs[programId]
  return Object.values(transactions).reduce((sum, tr) => {
    const { incomeAccount: account, date } = tr
    if (tr.deleted || !(tr.income > 0) || tr.outcome > 0) return sum
    if (!account || account !== tr.outcomeAccount) return sum
    if (!program.accounts.includes(account)) return sum
    if (toISOMonth(date) !== month) return sum
    if (program.start && date < program.start) return sum
    if (!isRefundTag(tags[tr.tag?.[0] ?? ''])) return sum
    const refund = {
      account,
      date,
      names: getPurchaseNames(tr, merchants),
      mcc: getPurchaseMcc(tr, merchants, placeMccs),
      spent: tr.income,
    }
    const evaluation = evaluatePurchase(
      programId,
      program,
      terms[month],
      refund
    )
    return countsAsSpending(program, evaluation, refund) ? sum + tr.income : sum
  }, 0)
}

function getThresholds(
  items: TBonusItem[],
  input: TBonusPlanInput
): TBonusThresholdState[] {
  const { programs, terms, merchants, currentMonth } = input
  const set = Object.entries(terms).flatMap(([key, { thresholds }]) =>
    Object.entries(thresholds ?? {}).map(
      ([programId, amount]) => [key as TISOMonth, programId, amount] as const
    )
  )
  if (!set.length) return []
  const placeMccs = getPlaceMccs(merchants)
  return set.flatMap(([month, programId, amount]) => {
    const program = programs[programId]
    if (!program || program.archived || program.manual) return []
    const purchases = items
      .filter(
        item =>
          item.counted && item.programId === programId && item.month === month
      )
      .reduce((sum, item) => sum + item.spent, 0)
    const spent = roundBonus(
      purchases - getRefunds(programId, month, input, placeMccs)
    )
    const missed = month < currentMonth && spent < amount
    return [{ programId, month, amount, spent, missed }]
  })
}

/** What the purchase has put on the bonus account, or is about to. */
function getAccrued(item: TBonusItem, program: TBonusProgram): number {
  const { posting, review, status } = item
  if (item.promo || status === 'cancel' || isBacklog(item)) return 0
  if (review === 'deleted' || review === 'notEligible') return 0
  if (posting && (review === 'edited' || item.amount === undefined))
    return (posting.income - posting.outcome) / program.unitRate
  return item.amount ?? 0
}

/** One expense per program and month. A stored one stays in the plan when the
 * threshold is reached after all, so that it can be deleted. */
function collectBurns(
  items: TBonusItem[],
  thresholds: TBonusThresholdState[],
  { programs, entries, transactions }: TBonusPlanInput
): TBonusItem[] {
  const getId = (programId: string, month: TISOMonth) =>
    `${programId}:burn:${month}`
  const missed = new Set(
    thresholds
      .filter(state => state.missed)
      .map(({ programId, month }) => getId(programId, month))
  )
  const stored = new Map(
    entries
      .filter(entry => entry.burn)
      .map(entry => [getId(entry.program, entry.month), entry])
  )
  const months = new Map(
    [
      ...thresholds,
      ...[...stored.values()].map(({ program, month }) => ({
        programId: program,
        month,
      })),
    ].map(({ programId, month }) => [
      getId(programId, month),
      { programId, month },
    ])
  )
  return [...months].flatMap(([id, { programId, month }]) => {
    const program = programs[programId]
    if (!program || program.archived) return []
    const entry = stored.get(id)
    const accrued = items
      .filter(item => item.programId === programId && item.month === month)
      .reduce((sum, item) => sum + getAccrued(item, program), 0)
    const burned = missed.has(id) ? (entry?.override ?? accrued) : 0
    const item: TBonusItem = {
      id,
      programId,
      account: null,
      transactionIds: [],
      date: toISODate(nextMonth(month)),
      month,
      created: 0,
      merchantId: null,
      title: '',
      spent: 0,
      counted: false,
      reason: 'burn',
      cut: 0,
      override: entry?.override,
      skipLimit: true,
      amount: burned ? -roundBonus(burned) : 0,
      status: 'none',
      entry,
      burn: true,
    }
    const own = entry?.posting
      ? undefined
      : findOwnPosting(id, transactions, program)
    const resolved = {
      ...item,
      ...resolveStatus(item, programs, transactions, new Map(), own),
    }
    return resolved.status === 'none' ? [] : [resolved]
  })
}

/** Manual amounts use up a bonus limit first. The rest go in purchase order,
 * and so do all purchases that use up a limit on purchases. */
function applyLimits(
  items: TBonusItem[],
  programs: Record<string, TBonusProgram>,
  terms: ByMonth<TBonusTerms>
): TBonusLimitState[] {
  const limits = Object.entries(terms).flatMap(([month, { limits }]) =>
    Object.entries(limits).map(([id, limit]) => ({
      ...limit,
      id,
      month: month as TISOMonth,
      remaining: limit.amount,
    }))
  )
  const limited = items.filter(item => !item.skipLimit)
  const spend = (item: TBonusItem, amount: number) =>
    getMatchingLimits(limits, item)
      .filter(limit => !limit.spending)
      .forEach(limit => {
        limit.remaining = roundBonus(limit.remaining - amount)
      })

  limited
    .filter(item => item.override !== undefined)
    .forEach(item => spend(item, item.override!))
  limited.forEach(item => {
    const matching = getMatchingLimits(limits, item)
    if (item.override === undefined && item.value !== undefined) {
      const program = programs[item.programId]
      item.amount = capByLimits(item, item.spent, program, matching)
      item.cut = roundBonus(item.value - item.amount)
      spend(item, item.amount)
    }
    // A purchase that was denied a bonus by hand leaves room for others.
    if (!item.rate || item.override === 0) return
    matching
      .filter(limit => limit.spending)
      .forEach(limit => {
        limit.remaining = roundBonus(limit.remaining - item.spent)
      })
  })
  return limits
}

function getMatchingLimits<T extends TBonusLimitState>(
  limits: T[],
  item: Pick<
    TBonusItem,
    'programId' | 'account' | 'categoryId' | 'month' | 'date'
  >
): T[] {
  return limits.filter(
    limit =>
      limit.month === item.month &&
      limit.program === item.programId &&
      covers(limit, item.date) &&
      (!limit.account || limit.account === item.account) &&
      (!limit.category || limit.category === item.categoryId)
  )
}

/** A limit on purchases leaves the bonus of the part that fits in it. */
function capByLimits(
  { value = 0, rate, categoryId }: Omit<TBonusEvaluation, 'reason'>,
  spent: number,
  program: TBonusProgram,
  limits: TBonusLimitState[]
) {
  const getRoom = (limit: TBonusLimitState) => {
    if (!limit.spending) return limit.remaining
    if (!rate || !categoryId || limit.remaining >= spent) return value
    if (limit.remaining <= 0) return 0
    return applyRate(limit.remaining, rate, getRounding(program, categoryId))
  }
  return roundBonus(Math.max(0, Math.min(value, ...limits.map(getRoom))))
}

const incomeKey = (account: string | null, date: string, amount: number) =>
  `${account}:${date}:${roundBonus(amount)}`

function findLooseIncome(
  transactions: ById<TTransaction>,
  programs: Record<string, TBonusProgram>,
  linked: ReadonlySet<TTransactionId>
) {
  const payouts = new Set(Object.values(programs).map(p => p.payout))
  const result = new Map<string, TTransaction[]>()
  for (const tr of Object.values(transactions)) {
    if (tr.deleted || linked.has(tr.id) || !(tr.income > 0)) continue
    if (!tr.incomeAccount || !payouts.has(tr.incomeAccount)) continue
    if (tr.incomeAccount !== tr.outcomeAccount || tr.outcome > 0) continue
    const key = incomeKey(tr.incomeAccount, tr.date, tr.income)
    result.set(key, [...(result.get(key) ?? []), tr])
  }
  return result
}

const accrualNamespace = '5b0a3f0e-6d0c-4c57-9d0e-2f3b7c1a8e64'
const accrualIds = new Map<string, TTransactionId>()

function getAccrualId(itemId: string, attempt: number): TTransactionId {
  const name = `${itemId}#${attempt}`
  let id = accrualIds.get(name)
  if (!id) {
    id = uuidv5(name, accrualNamespace) as TTransactionId
    accrualIds.set(name, id)
  }
  return id
}

/** The same on every device, so that two of them cannot accrue one purchase
 * twice. Zenmoney never revives a deleted ID, so each deletion moves on. */
export function getFreeAccrualId(
  itemId: string,
  transactions: ById<TTransaction>
): TTransactionId {
  let attempt = 0
  while (transactions[getAccrualId(itemId, attempt)]) attempt++
  return getAccrualId(itemId, attempt)
}

function findOwnPosting(
  itemId: string,
  transactions: ById<TTransaction>,
  program: TBonusProgram
): TTransaction | undefined {
  let attempt = 0
  while (transactions[getAccrualId(itemId, attempt)]?.deleted) attempt++
  const posting = transactions[getAccrualId(itemId, attempt)]
  return posting?.incomeAccount === program.payout ? posting : undefined
}

/** Another device can overwrite the entry of an accrual, but the accrual still
 * carries the ID of its purchase. Claims it before equal amounts are matched. */
function claimOwnIncome(
  items: TBonusItem[],
  programs: Record<string, TBonusProgram>,
  transactions: ById<TTransaction>,
  loose: Map<string, TTransaction[]>
): Map<string, TTransaction> {
  const claimed = new Map<string, TTransaction>()
  if (!loose.size) return claimed
  const keys = new Map(
    [...loose].flatMap(([key, list]) => list.map(tr => [tr.id, key] as const))
  )
  for (const item of items) {
    if (item.review || item.entry?.posting) continue
    const program = programs[item.programId]
    // A split can change which part names the purchase.
    const ids = item.promo
      ? [item.id]
      : item.transactionIds.map(id => `${item.programId}:${id}`)
    const posting = ids
      .map(id => findOwnPosting(id, transactions, program))
      .find(tr => tr && keys.has(tr.id))
    const key = posting && keys.get(posting.id)
    if (!key) continue
    claimed.set(item.id, posting)
    loose.set(
      key,
      loose.get(key)!.filter(tr => tr !== posting)
    )
  }
  return claimed
}

function getUnmatchedIncome(
  incomes: TTransaction[],
  programs: Record<string, TBonusProgram>
): TUnmatchedIncome[] {
  const active = Object.entries(programs).filter(([, p]) => !p.archived)
  return incomes
    .flatMap(transaction => {
      const found = active.find(
        ([, { payout, start }]) =>
          payout === transaction.incomeAccount &&
          (!start || transaction.date >= start)
      )
      if (!found) return []
      const [programId, { unitRate }] = found
      return {
        transaction,
        programId,
        month: toISOMonth(transaction.date),
        amount: roundBonus(transaction.income / unitRate),
      }
    })
    .sort((a, b) => b.transaction.date.localeCompare(a.transaction.date))
}

/** What a posting adds to the bonus account, or takes from it by a burn. */
export const getPostedAmount = (
  item: Pick<TBonusItem, 'burn'>,
  { income, outcome }: Pick<TTransaction, 'income' | 'outcome'>
) => roundBonus(item.burn ? outcome - income : income - outcome)

function resolveStatus(
  item: TBonusItem,
  programs: Record<string, TBonusProgram>,
  transactions: ById<TTransaction>,
  loose: Map<string, TTransaction[]>,
  own: TTransaction | undefined
): Partial<TBonusItem> {
  if (item.status === 'cancel') return {}
  const program = programs[item.programId]
  const missing = program.manual ? 'awaiting' : 'blocked'
  const rubles =
    item.amount === undefined
      ? undefined
      : toRubles(Math.abs(item.amount), program.unitRate)
  const saved = item.entry?.posting
  if (saved) {
    const posting = transactions[saved.id]
    if (!posting || posting.deleted)
      return rubles === 0
        ? { status: 'none' }
        : { status: 'review', review: 'deleted' }
    const intact =
      posting.incomeAccount === saved.account &&
      posting.outcomeAccount === saved.account &&
      posting.date === saved.date &&
      getPostedAmount(item, posting) === saved.amount
    if (!intact) return { status: 'review', review: 'edited', posting }
    if (rubles === undefined) return { status: missing, posting }
    if (rubles === 0) return { status: 'cancel', posting }
    const same = rubles === saved.amount && item.date === saved.date
    return { status: same ? 'posted' : 'update', posting }
  }
  if (rubles === undefined) return { status: missing, posting: own }
  if (own) {
    if (rubles === 0) return { status: 'cancel', posting: own }
    const same = rubles === getPostedAmount(item, own) && item.date === own.date
    return { status: same ? 'link' : 'update', posting: own }
  }
  if (rubles === 0) return { status: 'none' }
  const twin = loose.get(incomeKey(program.payout, item.date, rubles))?.shift()
  return twin ? { status: 'link', posting: twin } : { status: 'create' }
}

export type TBareMcc = {
  transaction: TTransaction
  mcc: number
  /** The digits look like a code, not like a year, a sum or a note. */
  likely: boolean
}

/** Comments that consist of four digits, on the cards of programs. They count
 * as codes only after a person has confirmed them. The latest go first. */
export function getBareMccs(
  transactions: ById<TTransaction>,
  programs: Record<string, TBonusProgram>
): TBareMcc[] {
  const active = Object.values(programs).filter(p => !p.archived && !p.manual)
  const cards = new Set(active.flatMap(program => program.accounts))
  const payouts = new Set(Object.values(programs).map(p => p.payout))
  return Object.values(transactions)
    .flatMap((transaction): TBareMcc[] => {
      const { deleted, comment, outcome } = transaction
      const { outcomeAccount: from, incomeAccount: to } = transaction
      if (deleted || !(outcome > 0) || !from || !cards.has(from)) return []
      if (payouts.has(from) || (to && payouts.has(to))) return []
      const mcc = getBareMcc(comment)
      if (mcc === undefined) return []
      const isYear = mcc >= 1900 && mcc < 2100
      const likely = from === to && !isYear && mcc !== outcome
      return [{ transaction, mcc, likely }]
    })
    .sort(
      (a, b) =>
        b.transaction.date.localeCompare(a.transaction.date) ||
        b.transaction.created - a.transaction.created
    )
}

export type TBonusQuote = TBonusEvaluation & {
  programId: string
  account: TAccountId
  /** After the limits left this month. */
  amount: number
  rubles: number
  cut: number
}

/** Compare every payment account for a purchase that has not happened yet. */
export function quoteBonuses(
  plan: TBonusPlan,
  { programs, terms }: Pick<TBonusPlanInput, 'programs' | 'terms'>,
  purchase: Omit<TBonusPurchase, 'account'>
): TBonusQuote[] {
  const month = toISOMonth(purchase.date)
  return Object.entries(programs)
    .filter(
      ([, p]) =>
        !p.archived && !p.manual && (!p.start || purchase.date >= p.start)
    )
    .flatMap(([programId, program]) =>
      program.accounts.map(account => {
        const evaluation = evaluatePurchase(programId, program, terms[month], {
          ...purchase,
          account,
        })
        const value = evaluation.value ?? 0
        const amount = capByLimits(
          evaluation,
          purchase.spent,
          program,
          getMatchingLimits(plan.limits, {
            programId,
            account,
            categoryId: evaluation.categoryId,
            month,
            date: purchase.date,
          })
        )
        return {
          ...evaluation,
          programId,
          account,
          amount,
          rubles: roundBonus(amount * program.unitRate),
          cut: roundBonus(value - amount),
        }
      })
    )
    .sort((a, b) => b.rubles - a.rubles)
}
