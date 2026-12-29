export {
  applyChangesToTransaction as update,
  bulkEditTransactions as bulkEdit,
  canSplitTransaction as selectCanSplit,
  combineTransactionsToIncome as combineToIncome,
  combineTransactionsToOutcome as combineToOutcome,
  createPosting,
  createTransfer,
  deleteTransactions as remove,
  deleteTransactionsPermanently as removePermanently,
  mergeTransactionsAsTransfer as mergeAsTransfer,
  recreateTransaction as recreate,
  restoreTransaction as restore,
  setTransactionsViewed as setViewed,
  splitTransaction as split,
} from './commands'
export type {
  TCreateMerchantReference,
  TCreatePostingInput,
  TCreateTransferInput,
  TOriginalAmount,
  TSplitPart,
} from '../../internal/domain/zenmoney/entities/transactions'
import { useCallback } from 'react'
import { useAppSelector } from '@/store'
import type { RootState } from '@/store'
import { getTransactionType } from '../../internal/domain/zenmoney/entities/transactions'
import { fromGraph, graph } from './graph'
import { selectData } from './state'
import * as accounts from './accounts'

export const selectAll = (state: RootState) => selectData(state).transaction
export const selectIds = fromGraph(graph.transactionIds)
export const selectHistory = fromGraph(graph.transactionsHistory)
export const selectHistoryStart = fromGraph(graph.historyStart)
export const selectQueryContext = fromGraph(graph.transactionQueryContext)
export const useType = () => {
  const debtAccountId = useAppSelector(accounts.selectDebtAccountId)
  return useCallback(
    (transaction: Parameters<typeof getTransactionType>[0]) =>
      getTransactionType(transaction, debtAccountId),
    [debtAccountId]
  )
}
export {
  compareTransactionDates,
  getSplitRemainder,
  getTransactionPayeeName as getPayeeName,
  getTransactionType as getType,
  isTransactionViewed as isViewed,
  TrType,
} from '../../internal/domain/zenmoney/entities/transactions'
export {
  compileTransactionQuery as compileQuery,
  normalizeDateFilter,
  changedPeriods,
  unlistedMerchant,
  type TChangedPeriod,
  TrFilterMode,
  TrFilterType,
  type TTransactionFilterClause,
  type TTransactionQuery,
  type TTransactionQueryContext,
} from '../../internal/domain/zerro'

export { getTransactionCombination as getCombination } from '../../internal/domain/zenmoney/entities/transactions/combination'
