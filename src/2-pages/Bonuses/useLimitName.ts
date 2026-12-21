import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { core } from '@/zerro-core/redux'

/** Cards and dates that a rule is narrowed to. Empty when it always applies. */
export function useRuleScope() {
  const { t } = useTranslation('bonuses')
  const accounts = core.accounts.usePopulated()
  return (rule: { accounts?: string[]; from?: string; to?: string }) =>
    [
      rule.accounts
        ?.map(id => accounts[id]?.title ?? t('unknownCard'))
        .join(', '),
      rule.from &&
        t('fromDate', { date: formatDate(new Date(rule.from), 'd MMM') }),
      rule.to && t('toDate', { date: formatDate(new Date(rule.to), 'd MMM') }),
    ]
      .filter(Boolean)
      .join(' · ')
}

/** Scope of a rate or a limit: category, card and dates inside the month. */
export function useLimitName() {
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  const getScope = useRuleScope()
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
