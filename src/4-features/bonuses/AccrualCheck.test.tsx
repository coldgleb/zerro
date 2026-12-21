import { act, cleanup, render } from '@testing-library/react'
import { Provider } from 'react-redux'
import { afterEach, expect, it, vi } from 'vitest'
import { makeStoryStore } from 'stories/fixtures/storyStore'
import { accrualsToCheck } from '@/6-shared/localFlag'
import { reloadData } from '@/4-features/sync'
import { undoClientCommand } from '@/store/data'
import { syncFinished } from '@/store/sync'
import { setToken } from '@/store/token'
import { core } from '@/zerro-core/redux'
import { AccrualCheck } from './AccrualCheck'

vi.mock('@/4-features/sync', () => ({ reloadData: vi.fn(() => () => {}) }))

afterEach(() => {
  cleanup()
  accrualsToCheck.set(false)
  vi.clearAllMocks()
})

it('reads the server back once the accruals have left the outbox', () => {
  const store = makeStoryStore('bonuses')
  store.dispatch(setToken('token'))
  store.dispatch(core.bonuses.accrue(['bank:Market']))
  accrualsToCheck.set(true)
  render(
    <Provider store={store}>
      <AccrualCheck />
    </Provider>
  )
  expect(reloadData).not.toHaveBeenCalled()
  // Undo stands in for a push here: both leave the outbox empty.
  act(() => {
    store.dispatch(undoClientCommand())
    store.dispatch(
      syncFinished({ isSuccessful: true, finishedAt: 1, errorMessage: null })
    )
  })
  expect(reloadData).toHaveBeenCalledOnce()
  expect(accrualsToCheck.get()).toBe(false)
})
