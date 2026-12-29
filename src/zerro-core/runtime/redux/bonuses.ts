import { useAppSelector } from '@/store'
import type { AppThunk, RootState } from '@/store'
import { getReplicaWriteBlocked } from '@/store/data'
import { selectIsHistoryPointVisible } from '@/store/history'
import {
  compileAccrueBonuses,
  compileAdoptIncome,
  compileConfirmBareMccs,
  compileCreateBonusAccount,
  compileDeclineBonuses,
  compileEditBonus,
  compileImportRules,
  compileMergeAccruals,
  compileRemovePromo,
  compileResolveBonus,
  compileSavePromo,
  compileSetPlaceMcc,
  compileSetPurchaseMcc,
  compileSettleBonuses,
  getPlaceMccs,
  getPurchasePlace,
  isMcc,
  type TBonusBundle,
  type TBonusEdit,
  type TBonusIntent,
  type TBonusItem,
  type TBonusPromo,
  type TNewBonusAccount,
} from '../../internal/domain/zerro'
import { normalizePayee } from '../../internal/domain/zenmoney/entities/merchants'
import { prepareZerro } from '../../internal/domain/zerro/operations/prepare'
import { executeReduxCommandWithStatus } from './executeCommand'
import { readBonusContext } from './bonusSettlement'
import { fromGraph, graph } from './graph'
import { selectData } from './state'

export const selectPrograms = fromGraph(graph.bonusPrograms)
export const selectTerms = fromGraph(graph.bonusTerms)
export const selectPlan = fromGraph(graph.bonusPlan)
export const usePrograms = () => useAppSelector(selectPrograms)
export const useTerms = () => useAppSelector(selectTerms)
export const usePlan = () => useAppSelector(selectPlan)

const readContext = (state: RootState) => readBonusContext(selectData(state))

/** Accrue what arrived with a sync. It stays silent while nothing can be
 * written, and undone accruals stay undone while they can be redone. */
export const settle = (): AppThunk => (dispatch, getState) => {
  const state = getState()
  if (
    getReplicaWriteBlocked(state) ||
    selectIsHistoryPointVisible(state) ||
    state.data.redo.length
  )
    return
  dispatch(
    executeReduxCommandWithStatus(
      (state, ctx) => compileSettleBonuses(readContext(state), null, ctx),
      { label: { verb: 'bonuses-accrued' } }
    )
  )
}

export const decline = (itemIds: string[]) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileDeclineBonuses(readContext(state), itemIds, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const accrue = (itemIds: string[]) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileAccrueBonuses(readContext(state), itemIds, ctx),
    { label: { verb: 'bonuses-accrued' } }
  )

export const edit = (itemId: string, change: TBonusEdit) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileEditBonus(readContext(state), itemId, change, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const resolve = (itemId: string, decision: 'keep' | 'recalculate') =>
  executeReduxCommandWithStatus(
    (state, ctx) =>
      compileResolveBonus(readContext(state), itemId, decision, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const merge = (itemId: string) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileMergeAccruals(readContext(state), itemId, ctx),
    { label: { verb: 'bonus-edited' } }
  )

/** Without an id it adds a new offer. */
export const savePromo = (itemId: string | null, promo: TBonusPromo) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileSavePromo(readContext(state), itemId, promo, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const adoptIncome = (transactionId: string) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileAdoptIncome(readContext(state), transactionId, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const removePromo = (itemId: string) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileRemovePromo(readContext(state), itemId, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const setMcc = (
  itemId: string,
  mcc: number,
  scope: 'place' | 'purchase'
) =>
  executeReduxCommandWithStatus(
    (state, ctx) =>
      compileSetPurchaseMcc(readContext(state), itemId, mcc, scope, ctx),
    { label: { verb: 'bonus-edited' } }
  )

export const confirmBareMccs = (transactionIds: string[]) =>
  executeReduxCommandWithStatus(
    state => compileConfirmBareMccs(selectData(state), transactionIds),
    { label: { verb: 'bonus-edited' } }
  )

/** Creates the place when only purchases or rules name it. */
export const setPlaceMcc = (title: string, mcc: number) =>
  executeReduxCommandWithStatus(
    (state, ctx) => compileSetPlaceMcc(selectData(state), title, mcc, ctx),
    { label: { verb: 'bonus-edited' } }
  )

/** The place of a purchase and the code this place keeps. */
export const usePurchasePlace = (item: TBonusItem) => {
  const data = useAppSelector(selectData)
  const place = getPurchasePlace(data, item)
  if (!place) return null
  const mcc = place.id
    ? data.merchant[place.id].mcc
    : getPlaceMccs(data.merchant).get(normalizePayee(place.title))
  return { title: place.title, mcc: isMcc(mcc) ? mcc : undefined }
}

/** Several documents change in one undo step, together with the bonus account
 * that they need. */
export const patchRules = (
  intents: TBonusIntent[],
  newAccount?: TNewBonusAccount
) =>
  executeReduxCommandWithStatus(
    (state, ctx) => {
      const data = selectData(state)
      const rules = prepareZerro(data, intents, ctx)
      if (!newAccount) return rules
      // The account goes first: accruals of the program are written to it.
      const account = compileCreateBonusAccount(data, newAccount, ctx)
      return { operations: [...account.operations, ...rules.operations] }
    },
    { label: { verb: 'bonus-rules-changed' } }
  )

export const selectEntries = fromGraph(graph.bonusEntries)

/** Everything a rules file needs from the current state. */
export const selectRules = (state: RootState) => ({
  programs: selectPrograms(state),
  terms: selectTerms(state),
  entries: selectEntries(state),
})

export const importBundle = (bundle: TBonusBundle) =>
  executeReduxCommandWithStatus(
    (state, ctx) =>
      compileImportRules(selectData(state), bundle, selectRules(state), ctx),
    { label: { verb: 'bonus-rules-imported' } }
  )

export {
  bonusBundleSchema as bundleSchema,
  compileCopyTerms as getCopyIntent,
  compileSetStanding as getStandingIntents,
  getBareMccs,
  getOwnMcc,
  getPlaceMccs,
  getMonthTerms,
  getStandingState,
  getTermsPrograms,
  getUsualAmount,
  isInMonth,
  isOverallLimit,
  normalizeName,
  cleanMccRanges,
  uniqueNames,
  toBonusBundle as toBundle,
  formatMcc,
  formatMccRanges,
  isAccruable,
  isBacklog,
  parseMccRanges,
  quoteBonuses as quote,
  toRubles,
} from '../../internal/domain/zerro'
export type {
  TBareMcc,
  TBonusBundle,
  TBonusCategory,
  TBonusException,
  TBonusIntent,
  TBonusItem,
  TBonusLimit,
  TBonusPlan,
  TBonusProgram,
  TBonusProgramSettings,
  TBonusPromo,
  TBonusQuote,
  TBonusRate,
  TBonusRounding,
  TBonusTerms,
  TMccRange,
  TStandingKind,
} from '../../internal/domain/zerro'
