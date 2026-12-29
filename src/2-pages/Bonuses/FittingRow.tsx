import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/6-shared/ui/shadcn/utils'

/** A label and its value on one line. The value takes the first wording that
 * leaves room for the whole label; the label is cut only after the last one. */
export function FittingRow(props: {
  label: string
  /** The full label, for a pointer resting on the shortened one. */
  title?: string
  /** Wordings of the same value from the longest to the shortest. */
  values: string[]
  valueClassName?: string
}) {
  const { label, title, values, valueClassName } = props
  const row = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  // A new object starts the search over, even from the same wording.
  const [step, setStep] = useState({ index: 0 })
  const content = [label, ...values].join('\n')
  const [measured, setMeasured] = useState(content)
  if (measured !== content) {
    setMeasured(content)
    setStep({ index: 0 })
  }

  useLayoutEffect(() => {
    const element = labelRef.current
    if (!element || step.index >= values.length - 1) return
    if (element.scrollWidth > element.clientWidth)
      setStep({ index: step.index + 1 })
  }, [step, values.length])

  useLayoutEffect(() => {
    if (!row.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setStep({ index: 0 }))
    observer.observe(row.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={row} className="flex justify-between gap-3 whitespace-nowrap">
      <span ref={labelRef} title={title ?? label} className="min-w-0 truncate">
        {label}
      </span>
      <span className={cn('shrink-0 tabular-nums', valueClassName)}>
        {values[Math.min(step.index, values.length - 1)]}
      </span>
    </div>
  )
}
