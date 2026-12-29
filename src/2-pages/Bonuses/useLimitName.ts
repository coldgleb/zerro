import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { useAppSelector } from '@/store'
import { core } from '@/zerro-core/redux'
import { trimBankName } from './trimBankName'

/** Cards and dates that a rule is narrowed to. Empty when it always applies.
 * A short scope leaves the bank out of the card names. */
export function useRuleScope({ short = false } = {}) {
  const { t } = useTranslation('bonuses')
  const accounts = core.accounts.usePopulated()
  const companies = useAppSelector(core.accounts.selectCompanies)
  const getTitle = (id: string) => {
    const account = accounts[id]
    if (!account) return t('unknownCard')
    if (!short) return account.title
    return trimBankName(account.title, companies[account.company ?? 0]?.title)
  }
  return (rule: { accounts?: string[]; from?: string; to?: string }) =>
    [
      rule.accounts?.map(getTitle).join(', '),
      rule.from &&
        t('fromDate', { date: formatDate(new Date(rule.from), 'd MMM') }),
      rule.to && t('toDate', { date: formatDate(new Date(rule.to), 'd MMM') }),
    ]
      .filter(Boolean)
      .join(' · ')
}

/** Scope of a rate or a limit: category, card and dates inside the month. */
export function useLimitName(options?: { short?: boolean }) {
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  const getScope = useRuleScope(options)
  return (
    rule: Pick<
      core.bonuses.TBonusLimit,
      'program' | 'category' | 'account' | 'from' | 'to'
    >
  ) => {
    const { category, account, from, to } = rule
    return (
      [
        category && programs[rule.program]?.categories[category]?.name,
        getScope({ ...(account && { accounts: [account] }), from, to }),
      ]
        .filter(Boolean)
        .join(' · ') || t('wholeProgram')
    )
  }
}
