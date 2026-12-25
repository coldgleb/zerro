import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { ListRowButton } from '@/6-shared/ui/kit/ListRow'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { core } from '@/zerro-core/redux'
import { BonusAmount } from './BonusAmount'
import { ProgramIcon } from './ProgramIcon'
import { useBonusText } from './useBonusText'
import { useOpenBonus } from './BonusDialog'
import { usePromoDialog } from './PromoDialog'

type TBonusRowProps = {
  item: core.bonuses.TBonusItem
  /** Leave out what the surrounding card already says. */
  hideTitle?: boolean
}

export function BonusRow({ item, hideTitle }: TBonusRowProps) {
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  const explain = useBonusText()
  const openBonus = useOpenBonus()
  const openPromo = usePromoDialog()
  const program = programs[item.programId]
  const attention = item.status === 'review' || item.status === 'blocked'
  const details = [
    ...(hideTitle ? [] : [formatDate(item.date, 'd MMM'), program?.name]),
    !item.burn && explain(item),
    // The title of a row names the place, so the offer goes into details.
    ...(item.promo?.name && (hideTitle || item.title) ? [item.promo.name] : []),
    ...(item.cut > 0 ? [t('cutByLimit')] : []),
  ]
  const title = item.burn
    ? t('burn')
    : item.title || (item.promo ? item.promo.name || t('promo') : '')
  return (
    <ListRowButton
      start={<ProgramIcon program={program} />}
      onClick={() => (item.promo ? openPromo({ item }) : openBonus(item.id))}
      description={details.filter(Boolean).join(' · ')}
      end={
        <span className="flex flex-col items-end">
          {item.amount === undefined ? (
            <span className="text-ui-primary">—</span>
          ) : (
            <BonusAmount
              value={item.amount}
              unit={program?.unit}
              className="text-ui-primary"
            />
          )}
          {item.status !== 'none' && (
            <span className={cn('text-ui-14', attention && 'text-ui-error')}>
              {t(`status_${item.status}`)}
            </span>
          )}
        </span>
      }
    >
      {hideTitle ? program?.name : title || t('unknownPlace')}
    </ListRowButton>
  )
}
