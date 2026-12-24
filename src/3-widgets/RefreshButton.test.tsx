import '@testing-library/jest-dom'
import { configureStore } from '@reduxjs/toolkit'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import { OverlayHost } from '@/6-shared/overlays'
import { appendClientCommand } from '@/store/data'
import { makeTestRootState } from '@/store/testing'
import type { TCommand } from '@/zerro-core/replica'
import {
  makeAccount,
  makeStore,
  makeTag,
  makeTransaction,
  makeUser,
} from '@/zerro-core/support/testing/zenmoneyTestData'
import { rootReducer } from '@/store/rootReducer'
import { syncStatusChanged } from '@/store/sync'
import { SyncProgressDialog } from './SyncProgressDialog'

vi.mock('react-i18next', async importOriginal => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))

import RefreshButton from './RefreshButton'

it('opens and dismisses details while the push continues', async () => {
  const store = configureStore({ reducer: rootReducer })
  store.dispatch(
    syncStatusChanged({
      status: {
        kind: 'pushing',
        phase: 'sending',
        rows: [{ key: 'transaction', confirmed: 23, total: 100 }],
        errorMessage: null,
        errorStatus: null,
        retryAt: null,
      },
    })
  )
  render(
    <Provider store={store}>
      <MemoryRouter>
        <OverlayHost>
          <RefreshButton />
          <SyncProgressDialog />
        </OverlayHost>
      </MemoryRouter>
    </Provider>
  )

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await userEvent.click(
    screen.getByRole('button', { name: 'syncProgress:detailsTitle' })
  )
  expect(await screen.findByRole('dialog')).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(store.getState().sync.status).toMatchObject({
    kind: 'pushing',
    phase: 'sending',
  })
})

function renderWithChanges(commands: TCommand[]) {
  const base = makeStore({
    user: { 1: makeUser({ id: 1, parent: null, currency: 1 }) },
    account: { cash: makeAccount({ id: 'cash' }) },
    transaction: { t1: makeTransaction({ id: 't1', comment: 'Before' }) },
  })
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: makeTestRootState(base),
  })
  commands.forEach(command => store.dispatch(appendClientCommand(command)))
  render(
    <Provider store={store}>
      <MemoryRouter>
        <OverlayHost>
          <RefreshButton />
        </OverlayHost>
      </MemoryRouter>
    </Provider>
  )
  fireEvent.contextMenu(screen.getByRole('button'))
  return { store, base }
}

const edit: TCommand = {
  issuedAt: 1000,
  operations: [
    { type: 'transaction.patch', value: { id: 't1', comment: 'After' } },
  ],
  label: { verb: 'transaction-edited' },
}
const newTag: TCommand = {
  issuedAt: 2000,
  operations: [
    { type: 'tag.create', value: makeTag({ id: 'food', title: 'Food' }) },
  ],
  label: { verb: 'envelope-created' },
}
const useTag: TCommand = {
  issuedAt: 3000,
  operations: [
    { type: 'transaction.patch', value: { id: 't1', tag: ['food'] } },
  ],
  label: { verb: 'transactions-bulk-edited' },
}

it('shows pending changes on right click and reverts one of them', async () => {
  const { store } = renderWithChanges([edit, newTag])
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(/Before → After/)).toBeVisible()

  const [, revertEdit] = within(dialog).getAllByRole('button', {
    name: 'pendingChanges:revertNamed',
  })
  await userEvent.click(revertEdit)

  expect(store.getState().data.outbox).toEqual([newTag])
  expect(store.getState().data.current.transaction.t1.comment).toBe('Before')
  expect(within(dialog).queryByText(/Before → After/)).toBeNull()
})

it('asks before reverting the changes that depend on the chosen one', async () => {
  const { store } = renderWithChanges([edit, newTag, useTag])
  const dialog = await screen.findByRole('dialog')
  const revertTag = within(dialog).getAllByRole('button', {
    name: 'pendingChanges:revertNamed',
  })[1]

  await userEvent.click(revertTag)
  const question = await screen.findByRole('alertdialog')
  expect(store.getState().data.outbox).toHaveLength(3)
  await userEvent.click(
    within(question).getByRole('button', { name: 'revert' })
  )

  await waitFor(() => expect(store.getState().data.outbox).toEqual([edit]))
})

it('reverts everything after a confirmation and can reapply it', async () => {
  const { store, base } = renderWithChanges([edit, newTag])
  const dialog = await screen.findByRole('dialog')

  await userEvent.click(
    within(dialog).getByRole('button', { name: 'revertAll' })
  )
  const question = await screen.findByRole('alertdialog')
  await userEvent.click(
    within(question).getByRole('button', { name: 'revertAll' })
  )
  await waitFor(() => expect(store.getState().data.current).toEqual(base))

  await userEvent.click(await screen.findByRole('button', { name: 'redo' }))
  expect(store.getState().data.outbox).toEqual([edit])
})
