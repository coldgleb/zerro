import { AccountType, type TAccount, type TAccountId } from '@/6-shared/types'
import { searchQueries } from '@/zerro-core/search'

export type AccountChoice = {
  id: TAccountId
  title: string
  archive: boolean
  fxCode: string
  isService?: boolean
}
export type AccountChoicesOptions = {
  selectedIds?: readonly TAccountId[]
  excludeIds?: readonly TAccountId[]
  /** Hides accounts in other currencies. */
  fxCode?: string
  query?: string
  expanded?: boolean
}

type TBankAccount = Pick<TAccount, 'title' | 'type' | 'company'>
type TBankTitles = Record<number, { title: string } | undefined>

function bankTitle(
  { type, company }: Pick<TAccount, 'type' | 'company'>,
  companies: TBankTitles
) {
  return type === AccountType.Cash || company == null
    ? undefined
    : companies[company]?.title || undefined
}

/** Groups accounts under bank names in alphabetical order, keeping the order
 * of accounts within a bank. Cash and bankless accounts form the last group. */
export function groupByBank<T extends Pick<TAccount, 'type' | 'company'>>(
  accounts: readonly T[],
  companies: TBankTitles
): { bank?: string; accounts: T[] }[] {
  const groups = new Map<string | undefined, T[]>()
  for (const account of accounts) {
    const bank = bankTitle(account, companies)
    const group = groups.get(bank)
    if (group) group.push(account)
    else groups.set(bank, [account])
  }
  return [...groups]
    .map(([bank, accounts]) => ({ bank, accounts }))
    .sort(
      (a, b) =>
        Number(!a.bank) - Number(!b.bank) ||
        (a.bank ?? '').localeCompare(b.bank ?? '')
    )
}

/** Orders accounts by bank, then by title. Cash and bankless accounts go last. */
export function sortByBank<T extends TBankAccount>(
  accounts: readonly T[],
  companies: TBankTitles
): T[] {
  return [...accounts].sort((a, b) => {
    const left = bankTitle(a, companies)
    const right = bankTitle(b, companies)
    return (
      Number(!left) - Number(!right) ||
      (left ?? '').localeCompare(right ?? '') ||
      a.title.localeCompare(b.title)
    )
  })
}

/** Exclusions are absolute; selected accounts that are archived or in another
 * currency remain available, so that they can be removed. */
export function accountChoices<T extends AccountChoice>(
  accounts: readonly T[],
  {
    selectedIds = [],
    excludeIds = [],
    fxCode,
    query = '',
    expanded = false,
  }: AccountChoicesOptions = {}
) {
  const search = query.trim()
  const queries = searchQueries(query)
  let hasMore = false
  const items = accounts.filter(account => {
    if (excludeIds.includes(account.id)) return false
    if (account.isService && !selectedIds.includes(account.id)) return false
    if (
      fxCode &&
      account.fxCode !== fxCode &&
      !selectedIds.includes(account.id)
    )
      return false
    if (search)
      return queries.some(text =>
        `${account.title} ${account.fxCode}`.toLocaleLowerCase().includes(text)
      )
    if (!expanded && account.archive && !selectedIds.includes(account.id)) {
      hasMore = true
      return false
    }
    return true
  })
  return { items, hasMore }
}
