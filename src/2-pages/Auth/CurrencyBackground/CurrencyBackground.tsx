import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import { useColorScheme } from '@/6-shared/ui/theme'
import { startCurrencyBackground } from './renderer'
import './CurrencyBackground.css'
import type { CurrencySettings } from './interaction'

export type CurrencyBackgroundHandle = { collapse(): void; reset(): void }

export function CurrencyBackground({
  settings,
  ref,
  onCollapse,
  onCollapseFailed,
}: {
  settings?: Partial<CurrencySettings>
  ref?: Ref<CurrencyBackgroundHandle>
  onCollapse?: () => void
  onCollapseFailed?: () => void
}) {
  const { mode } = useColorScheme()
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof startCurrencyBackground>>(undefined)
  const callbacks = useRef({ onCollapse, onCollapseFailed })

  useEffect(() => {
    callbacks.current = { onCollapse, onCollapseFailed }
  }, [onCollapse, onCollapseFailed])

  useEffect(() => {
    if (!canvas.current) return
    const controller = startCurrencyBackground(
      canvas.current,
      mode,
      () => callbacks.current.onCollapse?.(),
      () => callbacks.current.onCollapseFailed?.()
    )
    renderer.current = controller
    return () => {
      controller?.dispose()
      renderer.current = undefined
    }
  }, [mode])

  useEffect(() => {
    renderer.current?.configure(settings ?? {})
  }, [mode, settings])

  useImperativeHandle(
    ref,
    () => ({
      collapse() {
        void renderer.current?.collapse()
      },
      reset() {
        renderer.current?.reset()
      },
    }),
    []
  )

  return (
    <canvas ref={canvas} className="currency-background" aria-hidden="true" />
  )
}
