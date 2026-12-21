import type { ZodType } from 'zod'
import type { ById, ByMonth } from '../../foundation/types'
import type { TISOMonth } from '../../zenmoney/primitives'
import type { TReminder } from '../../zenmoney/entities/reminders'
import {
  getKeyedHiddenData,
  getMonthlyHiddenData,
  HiddenDataType,
} from '../hidden-data'
import {
  bonusEntrySchema,
  bonusProgramSchema,
  bonusTermsSchema,
  type TBonusEntry,
  type TBonusProgram,
  type TBonusTerms,
} from './types'

export type TStoredBonusEntry = TBonusEntry & { id: string; month: TISOMonth }

export function getBonusPrograms(
  reminders: ById<TReminder>
): Record<string, TBonusProgram> {
  return keepValid(
    getKeyedHiddenData(reminders, HiddenDataType.BonusProgram),
    bonusProgramSchema
  )
}

export function getBonusTerms(
  reminders: ById<TReminder>
): ByMonth<TBonusTerms> {
  const stored = getMonthlyHiddenData<Partial<TBonusTerms>>(
    reminders,
    HiddenDataType.BonusTerms
  )
  return keepValid(
    Object.fromEntries(
      Object.entries(stored).map(([month, terms]) => [
        month,
        { rates: {}, limits: {}, ...terms },
      ])
    ),
    bonusTermsSchema
  )
}

export function getBonusEntries(
  reminders: ById<TReminder>
): TStoredBonusEntry[] {
  const stored = getMonthlyHiddenData<Record<string, unknown>>(
    reminders,
    HiddenDataType.BonusEntries
  )
  return Object.entries(stored).flatMap(([month, entries]) =>
    Object.entries(keepValid(entries ?? {}, bonusEntrySchema)).map(
      ([id, entry]) => ({ ...entry, id, month: month as TISOMonth })
    )
  )
}

/** A document written by a newer version must not break the whole app. */
function keepValid<T>(
  documents: Record<string, unknown>,
  schema: ZodType<T>
): Record<string, T> {
  const result: Record<string, T> = {}
  for (const [key, value] of Object.entries(documents)) {
    const parsed = schema.safeParse(value)
    if (parsed.success) result[key] = parsed.data
    else console.warn('Skipped an unreadable bonus document', key)
  }
  return result
}
