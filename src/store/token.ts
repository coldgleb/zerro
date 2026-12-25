import type { PayloadAction } from '@reduxjs/toolkit'
import { createSlice } from '@reduxjs/toolkit'
import type { RootState } from '@/store'
import type { TToken } from '@/6-shared/types'
import { fakeToken } from '@/6-shared/api/zenmoney/fetchDiff'
import { getSignedIn } from './account'

const { reducer, actions } = createSlice({
  name: 'token',
  initialState: null as TToken,
  reducers: {
    setToken: (_, action: PayloadAction<TToken>) => action.payload,
  },
})

export default reducer

export const { setToken } = actions

export const getToken = (state: RootState) => state.token
/** Data may be shown and synced: a signed-in owner's token, or the demo. */
export const getLoginState = (state: RootState) =>
  getToken(state) === fakeToken ||
  (Boolean(getToken(state)) && getSignedIn(state))
