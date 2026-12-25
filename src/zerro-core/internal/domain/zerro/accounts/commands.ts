import type { TDataStore } from '../../zenmoney/model/store'
import { ZERRO_DATA_ACCOUNT_NAME } from '../../../../constants'
import type { TIntentPatch } from '../../zenmoney/model/store'
import type { TCompiled, TCoreContext } from '../../../../types'
import {
  AccountType,
  makeAccount,
  type TAccount,
  type TAccountId,
} from '../../zenmoney/entities/accounts'
import { entityOperations } from '../../zenmoney/operations'
import { getRootUser } from '../../zenmoney/entities/users'
import { getZerroDataAccountId } from './read'

export function compileEnsureZerroDataAccount(
  data: TDataStore,
  ctx: TCoreContext
): { patch: TIntentPatch; receipt: { accountId: TAccountId } } {
  const existingId = getZerroDataAccountId(data.account)
  if (existingId) return { patch: {}, receipt: { accountId: existingId } }

  const user = getRootUser(data.user)
  if (!user) throw new Error('No root user')

  const account = makeAccount(
    {
      title: ZERRO_DATA_ACCOUNT_NAME,
      user: user.id,
      instrument: user.currency,
    },
    ctx
  )

  return {
    patch: { account: [account] },
    receipt: { accountId: account.id },
  }
}

export type TNewBonusAccount = Pick<TAccount, 'id' | 'title' | 'company'> & {
  /** In rubles, before the first accrual. */
  startBalance: number
}

/** Bonuses are accrued in rubles. They are not money yet, so the account stays
 * out of the total balance. */
export function compileCreateBonusAccount(
  data: TDataStore,
  account: TNewBonusAccount,
  ctx: TCoreContext
): TCompiled {
  const user = getRootUser(data.user)
  if (!user) throw new Error('No root user')
  const ruble = Object.values(data.instrument).find(
    ({ shortTitle }) => shortTitle === 'RUB'
  )
  const created = makeAccount(
    {
      ...account,
      type: AccountType.Checking,
      user: user.id,
      instrument: ruble?.id ?? user.currency,
      inBalance: false,
    },
    ctx
  )
  return { operations: entityOperations(data, { account: [created] }) }
}
