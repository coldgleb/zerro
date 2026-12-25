import { configureStore } from '@reduxjs/toolkit'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { rootReducer } from '@/store/rootReducer'
import { setSignedIn } from '@/store/account'
import { setToken } from '@/store/token'
import { core } from '@/zerro-core/redux'
import {
  accountApi,
  AccountError,
  pendingSignOut,
  signedInStorage,
} from '@/6-shared/api/account'
import { tokenStorage } from '@/6-shared/api/tokenStorage'
import { DiffRequestError, zenmoney } from '@/6-shared/api/zenmoney'
import { zmPreferenceStorage } from '@/6-shared/api/zmPreferenceStorage'
import { loadDemoData } from './authorization'
import { checkAccount, logIn, logOut, replaceToken } from './account'

const { clearLocalDataMock, refreshMock } = vi.hoisted(() => ({
  clearLocalDataMock: vi.fn().mockResolvedValue(undefined),
  refreshMock: vi.fn(),
}))
vi.mock('./localData', () => ({
  clearLocalData: () => async () => clearLocalDataMock(),
}))
vi.mock('@/4-features/sync', () => ({ refreshData: () => refreshMock }))

const api = {
  logIn: vi.spyOn(accountApi, 'logIn'),
  getSession: vi.spyOn(accountApi, 'getSession'),
  saveToken: vi.spyOn(accountApi, 'saveToken'),
  logOut: vi.spyOn(accountApi, 'logOut'),
}
const fetchDiff = vi.spyOn(zenmoney, 'fetchDiff')
const demoOwner = 23880
const no = async () => false
const yes = async () => true

beforeEach(() => {
  vi.clearAllMocks()
  api.saveToken.mockResolvedValue({})
  api.logOut.mockResolvedValue({})
  tokenStorage.clear()
  zmPreferenceStorage.clear()
  signedInStorage.set(false)
  pendingSignOut.set(false)
})

function ownedBy(id: number) {
  fetchDiff.mockResolvedValue({
    serverTimestamp: 1,
    user: [
      { id: id + 1, parent: id },
      { id, parent: null },
    ],
  } as any)
}

function makeStore() {
  const store = configureStore({ reducer: rootReducer })
  const run = <T>(thunk: T): any => store.dispatch(thunk as any)
  return { store, run }
}

/** A real token over demo data, with one unsent change. */
async function openData(signedIn: boolean) {
  const { store, run } = makeStore()
  await run(loadDemoData())
  tokenStorage.set('old-token')
  run(setToken('old-token'))
  run(setSignedIn(signedIn))
  const account = Object.values(store.getState().data.current.account).find(
    ({ type }) => type !== 'debt'
  )!
  run(core.accounts.update(account.id, { title: 'Unsent' }))
  expect(store.getState().data.outbox.length).toBeGreaterThan(0)
  return { store, run, before: store.getState().data }
}

describe('logIn', () => {
  it('opens the saved token on a new device', async () => {
    api.logIn.mockResolvedValue({ token: 'saved', endpoint: 'app' })
    const { store, run } = makeStore()
    expect(await run(logIn('owner', 'password', no))).toBe('ok')
    expect(store.getState().token).toBe('saved')
    expect(store.getState().account.signedIn).toBe(true)
    expect(refreshMock).toHaveBeenCalledOnce()
  })

  it('moves the token of an existing browser to the account', async () => {
    api.logIn.mockResolvedValue({ token: null, endpoint: 'ru' })
    const { store, run, before } = await openData(false)
    await run(logIn('owner', 'password', no))
    expect(api.saveToken).toHaveBeenCalledWith('old-token', 'ru')
    expect(store.getState().token).toBe('old-token')
    expect(store.getState().data).toBe(before)
  })

  it('takes a newer saved token without losing unsent changes', async () => {
    api.logIn.mockResolvedValue({ token: 'saved', endpoint: 'ru' })
    ownedBy(demoOwner)
    const { store, run, before } = await openData(false)
    await run(logIn('owner', 'password', no))
    expect(store.getState().token).toBe('saved')
    expect(store.getState().data).toBe(before)
    expect(clearLocalDataMock).not.toHaveBeenCalled()
  })

  it('changes nothing after a wrong password', async () => {
    api.logIn.mockRejectedValue(new AccountError('denied'))
    const { store, run, before } = await openData(false)
    expect(await run(logIn('owner', 'nope', yes))).toBe('denied')
    expect(store.getState().account.signedIn).toBe(false)
    expect(store.getState().token).toBe('old-token')
    expect(store.getState().data).toBe(before)
  })
})

