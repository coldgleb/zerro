import type { ReactNode } from 'react'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { BonusAmount } from '@/3-widgets/bonus/BonusAmount'

/** One part of an amount, under the row that shows the whole. */
export function SplitLine(props: {
  label: ReactNode
  /** Undefined while the part cannot be calculated. */
  value?: number
  unit?: string
  onClick?: () => void
}) {
  const { label, value, unit, onClick } = props
  const className =
    'flex w-full justify-between gap-3 py-1 pr-4 pl-12 text-left text-ui-14 text-ui-secondary'
  const content = (
    <>
      <span className="min-w-0 wrap-anywhere">{label}</span>
      <span className="shrink-0">
        {value === undefined ? '—' : <BonusAmount value={value} unit={unit} />}
      </span>
    </>
  )
  if (!onClick) return <div className={className}>{content}</div>
  return (
    <button
      type="button"
      className={cn(
        className,
        'cursor-pointer rounded-ui-control-inner border-0 bg-transparent font-[family-name:inherit] focusable hover:text-ui-primary'
      )}
      onClick={onClick}
    >
      {content}
    </button>
  )
}
