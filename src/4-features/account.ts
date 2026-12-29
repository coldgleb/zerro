import type { AppThunk } from '@/store'
import {
  accountApi,
  AccountError,
  pendingSignOut,
  type TAccountFailure,
  type TSavedToken,
} from '@/6-shared/api/account'
import { zmPreferenceStorage } from '@/6-shared/api/zmPreferenceStorage'
import { getSignedIn, setSignedIn } from '@/store/account'
import {
  fetchTokenOwner,
  hasLocalSession,
  installToken,
  resetSession,
  startSession,
} from './authorization'

/** Asked before data of another Zenmoney account replaces the local data. */
export type TConfirmDataLoss = () => Promise<boolean>

export type TReplaceTokenResult =
  'ok' | 'cancelled' | 'rejected' | 'unavailable' | 'notSaved'

export const logIn =
  (
    login: string,
    password: string,
    confirmDataLoss: TConfirmDataLoss,
    /** Sets this login and password on a site that has none yet. */
    setupCode?: string
  ): AppThunk<Promise<'ok' | TAccountFailure>> =>
  async dispatch => {
    let saved: TSavedToken
    try {
      saved = setupCode
        ? await accountApi.setUp(setupCode, login, password)
        : await accountApi.logIn(login, password)
    } catch (error) {
      return reasonOf(error)
    }
    pendingSignOut.set(false)
    await dispatch(adoptSavedToken(saved, confirmDataLoss))
    dispatch(setSignedIn(true))
    return 'ok'
  }

export const logOut =
  (): AppThunk<Promise<void>> => async (dispatch, getState) => {
    const wasSignedIn = getSignedIn(getState())
    dispatch(setSignedIn(false))
    // Mark first: closing the page must not leave the session open for good.
    if (wasSignedIn) pendingSignOut.set(true)
    await dispatch(resetSession())
    if (wasSignedIn) await finishSignOut()
  }

/** On start: end a session closed offline, or pick up changes to this one. */
export const checkAccount =
  (): AppThunk<Promise<void>> => async (dispatch, getState) => {
    if (!getSignedIn(getState())) {
      if (pendingSignOut.get()) await finishSignOut()
      return
    }
    const { token } = getState()
    let saved: TSavedToken
    try {
      saved = await accountApi.getSession()
    } catch (error) {
      // Data and unsent changes stay here until the next sign-in.
      if (reasonOf(error) === 'denied') dispatch(setSignedIn(false))
      return
    }
    // A logout or a new token during the request makes the answer stale.
    if (!getSignedIn(getState()) || getState().token !== token) return
    await dispatch(adoptSavedToken(saved, async () => false))
  }

/**
 * Change the Zenmoney token in this browser and in the account. Data and unsent
 * changes stay when the new token opens the same Zenmoney account.
 */
export const replaceToken =
  (
    token: string,
    confirmDataLoss: TConfirmDataLoss,
    endpoint = zmPreferenceStorage.get()
  ): AppThunk<Promise<TReplaceTokenResult>> =>
  async (dispatch, getState) => {
    const previous = getState().token
    const changed = () =>
      getState().token !== previous || !getSignedIn(getState())

    const owner = await fetchTokenOwner(endpoint, token)
    if (owner.failure) return owner.failure
    // Without the owner the local data cannot be matched to the new token.
    if (owner.userId === null) return 'unavailable'
    if (changed()) return 'cancelled'

    const keepsData = getState().data.rootUserId === owner.userId
    if (!keepsData && hasLocalSession(getState())) {
      if (!(await confirmDataLoss()) || changed()) return 'cancelled'
    }

    try {
      await accountApi.saveToken(token, endpoint)
    } catch (error) {
      if (reasonOf(error) !== 'denied') return 'notSaved'
      dispatch(setSignedIn(false))
      return 'cancelled'
    }
    if (changed()) return 'cancelled'
    if (keepsData) dispatch(installToken(endpoint, token))
    else await dispatch(startSession(endpoint, token))
    return 'ok'
  }

const adoptSavedToken =
  (
    saved: TSavedToken,
    confirmDataLoss: TConfirmDataLoss
  ): AppThunk<Promise<void>> =>
  async (dispatch, getState) => {
    const local = getState().token
    if (!saved.token) {
      if (!local) return
      // A browser signed in before accounts existed brings its token along.
      // After a failure the next start tries again.
      await accountApi
        .saveToken(local, zmPreferenceStorage.get())
        .catch(() => {})
      return
    }
    if (saved.token === local) return
    if (!hasLocalSession(getState())) {
      await dispatch(startSession(saved.endpoint, saved.token))
      return
    }

    // Keep the local token whenever the saved one cannot be checked.
    const owner = await fetchTokenOwner(saved.endpoint, saved.token)
    if (owner.failure || owner.userId === null) return
    if (getState().token !== local) return
    if (getState().data.rootUserId === owner.userId) {
      dispatch(installToken(saved.endpoint, saved.token))
      return
    }
    if (!(await confirmDataLoss()) || getState().token !== local) return
    await dispatch(startSession(saved.endpoint, saved.token))
  }

async function finishSignOut() {
  try {
    await accountApi.logOut()
    pendingSignOut.set(false)
  } catch {
    // The next start tries again.
  }
}

function reasonOf(error: unknown): TAccountFailure {
  return error instanceof AccountError ? error.reason : 'unavailable'
}
