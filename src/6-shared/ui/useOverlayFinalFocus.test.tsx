import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useOverlayFinalFocus } from './useOverlayFinalFocus'

beforeEach(() => {
  document.body.innerHTML = `
    <button id="opener">Open</button>
    <div role="dialog" data-open><button id="cancel">Cancel</button></div>
  `
  get('opener').focus()
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const get = (id: string) => document.getElementById(id)!

function openSurface() {
  const { result, rerender } = renderHook(
    ({ open }) => useOverlayFinalFocus(open, { fallback: true }),
    { initialProps: { open: true } }
  )
  rerender({ open: false })
  return result.current
}

it('returns focus to the opener', async () => {
  const finalFocus = openSurface()
  expect(finalFocus('keyboard')).toBe(get('opener'))

  get('opener').blur()
  expect(finalFocus('mouse')).toBe(false)
  await Promise.resolve()
  expect(document.activeElement).toBe(get('opener'))
})

it.each(['connected', 'removed'])(
  'leaves focus in a dialog over the closing surface, opener %s',
  async opener => {
    const finalFocus = openSurface()
    get('cancel').focus()
    if (opener === 'removed') get('opener').remove()
    for (const type of ['keyboard', 'mouse'] as const) {
      expect(finalFocus(type)).toBe(false)
      await Promise.resolve()
      expect(document.activeElement).toBe(get('cancel'))
    }
  }
)
