import type { ById, ByMonth } from '../../foundation/types'
import { toISOMonth } from '../../foundation/date'
import type { TISODate, TISOMonth } from '../../zenmoney/primitives'
import type { TAccount, TAccountId } from '../../zenmoney/entities/accounts'
import type { TMerchant } from '../../zenmoney/entities/merchants'
import type {
  TTransaction,
  TTransactionId,
} from '../../zenmoney/entities/transactions'
import { covers, normalizeName } from './matching'
import { getCommentMcc, hasMcc, isMcc } from './mcc'
import type { TStoredBonusEntry } from './read'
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
  /** What limits took away from the calculated value. */
  cut: number
  override?: number
  skipLimit: boolean
  /** Final bonus in program units. Undefined when it cannot be calculated. */
  amount?: number
  status: TBonusStatus
  review?: TBonusReview
  entry?: TStoredBonusEntry
  /** Set for points of an offer, which no purchase rule calculates. */
  promo?: TBonusEntry['promo']
  /** The accrual itself, or the income offered for linking. */
  posting?: TTransaction
}

export type TBonusLimitState = TBonusLimit & {
  id: string
  month: TISOMonth
  remaining: number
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
  unmatched: TUnmatchedIncome[]
}

export type TBonusPlanInput = {
  accounts: ById<TAccount>
  transactions: ById<TTransaction>
  merchants: ById<TMerchant>
  programs: Record<string, TBonusProgram>
  terms: ByMonth<TBonusTerms>
  entries: TStoredBonusEntry[]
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
  const rounding = program.categories[categoryId].rounding ?? program.rounding
  return { reason, categoryId, rate, value: applyRate(spent, rate, rounding) }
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

function getPurchaseMcc(
  transaction: Pick<TTransaction, 'comment' | 'mcc' | 'merchant'>,
  merchants: ById<TMerchant>
): number | undefined {
  const merchant = transaction.merchant
    ? merchants[transaction.merchant]
    : undefined
  return (
    getCommentMcc(transaction.comment) ??
    [transaction.mcc, merchant?.mcc].find(isMcc)
  )
}

export function buildBonusPlan(input: TBonusPlanInput): TBonusPlan {
  const { transactions, programs, terms, entries } = input
  const items = collectPurchases(input)
  attachEntries(
    items,
    entries.filter(entry => !entry.promo),
    input
  )
  items.push(...collectPromos(input))

  items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.created - b.created ||
      a.id.localeCompare(b.id)
  )
  const limits = applyLimits(items, terms)

  const linked = new Set(entries.flatMap(entry => entry.posting?.id ?? []))
  const loose = findLooseIncome(transactions, programs, linked)
  items.forEach(item => {
    if (item.review) return
    Object.assign(item, resolveStatus(item, programs, transactions, loose))
  })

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

    const mcc = getPurchaseMcc(tr, merchants)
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
    const evaluation: TBonusEvaluation = program.manual
      ? { reason: 'manual' }
      : evaluatePurchase(programId, program, terms[month], {
          account,
          date: first.date,
          names: getPurchaseNames(first, merchants),
          mcc,
          spent,
        })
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
  for (const entry of entries) {
    const program = programs[entry.program]
    if (!program || program.archived) continue
    const item = entry.purchases
      .map(id => itemByPurchase.get(`${entry.program}:${id}`))
      .find(Boolean)
    if (item) {
      if (item.entry) {
        item.review = 'multiple'
        item.status = 'review'
        continue
      }
      item.entry = entry
      item.override = entry.override
      item.skipLimit = !!entry.skipLimit
      if (entry.override !== undefined) item.amount = entry.override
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

/** Manual amounts use up a limit first. The rest go in purchase order. */
function applyLimits(
  items: TBonusItem[],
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
    getMatchingLimits(limits, item).forEach(limit => {
      limit.remaining = roundBonus(limit.remaining - amount)
    })

  limited
    .filter(item => item.override !== undefined)
    .forEach(item => spend(item, item.override!))
  limited
    .filter(item => item.override === undefined && item.value !== undefined)
    .forEach(item => {
      item.amount = capByLimits(item.value!, getMatchingLimits(limits, item))
      item.cut = roundBonus(item.value! - item.amount)
      spend(item, item.amount)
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

function capByLimits(value: number, limits: TBonusLimitState[]) {
  return roundBonus(
    Math.max(0, Math.min(value, ...limits.map(limit => limit.remaining)))
  )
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

function resolveStatus(
  item: TBonusItem,
  programs: Record<string, TBonusProgram>,
  transactions: ById<TTransaction>,
  loose: Map<string, TTransaction[]>
): Partial<TBonusItem> {
  if (item.status === 'cancel') return {}
  const program = programs[item.programId]
  const missing = program.manual ? 'awaiting' : 'blocked'
  const rubles =
    item.amount === undefined
      ? undefined
      : toRubles(item.amount, program.unitRate)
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
      roundBonus(posting.income - posting.outcome) === saved.amount
    if (!intact) return { status: 'review', review: 'edited', posting }
    if (rubles === undefined) return { status: missing, posting }
    if (rubles === 0) return { status: 'cancel', posting }
    const same = rubles === saved.amount && item.date === saved.date
    return { status: same ? 'posted' : 'update', posting }
  }
  if (rubles === undefined) return { status: missing }
  if (rubles === 0) return { status: 'none' }
  const twin = loose.get(incomeKey(program.payout, item.date, rubles))?.shift()
  return twin ? { status: 'link', posting: twin } : { status: 'create' }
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
          value,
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
