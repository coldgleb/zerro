import { captureError } from '@/6-shared/diagnostics'
import {
  compileSettleBonuses,
  type TBonusContext,
} from '../../internal/domain/zerro'
import type { TDataStore } from '../../internal/domain/zenmoney/model/store'
import type { TNormalizedPatch } from '../../internal/domain/zenmoney'
import { applyPatch } from '../../replica'
import type { TCoreContext, TOperation } from '../../types'
import { graph } from './graph'

export const readBonusContext = (data: TDataStore): TBonusContext => ({
  data,
  plan: graph.bonusPlan(data),
  programs: graph.bonusPrograms(data),
})

/** Accruals that follow from a user command. They join it, so that one undo
 * takes back the edit together with its bonuses. */
export function getBonusOperations(
  data: TDataStore,
  patch: TNormalizedPatch,
  ctx: TCoreContext
): TOperation[] {
  if (!affectsBonuses(patch)) return []
  try {
    const before = readBonusContext(data)
    const after = readBonusContext(applyPatch(data, patch))
    if (!Object.keys(after.programs).length) return []
    return compileSettleBonuses(after, before, ctx).operations
  } catch (error) {
    // A failed accrual must not cost the user their own edit.
    captureError(error instanceof Error ? error : new Error(String(error)))
    return []
  }
}

const affectsBonuses = (patch: TNormalizedPatch) =>
  !!patch.transaction?.length ||
  !!patch.merchant?.length ||
  // A category tells a refund from other incomes.
  !!patch.tag?.length ||
  !!patch.deletion?.length ||
  !!patch.reminder?.some(({ comment }) => comment?.includes('"bonus'))
