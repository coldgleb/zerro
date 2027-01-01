import { cn } from '@/6-shared/ui/shadcn/utils'
import type { core } from '@/zerro-core/redux'
import { FittingRow } from './FittingRow'
import { useLeftOf } from './useLeftOf'
import { useLimitName } from './useLimitName'

type TPlan = ReturnType<typeof core.bonuses.usePlan>

/** Share of a limit after which it is worth watching. */
const nearlySpent = 0.8

/** What is left of a monthly limit, shown under its program. */
export function LimitBar({ limit }: { limit: TPlan['limits'][number] }) {
  const leftOf = useLeftOf()
  const limitName = useLimitName()
  const shortName = useLimitName({ short: true })
  const left = Math.max(0, limit.remaining)
  const used = limit.amount > 0 ? 1 - left / limit.amount : 1
  const color = !left ? 'error' : used >= nearlySpent ? 'warning' : 'success'
  return (
    <div className="pr-4 pb-3 pl-12 text-ui-14 text-ui-secondary">
      <FittingRow
        label={shortName(limit)}
        title={limitName(limit)}
        values={leftOf(left, limit.amount, limit.spending && '₽')}
        valueClassName={cn(
          color === 'warning' && 'text-ui-primary',
          color === 'error' && 'text-ui-error'
        )}
      />
      <div
        aria-hidden
        className="mt-1 h-1 overflow-hidden rounded-full bg-ui-selected"
      >
        <div
          className={cn(
            'h-full rounded-full',
            color === 'success' && 'bg-ui-success',
            color === 'warning' && 'bg-ui-warning',
            color === 'error' && 'bg-ui-error'
          )}
          style={{ width: `${used * 100}%` }}
        />
      </div>
    </div>
  )
}