describe('checkAccount', () => {
  it('keeps working offline', async () => {
    api.getSession.mockRejectedValue(new AccountError('unavailable'))
    const { store, run, before } = await openData(true)
    await run(checkAccount())
    expect(store.getState().account.signedIn).toBe(true)
    expect(store.getState().data).toBe(before)
  })

  it('asks to sign in again but keeps data when the session ended', async () => {
    api.getSession.mockRejectedValue(new AccountError('denied'))
    const { store, run, before } = await openData(true)
    await run(checkAccount())
    expect(store.getState().account.signedIn).toBe(false)
    expect(store.getState().token).toBe('old-token')
    expect(store.getState().data).toBe(before)
  })

  it('never replaces data of another Zenmoney account on its own', async () => {
    api.getSession.mockResolvedValue({ token: 'saved', endpoint: 'ru' })
    ownedBy(7)
    const { store, run, before } = await openData(true)
    await run(checkAccount())
    expect(store.getState().token).toBe('old-token')
    expect(store.getState().data).toBe(before)
  })

  it('ignores an answer that is older than a token replacement', async () => {
    const { store, run } = await openData(true)
    let answer!: (saved: { token: string; endpoint: 'ru' }) => void
    api.getSession.mockReturnValue(new Promise(done => (answer = done)))
    ownedBy(demoOwner)
    const check = run(checkAccount())
    await run(replaceToken('new-token', no))
    answer({ token: 'old-token', endpoint: 'ru' })
    await check
    expect(store.getState().token).toBe('new-token')
  })
})

describe('replaceToken', () => {
  it('keeps data and unsent changes for the same account', async () => {
    ownedBy(demoOwner)
    const { store, run, before } = await openData(true)
    expect(await run(replaceToken('new-token', no))).toBe('ok')
    expect(api.saveToken).toHaveBeenCalledWith('new-token', 'ru')
    expect(tokenStorage.get()).toBe('new-token')
    expect(store.getState().data).toBe(before)
    expect(clearLocalDataMock).not.toHaveBeenCalled()
  })

  it('replaces data of another account only after confirmation', async () => {
    ownedBy(7)
    const { store, run, before } = await openData(true)
    expect(await run(replaceToken('new-token', no))).toBe('cancelled')
    expect(api.saveToken).not.toHaveBeenCalled()
    expect(store.getState().data).toBe(before)

    expect(await run(replaceToken('new-token', yes))).toBe('ok')
    expect(store.getState().token).toBe('new-token')
    expect(store.getState().data.outbox).toHaveLength(0)
  })

  it('needs no confirmation for the first token', async () => {
    ownedBy(7)
    const { store, run } = makeStore()
    run(setSignedIn(true))
    expect(await run(replaceToken('first', no))).toBe('ok')
    expect(store.getState().token).toBe('first')
  })

  it('changes nothing when a check or saving fails', async () => {
    const { store, run, before } = await openData(true)
    const replace = () => run(replaceToken('new-token', yes))
    fetchDiff.mockRejectedValueOnce(new DiffRequestError('Denied', 401))
    expect(await replace()).toBe('rejected')
    fetchDiff.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await replace()).toBe('unavailable')
    fetchDiff.mockResolvedValueOnce({ serverTimestamp: 1 })
    expect(await replace()).toBe('unavailable')
    ownedBy(demoOwner)
    api.saveToken.mockRejectedValueOnce(new AccountError('unavailable'))
    expect(await replace()).toBe('notSaved')
    expect(store.getState().token).toBe('old-token')
    expect(store.getState().data).toBe(before)
  })
})

describe('logOut', () => {
  it('ends the session later when the service is out of reach', async () => {
    const { store, run } = await openData(true)
    api.logOut.mockRejectedValueOnce(new AccountError('unavailable'))
    await run(logOut())
    expect(store.getState().token).toBeNull()
    expect(clearLocalDataMock).toHaveBeenCalledOnce()
    expect(pendingSignOut.get()).toBe(true)

    await run(checkAccount())
    expect(api.logOut).toHaveBeenCalledTimes(2)
    expect(pendingSignOut.get()).toBe(false)
  })
})
