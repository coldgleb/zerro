import { useEffect } from 'react'
import { zenmoney } from '@/6-shared/api/zenmoney'
import { accrualsToCheck } from '@/6-shared/localFlag'
import { reloadData } from '@/4-features/sync'
import { useAppDispatch, useAppSelector, type AppThunk } from '@/store'
import { getToken } from '@/store/token'

const readBack = (): AppThunk<Promise<void>> => async (dispatch, getState) => {
  await dispatch(reloadData())
  if (!getState().sync.lastResult?.isSuccessful) accrualsToCheck.set(true)
}

/** Zenmoney may answer 200 and still drop a record. Once accruals are sent,
 * read everything back, so a lost one shows up as deleted and needs review. */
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
    accrualsToCheck.set(false)
    void dispatch(readBack())
  }, [pending, sent, dispatch])
  return null
}
