import { useEffect } from 'react'
import { safeLocalStorage } from '@/6-shared/api/browserStorage'
import { zenmoney } from '@/6-shared/api/zenmoney'
import { toISODate } from '@/6-shared/helpers/date'
import { accrualsToCheck } from '@/6-shared/localFlag'
import { reloadData } from '@/4-features/sync'
import { useAppDispatch, useAppSelector, type AppThunk } from '@/store'
import { getToken } from '@/store/token'
import { core } from '@/zerro-core/redux'

const checkedOnKey = 'accrualsCheckedOn'

const readBack = (): AppThunk<Promise<void>> => async (dispatch, getState) => {
  await dispatch(reloadData())
  if (getState().sync.lastResult?.isSuccessful)
    safeLocalStorage.setItem(checkedOnKey, toISODate(new Date()))
  else accrualsToCheck.set(true)
}

/** Purchases arrive with a sync, and their bonuses are accrued right after
 * it, while this device has what other devices have written. */
export function BonusSettlement() {
  const dispatch = useAppDispatch()
  const syncedAt = useAppSelector(({ sync }) =>
    sync.status.kind === 'idle' && sync.lastResult?.isSuccessful
      ? sync.lastResult.finishedAt
      : null
  )
  useEffect(() => {
    if (syncedAt !== null) dispatch(core.bonuses.settle())
  }, [syncedAt, dispatch])
  return null
}

/** Zenmoney may answer 200 and still drop a record. Once accruals are sent,
 * read everything back, so a lost one shows up as deleted and needs review.
 * A full reload is heavy, so once a day is enough. */
export function AccrualCheck() {
  const dispatch = useAppDispatch()
  const pending = accrualsToCheck.use()
  const sent = useAppSelector(
    state =>
      state.sync.status.kind === 'idle' &&
      // A failed check waits for the next successful sync instead of looping.
      !!state.sync.lastResult?.isSuccessful &&
      !state.data.outbox.length &&
      getToken(state) !== zenmoney.fakeToken
  )
  useEffect(() => {
    if (!pending || !sent) return
    if (safeLocalStorage.getItem(checkedOnKey) === toISODate(new Date())) return
    accrualsToCheck.set(false)
    void dispatch(readBack())
  }, [pending, sent, dispatch])
  return null
}
