import type { EndpointPreference } from '@/6-shared/api/zenmoney'
import type { AppThunk, RootState } from '@/store'
import { tokenStorage } from '@/6-shared/api/tokenStorage'
import { DiffRequestError, zenmoney } from '@/6-shared/api/zenmoney'
import { setToken } from '@/store/token'
import { applyServerPatch, resetData } from '@/store/data'
import { resetViews } from '@/store/view'
import { refreshData } from '@/4-features/sync'
import { convertDiff } from '@/6-shared/api/zm-adapter'
import { cancelDictionaryRecovery } from './dictionaryRecovery'
import { syncReset } from '@/store/sync'
import { clearLocalData } from './localData'
import { zmPreferenceStorage } from '@/6-shared/api/zmPreferenceStorage'
import { i18n } from '@/6-shared/localization'
import { loadSavedCurrency, setSavedCurrency } from '@/store/displayCurrency'

/** Forget the token and the data of this browser. */
export const resetSession =
  (): AppThunk<Promise<void>> => async (dispatch, getState) => {
    cancelDictionaryRecovery(getState)
    dispatch(syncReset())
    dispatch(resetData())
    dispatch(resetViews())
    dispatch(setToken(null))
    tokenStorage.clear()
    dispatch(loadSavedCurrency())
    await dispatch(clearLocalData())
  }

/**
 * Whether switching to another token could lose something here. A token alone
 * counts too: its data may still be loading from the browser storage.
 */
export function hasLocalSession({ token, data }: RootState) {
  return (
    !!token ||
    data.rootUserId !== null ||
    data.outbox.length > 0 ||
    data.journalRecoveryRequired ||
    data.outboxRecoveryReason !== null
  )
}

type TTokenOwner =
  | { failure: 'rejected' | 'unavailable' }
  | { failure?: undefined; userId: number | null }

/** Check a token and learn whose data it opens, without changing anything. */
export async function fetchTokenOwner(
  endpoint: EndpointPreference,
  token: string
): Promise<TTokenOwner> {
  try {
    // A present timestamp returns only fresh changes, so the check is light.
    const { user } = await zenmoney.fetchDiff(token, endpoint, {
      serverTimestamp: Math.floor(Date.now() / 1000),
      forceFetch: ['user'],
    })
    return { userId: user?.find(({ parent }) => !parent)?.id ?? null }
  } catch (error) {
    const rejected =
      error instanceof DiffRequestError &&
      (error.status === 401 || error.status === 403)
    return { failure: rejected ? 'rejected' : 'unavailable' }
  }
}

export const startSession =
  (endpoint: EndpointPreference, token: string): AppThunk<Promise<void>> =>
  async dispatch => {
    // Reset the previous replica only after authorization succeeds, and finish
    // persistence cleanup before installing the new session.
    await dispatch(resetSession())
    dispatch(installToken(endpoint, token))
  }

/** Use a token with the data already open here. */
export const installToken =
  (endpoint: EndpointPreference, token: string): AppThunk =>
  dispatch => {
    zmPreferenceStorage.set(endpoint)
    tokenStorage.set(token)
    dispatch(setToken(token))

    // Pull only: pushing the outbox stays a deliberate user action.
    dispatch(refreshData())
  }

export const loadBackup =
  (file: File): AppThunk<void> =>
  async (dispatch, getState) => {
    try {
      const txt = await file.text()
      const data = JSON.parse(txt)
      const converted = convertDiff.toClient(data)
      const currency = getState().displayCurrency
      tokenStorage.set(zenmoney.fakeToken)
      dispatch(setToken(zenmoney.fakeToken))
      dispatch(setSavedCurrency(currency))
      dispatch(applyServerPatch(converted))
    } catch (error) {
      console.error(error)
    }
  }

export const loadDemoData =
  (): AppThunk<Promise<void>> => async (dispatch, getState) => {
    try {
      // Demo data is a few hundred kilobytes, so it loads when the demo opens
      // rather than with the app.
      const { getDemoData } = await import('@/zerro-core/demo')
      // Another demo click or a completed login may have opened a session while
      // the chunk loaded. Only the first completed request installs demo data.
      if (getState().token) return
      const language = i18n.resolvedLanguage || i18n.language
      const locale = language.startsWith('ru') ? 'ru' : 'en'
      const diff = getDemoData({ locale })
      tokenStorage.set(zenmoney.fakeToken)
      dispatch(setToken(zenmoney.fakeToken))
      dispatch(setSavedCurrency(null))
      dispatch(applyServerPatch(diff))
    } catch (error) {
      console.error(error)
    }
  }
