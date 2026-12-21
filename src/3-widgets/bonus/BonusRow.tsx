import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { ListRowButton } from '@/6-shared/ui/kit/ListRow'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { core } from '@/zerro-core/redux'
import { BonusAmount } from './BonusAmount'
import { useBonusText } from './useBonusText'
import { useOpenBonus } from './BonusDialog'

type TBonusRowProps = {
  item: core.bonuses.TBonusItem
  /** Leave out what the surrounding card already says. */
  hideTitle?: boolean
  start?: ReactNode
}

export function BonusRow({ item, hideTitle, start }: TBonusRowProps) {
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  const explain = useBonusText()
  const open = useOpenBonus()
  const program = programs[item.programId]
  const attention = item.status === 'review' || item.status === 'blocked'
  const details = [
    ...(hideTitle ? [] : [formatDate(item.date, 'd MMM'), program?.name]),
    explain(item),
    ...(item.cut > 0 ? [t('cutByLimit')] : []),
  ]
  return (
    <ListRowButton
      start={start}
      onClick={() => open(item.id)}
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
      {hideTitle ? program?.name : item.title || t('unknownPlace')}
    </ListRowButton>
  )
}
