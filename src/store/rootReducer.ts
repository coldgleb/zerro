import { combineReducers } from '@reduxjs/toolkit'

import account from './account'
import data from './data'
import displayCurrency from './displayCurrency'
import sync from './sync'
import token from './token'
import view from './view'
import history from './history'

export const rootReducer = combineReducers({
  account,
  data,
  sync,
  token,
  displayCurrency,
  view,
  history,
})

export type RootState = ReturnType<typeof rootReducer>
