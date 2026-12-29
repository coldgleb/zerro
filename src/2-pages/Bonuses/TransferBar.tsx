import { useTranslation } from 'react-i18next'
import { FittingRow } from './FittingRow'
import { useLeftOf } from './useLeftOf'

/** Points on the bonus account on the way to the smallest transfer the bank
 * makes to rubles. Both amounts are in units of the program. */
export function TransferBar(props: { balance: number; minimum: number }) {
  const { minimum } = props
  const { t } = useTranslation('bonuses')
  const leftOf = useLeftOf()
  const balance = Math.max(0, Math.round(props.balance * 100) / 100)
  const reached = balance >= minimum
  const format = (value: number) =>
    value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
  const amount = format(minimum)
  return (
    <div className="pr-4 pb-3 pl-12 text-ui-14 text-ui-secondary">
      <FittingRow
        label={t('transfer')}
        values={
          reached
            ? [t('thresholdProgress', { spent: format(balance), amount })]
            : leftOf(minimum - balance, minimum)
        }
        valueClassName={reached ? 'text-ui-success' : undefined}
      />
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
