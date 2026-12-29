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
    ({ open }) => useOverlayFinalFocus(open),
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

it('leaves focus in a dialog opened over the closing surface', async () => {
  const finalFocus = openSurface()
  get('cancel').focus()
  for (const type of ['keyboard', 'mouse'] as const) {
    expect(finalFocus(type)).toBe(false)
    await Promise.resolve()
    expect(document.activeElement).toBe(get('cancel'))
  }
})
