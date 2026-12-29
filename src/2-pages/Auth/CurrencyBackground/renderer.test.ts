import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defaultCurrencySettings } from './interaction'
import { loadPhysics } from './loadPhysics'
import { startCurrencyBackground } from './renderer'

vi.mock('./loadPhysics', () => ({ loadPhysics: vi.fn() }))

const load = vi.mocked(loadPhysics)
let host: HTMLElement
let canvas: HTMLCanvasElement
let background: ReturnType<typeof startCurrencyBackground>

beforeEach(() => {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) =>
      target[key] ??
      (() => ({
        addColorStop() {},
        actualBoundingBoxLeft: 5,
        actualBoundingBoxRight: 5,
        actualBoundingBoxAscent: 5,
        actualBoundingBoxDescent: 5,
      })),
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as never
  )
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect'
  ).mockReturnValue(new DOMRect(0, 0, 200, 200))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { load: async () => [] },
  })
  host = document.createElement('main')
  canvas = document.createElement('canvas')
  host.append(canvas)
  document.body.append(host)
})

afterEach(() => {
  background?.dispose()
  host.remove()
  Reflect.deleteProperty(document, 'fonts')
  load.mockReset()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function press() {
  for (let i = 0; i < defaultCurrencySettings.collapseAfterClicks; i++)
    host.dispatchEvent(
      new MouseEvent('pointerdown', { button: 0, clientX: 90, clientY: 90 })
    )
}

it('loads the physics before the first press', async () => {
  load.mockResolvedValue(await import('./physics'))
  const onCollapse = vi.fn()
  background = startCurrencyBackground(canvas, 'light', onCollapse)
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce())
  press()
  await vi.waitFor(() => expect(onCollapse).toHaveBeenCalledOnce())
  expect(canvas.dataset.currencyState).toBe('falling')
})

it('reports physics that did not load and lets the next presses retry', async () => {
  load.mockRejectedValue(new Error('404'))
  const onCollapse = vi.fn()
  const onFailed = vi.fn()
  background = startCurrencyBackground(canvas, 'light', onCollapse, onFailed)
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce())
  // A failed early load is silent.
  expect(onFailed).not.toHaveBeenCalled()
  press()
  await vi.waitFor(() => expect(onFailed).toHaveBeenCalledOnce())
  expect(canvas.dataset.currencyState).toBe('flowing')
  expect(onCollapse).not.toHaveBeenCalled()

  load.mockResolvedValue(await import('./physics'))
  press()
  await vi.waitFor(() => expect(onCollapse).toHaveBeenCalledOnce())
})
