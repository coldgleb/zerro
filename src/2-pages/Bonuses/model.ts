import { getMonthLength, nextMonth, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { compareProgramKinds } from '@/3-widgets/bonus/programOrder'
import { core } from '@/zerro-core/redux'

type TItem = core.bonuses.TBonusItem

export const needsAction = (item: TItem) =>
  core.bonuses.isBacklog(item) || item.status === 'review' || needsAmount(item)

/** A person has to enter the bonus of a manual program. */
export const needsAmount = (item: TItem) => item.status === 'awaiting'

const isUnaccrued = (item: TItem) =>
  !item.burn && (item.status === 'create' || item.review === 'deleted')

export const needsData = (item: TItem) => item.status === 'blocked'

export type TProgramTotal = {
  id: string
  program: core.bonuses.TBonusProgram
  total: number
  /** The part of the total that came from offers. */
  offers: number
  /** Lost below the spending threshold, zero or negative. */
  burned: number
  /** Not yet on the bonus account, not even as a pending change. */
  unaccrued: number
  rubles: number
}

export function getProgramTotals(
  items: TItem[],
  programs: Record<string, core.bonuses.TBonusProgram>
): TProgramTotal[] {
  return Object.entries(programs)
    .map(([id, program]) => {
      const own = items.filter(item => item.programId === id)
      const sum = (list: TItem[]) =>
        list.reduce((total, item) => total + (item.amount ?? 0), 0)
      const total = sum(own)
      return {
        id,
        program,
        total,
        offers: sum(own.filter(item => item.promo)),
        burned: sum(own.filter(item => item.burn)),
        unaccrued: sum(own.filter(isUnaccrued)),
        rubles: total * program.unitRate,
      }
    })
    .filter(({ program, total }) => !program.archived || total > 0)
    .sort(
      (a, b) => compareProgramKinds(a.program, b.program) || b.rubles - a.rubles
    )
}

/** A purchase with its offers, or an offer that stands on its own. */
export type TListEntry = { item: TItem; offers: TItem[] }

/** The latest first. Offers join the purchase that the same program counts in
 * the same month, so that the list adds up to the month total. */
export function getListEntries(
  items: TItem[],
  programs: Record<string, core.bonuses.TBonusProgram>
): TListEntry[] {
  const entries = items
    .filter(item => !item.promo && !item.burn)
    .map((item): TListEntry => ({ item, offers: [] }))
  const purchases = new Map(
    entries.flatMap(entry =>
      entry.item.transactionIds.map(id => [
        getPurchaseKey(entry.item, id),
        entry,
      ])
    )
  )
  items.forEach(item => {
    if (!item.promo) return
    const purchase = item.transactionIds
      .map(id => purchases.get(getPurchaseKey(item, id)))
      .find(Boolean)
    if (purchase) purchase.offers.push(item)
    else entries.push({ item, offers: [] })
  })
  const firstId = (item: TItem) => item.transactionIds[0] ?? ''
  return entries.sort(
    ({ item: a }, { item: b }) =>
      b.date.localeCompare(a.date) ||
      b.created - a.created ||
      firstId(b).localeCompare(firstId(a)) ||
      Number(!!a.promo) - Number(!!b.promo) ||
      compareProgramKinds(programs[a.programId], programs[b.programId])
  )
}

const getPurchaseKey = (item: TItem, transactionId: string) =>
  JSON.stringify([item.programId, item.month, transactionId])

/** What share of a ruble purchase came back as bonuses entered by a person. */
export function getEnteredRate(
  item: Pick<TItem, 'amount' | 'spent'>,
  program: Pick<core.bonuses.TBonusProgram, 'manual' | 'unitRate'>
): number | undefined {
  if (!program.manual || !item.amount || !(item.spent > 0)) return undefined
  return core.bonuses.toRubles(item.amount, program.unitRate) / item.spent
}

/** Next month's rates are due once the current month is about to end. */
export function getMonthWithoutRates(
  programs: Record<string, core.bonuses.TBonusProgram>,
  terms: Partial<Record<TISOMonth, core.bonuses.TBonusTerms>>,
  now: Date
): { month: TISOMonth; programIds: string[] } | null {
  const lacking = (month: TISOMonth) => {
    const rated = new Set(
      Object.values(terms[month]?.rates ?? {}).map(rate => rate.program)
    )
    return Object.entries(programs)
      .filter(([id, program]) => {
        const started = !program.start || program.start.slice(0, 7) <= month
        return started && !program.archived && !program.manual && !rated.has(id)
      })
      .map(([id]) => id)
  }
  const current = toISOMonth(now)
  const due = lacking(current)
  if (due.length) return { month: current, programIds: due }
  if (getMonthLength(now) - now.getDate() > 10) return null
  const next = toISOMonth(nextMonth(now))
  const later = lacking(next)
  return later.length ? { month: next, programIds: later } : null
}

type TMerchants = ReturnType<typeof core.merchants.useAll>
type TTransactions = ReturnType<typeof core.transactions.selectAll>

export type TPlace = {
  name: string
  /** The code this place keeps. */
  mcc?: number
  /** Purchases since the given day. A split purchase counts once. */
  visits: number
  /** Codes that these purchases carry themselves, the latest first. */
  codes: number[]
}

/** Every place a person can choose: linked places, places named by rules, and
 * places that expenses only name in plain text. The most visited go first. */
export function getPlaces(
  programs: Record<string, core.bonuses.TBonusProgram>,
  merchants: TMerchants,
  transactions: TTransactions,
  since: string
): TPlace[] {
  const { normalizePayee } = core.merchants
  const mccs = core.bonuses.getPlaceMccs(merchants)
  const names = new Set(Object.values(merchants).map(({ title }) => title))
  Object.values(programs).forEach(program =>
    Object.values(program.categories).forEach(category =>
      category.merchants.forEach(name => names.add(name))
    )
  )
  const known = new Set([...names].map(normalizePayee))
  const payouts = new Set(Object.values(programs).map(({ payout }) => payout))
  const purchases = new Map<string, TTransactions[string][]>()
  Object.values(transactions).forEach(tr => {
    if (tr.deleted || !(tr.outcome > 0) || tr.income > 0) return
    const { outcomeAccount: account } = tr
    if (!account || tr.incomeAccount !== account || payouts.has(account)) return
    const name = tr.merchant ? merchants[tr.merchant]?.title : tr.payee
    const key = normalizePayee(name)
    if (!name || !key) return
    if (!known.has(key)) {
      known.add(key)
      names.add(name.trim())
    }
    if (tr.date < since) return
    const list = purchases.get(key)
    if (list) list.push(tr)
    else purchases.set(key, [tr])
  })
  return [...names]
    .map((name): TPlace => {
      const key = normalizePayee(name)
      const own = (purchases.get(key) ?? []).toSorted(
        (a, b) => b.date.localeCompare(a.date) || b.created - a.created
      )
      const codes = own.flatMap(tr => core.bonuses.getOwnMcc(tr) ?? [])
      const visits = new Set(
        own.map(tr =>
          [tr.outcomeAccount, tr.date, tr.created || tr.id].join(':')
        )
      )
      return {
        name,
        mcc: mccs.get(key),
        visits: visits.size,
        codes: [...new Set(codes)],
      }
    })
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name))
}

