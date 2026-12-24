import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { getMonthLength, toISODate, toISOMonth } from '@/6-shared/helpers/date'
import type { TISODate, TISOMonth } from '@/6-shared/types'
import { AddIcon } from '@/6-shared/ui/Icons'
import { Button } from '@/6-shared/ui/kit/Button'
import { BonusRow } from '@/3-widgets/bonus/BonusRow'
import { usePromoDialog } from '@/3-widgets/bonus/PromoDialog'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'

export function PromoTab({ month }: { month: TISOMonth }) {
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const openPromo = usePromoDialog()
  const promos = useMemo(
    () =>
      plan.items.filter(item => item.promo && item.month === month).reverse(),
    [plan, month]
  )
  return (
    <Card
      title={t('newPromo')}
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => openPromo({ date: getDefaultDate(month) })}
        >
          <AddIcon data-icon="inline-start" />
          {t('addPromo')}
        </Button>
      }
    >
      {!promos.length && <EmptyText>{t('noPromos')}</EmptyText>}
      {promos.map(item => (
        <BonusRow key={item.id} item={item} />
      ))}
    </Card>
  )
}

/** Today, or the last day when another month is open. */
function getDefaultDate(month: TISOMonth): TISODate {
  const now = new Date()
  return month === toISOMonth(now)
    ? toISODate(now)
    : (`${month}-${getMonthLength(month)}` as TISODate)
}
