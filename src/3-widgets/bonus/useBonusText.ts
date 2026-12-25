import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { core } from '@/zerro-core/redux'

export const formatRate = (rate: number, maximumFractionDigits = 4) =>
  `${(rate * 100).toLocaleString('ru-RU', { maximumFractionDigits })}%`

type TExplained = Pick<
  core.bonuses.TBonusItem,
  'reason' | 'rate' | 'categoryId' | 'programId'
> & { override?: number }

/** Name the rule behind an amount, or what is missing to calculate it. */
export function useBonusText() {
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  return useCallback(
    (item: TExplained) => {
      if (item.reason === 'promo') return t('reason_promo')
      if (item.override !== undefined) return t('manual')
      if (item.rate === undefined || !item.categoryId)
        return t(`reason_${item.reason}`)
      const category = programs[item.programId]?.categories[item.categoryId]
      return [formatRate(item.rate), category?.name].filter(Boolean).join(' · ')
    },
    [t, programs]
  )
}
