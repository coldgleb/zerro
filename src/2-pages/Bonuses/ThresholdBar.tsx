import { useTranslation } from 'react-i18next'
import { formatMoney } from '@/6-shared/helpers/money/format'
import { cn } from '@/6-shared/ui/shadcn/utils'
import type { core } from '@/zerro-core/redux'

/** Spending of the month on the way to the threshold that unlocks bonuses. */
export function ThresholdBar(props: {
  threshold: core.bonuses.TBonusPlan['thresholds'][number]
}) {
  const { amount, spent: counted, missed } = props.threshold
  const { t } = useTranslation('bonuses')
  const spent = Math.max(0, counted)
  const reached = spent >= amount
  return (
    <div className="@container pr-4 pb-3 pl-12 text-ui-14 text-ui-secondary">
      <div className="flex justify-between gap-3 whitespace-nowrap">
        <span className="@max-[290px]:hidden">{t('thresholdSpent')}</span>
        <span className="hidden @max-[290px]:inline">{t('threshold')}</span>
        <span
          className={cn(
            'tabular-nums',
            missed && 'text-ui-error',
            reached && 'text-ui-success'
          )}
        >
          {t('thresholdProgress', {
            // Rounding up would show a threshold that is not reached yet.
            spent: Math.floor(spent).toLocaleString('ru-RU'),
            amount: formatMoney(amount, 'RUB', 'ifAny'),
          })}
        </span>
      </div>
      <div
        aria-hidden
        className="mt-1 h-1 overflow-hidden rounded-full bg-ui-selected"
      >
        <div
          className={cn(
            'h-full rounded-full',
            missed ? 'bg-ui-error' : 'bg-ui-success'
          )}
          style={{ width: `${Math.min(1, spent / amount) * 100}%` }}
        />
      </div>
    </div>
  )
}
