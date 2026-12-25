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

/** Orders accounts by bank, then by title. Cash and bankless accounts go last. */
export function sortByBank<T extends TBankAccount>(
  accounts: readonly T[],
  companies: Record<number, { title: string } | undefined>
): T[] {
  const bankOf = ({ type, company }: T) =>
    type === AccountType.Cash || company == null
      ? undefined
      : companies[company]?.title
  return [...accounts].sort((a, b) => {
    const left = bankOf(a)
    const right = bankOf(b)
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
