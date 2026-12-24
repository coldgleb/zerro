import { useAppSelector } from '@/store'
import type { RootState } from '@/store'
import {
  compileAccrueBonuses,
  compileAdoptIncome,
  compileEditBonus,
  compileImportRules,
  compileRemovePromo,
  compileResolveBonus,
  compileSavePromo,
  compileSetPurchaseMcc,
  type TBonusBundle,
  type TBonusEdit,
  type TBonusIntent,
  type TBonusPromo,
} from '../../internal/domain/zerro'
import { prepareZerro } from '../../internal/domain/zerro/operations/prepare'
import { executeReduxCommandWithStatus } from './executeCommand'
import { fromGraph, graph } from './graph'
import { selectData } from './state'

export const selectPrograms = fromGraph(graph.bonusPrograms)
export const selectTerms = fromGraph(graph.bonusTerms)
export const selectPlan = fromGraph(graph.bonusPlan)
export const usePrograms = () => useAppSelector(selectPrograms)
export const useTerms = () => useAppSelector(selectTerms)
export const usePlan = () => useAppSelector(selectPlan)

const readContext = (state: RootState) => {
  const data = selectData(state)
  return {
    data,
    plan: graph.bonusPlan(data),
    programs: graph.bonusPrograms(data),
  }
}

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

export const setMcc = (itemId: string, mcc: number) =>
  executeReduxCommandWithStatus(
    state => compileSetPurchaseMcc(readContext(state), itemId, mcc),
    { label: { verb: 'bonus-edited' } }
  )

/** Several documents change in one undo step. */
export const patchRules = (intents: TBonusIntent[]) =>
  executeReduxCommandWithStatus(
    (state, ctx) => prepareZerro(selectData(state), intents, ctx),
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
  getTermsPrograms,
  isInMonth,
  normalizeName,
  cleanMccRanges,
  uniqueNames,
  toBonusBundle as toBundle,
  formatMcc,
  formatMccRanges,
  isAccruable,
  parseMccRanges,
  quoteBonuses as quote,
  toRubles,
} from '../../internal/domain/zerro'
export type {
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
} from '../../internal/domain/zerro'
