import { Amount } from '@/6-shared/ui/Amount'
import { getUnitLabel } from './unitLabel'

export function BonusAmount(props: {
  value: number
  unit?: string
  className?: string
}) {
  const { value, unit, className } = props
  return (
    <span className={className}>
      <Amount
        value={value}
        decimals="ifAny"
        noShade
        className="whitespace-nowrap tabular-nums"
      />
      {unit && ` ${getUnitLabel(unit, value)}`}
    </span>
  )
}
