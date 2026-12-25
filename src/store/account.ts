import type { PayloadAction } from '@reduxjs/toolkit'
import { createSlice } from '@reduxjs/toolkit'
import type { AppThunk, RootState } from '@/store'
import { signedInStorage } from '@/6-shared/api/account'

const { reducer, actions } = createSlice({
  name: 'account',
  initialState: () => ({ signedIn: signedInStorage.get() }),
  reducers: {
    signedInChanged: (state, action: PayloadAction<boolean>) => {
      state.signedIn = action.payload
    },
  },
})

export default reducer

export const setSignedIn =
  (signedIn: boolean): AppThunk =>
  dispatch => {
    signedInStorage.set(signedIn)
    dispatch(actions.signedInChanged(signedIn))
  }

/** Signed in to this site. A Zenmoney token may still be missing. */
export const getSignedIn = (state: RootState) => state.account.signedIn
