import { useTranslation } from 'react-i18next'
import { cn } from '@/6-shared/ui/shadcn/utils'

/** Points on the bonus account on the way to the smallest transfer the bank
 * makes to rubles. Both amounts are in units of the program. */
export function TransferBar(props: { balance: number; minimum: number }) {
  const { minimum } = props
  const { t } = useTranslation('bonuses')
  const balance = Math.max(0, Math.round(props.balance * 100) / 100)
  const reached = balance >= minimum
  const format = (value: number) =>
    value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
  const amount = format(minimum)
  return (
    <div className="@container pr-4 pb-3 pl-12 text-ui-14 text-ui-secondary">
      <div className="flex justify-between gap-3 whitespace-nowrap">
        <span className="@max-[290px]:hidden">{t('transfer')}</span>
        <span className="hidden @max-[290px]:inline">{t('transferShort')}</span>
        <span className={cn('tabular-nums', reached && 'text-ui-success')}>
          {reached
            ? t('thresholdProgress', { spent: format(balance), amount })
            : t('limitLeft', { left: format(minimum - balance), amount })}
        </span>
      </div>
      <div
        aria-hidden
        className="mt-1 h-1 overflow-hidden rounded-full bg-ui-selected"
      >
        <div
          className="h-full rounded-full bg-ui-success"
          style={{ width: `${Math.min(1, balance / minimum) * 100}%` }}
        />
      </div>
    </div>
  )
}