/** Visited places that keep no code. Equal names are one place. */
export function getPlacesWithoutMcc(places: TPlace[]): TPlace[] {
  const seen = new Set<string>()
  return places.filter(({ name, mcc, visits }) => {
    const key = core.merchants.normalizePayee(name)
    if (mcc !== undefined || !visits || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Places of recent purchases, the most visited first. */
export function getFrequentPlaces(
  items: Pick<TItem, 'title' | 'date' | 'promo' | 'transactionIds'>[],
  isKnown: (name: string) => boolean,
  since: string
): string[] {
  const visits = new Map<string, Set<string>>()
  items.forEach(({ title, date, promo, transactionIds }) => {
    if (promo || date < since || !title || !isKnown(title)) return
    // Several programs may count the same purchase.
    const seen = visits.get(title) ?? new Set()
    transactionIds.forEach(id => seen.add(id))
    visits.set(title, seen)
  })
  return [...visits]
    .sort(([, a], [, b]) => b.size - a.size)
    .map(([title]) => title)
}

/** The limit that the next purchase with this card meets first. */
export function getTightestLimit(
  limits: core.bonuses.TBonusPlan['limits'],
  quote: Pick<
    core.bonuses.TBonusQuote,
    'programId' | 'account' | 'categoryId' | 'rate'
  >,
  date: string
) {
  // Rubles of purchases compare with bonuses by what they would earn.
  const getRest = ({ spending, remaining }: (typeof limits)[number]) =>
    spending ? remaining * (quote.rate ?? 0) : remaining
  return limits
    .filter(
      limit =>
        limit.month === date.slice(0, 7) &&
        limit.program === quote.programId &&
        (!limit.account || limit.account === quote.account) &&
        (!limit.category || limit.category === quote.categoryId) &&
        (!limit.from || limit.from <= date) &&
        (!limit.to || limit.to >= date)
    )
    .sort((a, b) => getRest(a) - getRest(b))
    .at(0)
}
