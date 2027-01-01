import { z } from 'zod'
import { isISOMonth } from '../../foundation/date'
import type { TISOMonth } from '../../zenmoney/primitives'
import { uniqueNames } from './matching'
import { cleanMccRanges } from './mcc'

export type TMccRange = [from: number, to: number]

const id = z.string().min(1)
const amount = z.number().finite().nonnegative()
const mccCode = z.number().int().min(0).max(9999)
const mccRange = z
  .tuple([mccCode, mccCode])
  .refine(([from, to]) => from <= to, 'Invalid MCC range')
const day = z.iso.date()
const threshold = z.number().finite().positive()
const month = z.custom<TISOMonth>(isISOMonth)
/** Amounts by the month they start in. Each holds until the next one, and zero
 * switches it off. */
const standing = z.record(z.string().refine(isISOMonth), amount)

const bonusRoundingSchema = z
  .object({
    /** Round the purchase before applying the rate, or the bonus after it. */
    base: z.enum(['purchase', 'bonus']),
    mode: z.enum(['down', 'up', 'nearest']),
    step: z.number().finite().positive(),
  })
  .strict()
export type TBonusRounding = z.infer<typeof bonusRoundingSchema>

const matcher = {
  name: z.string(),
  mcc: z.array(mccRange).transform(cleanMccRanges),
  merchants: z.array(z.string().min(1)).transform(uniqueNames),
  /** Absent means every payment account of the program. */
  accounts: z.array(id).optional(),
  from: day.optional(),
  to: day.optional(),
}

const bonusCategorySchema = z
  .object({
    ...matcher,
    /** Applies when no other selected category matches the purchase. */
    base: z.boolean().optional(),
    rounding: bonusRoundingSchema.optional(),
  })
  .strict()
export type TBonusCategory = z.infer<typeof bonusCategorySchema>

const bonusExceptionSchema = z.object(matcher).strict()
export type TBonusException = z.infer<typeof bonusExceptionSchema>

const bonusProgramSettingsSchema = z
  .object({
    name: z.string().min(1),
    /** Account that receives accruals. */
    payout: id,
    accounts: z.array(id),
    /** Rubles in one bonus unit. */
    unitRate: z.number().finite().positive(),
    unit: z.string(),
    /** Smallest transfer from the bonus account to rubles, in bonus units. */
    minTransfer: z.number().finite().positive().optional(),
    /** Overall monthly limit in bonus units. */
    standingLimit: standing.optional(),
    /** Monthly spending threshold in rubles. */
    standingThreshold: standing.optional(),
    rounding: bonusRoundingSchema,
    /** Purchases before this day are ignored. */
    start: day.optional(),
    archived: z.boolean().optional(),
    /** A store program: it serves purchases at these places from any account,
     * and a person enters every bonus. Cards, categories and terms are unused. */
    manual: z
      .object({
        merchants: z.array(z.string().min(1)).transform(uniqueNames),
      })
      .strict()
      .optional(),
  })
  .strict()
export type TBonusProgramSettings = z.infer<typeof bonusProgramSettingsSchema>

export const bonusProgramSchema = bonusProgramSettingsSchema.extend({
  categories: z.record(id, bonusCategorySchema),
  exceptions: z.record(id, bonusExceptionSchema),
})
export type TBonusProgram = z.infer<typeof bonusProgramSchema>

const bonusRateSchema = z
  .object({
    program: id,
    category: id,
    account: id.optional(),
    /** Fraction: 0.05 is 5%. */
    rate: amount.max(1),
    from: day.optional(),
    to: day.optional(),
  })
  .strict()
export type TBonusRate = z.infer<typeof bonusRateSchema>

const bonusLimitSchema = z
  .object({
    program: id,
    category: id.optional(),
    account: id.optional(),
    /** In bonus units, or in rubles for a limit on purchases. */
    amount,
    /** Limits the purchases that earn bonuses instead of the bonuses. */
    spending: z.literal(true).optional(),
    from: day.optional(),
    to: day.optional(),
  })
  .strict()
export type TBonusLimit = z.infer<typeof bonusLimitSchema>

export const bonusTermsSchema = z
  .object({
    rates: z.record(id, bonusRateSchema),
    limits: z.record(id, bonusLimitSchema),
    /** Rubles to spend in the month by program. Below that the bank pays no
     * bonuses for purchases. Set for this month alone. */
    thresholds: z.record(id, threshold).optional(),
  })
  .strict()
export type TBonusTerms = z.infer<typeof bonusTermsSchema>

export const bonusEntrySchema = z
  .object({
    program: id,
    purchases: z.array(id),
    /** Replaces the calculated bonus. Zero means nothing is accrued. */
    override: amount.optional(),
    skipLimit: z.boolean().optional(),
    /** Extra points from a bank offer, entered by a person. `override` holds
     * the amount, and the purchase is optional. */
    promo: z
      .object({ date: day, name: z.string().min(1).optional() })
      .strict()
      .optional(),
    /** Bonuses of the whole month that burned below the spending threshold.
     * The posting is an expense, and its amount is stored without a sign. */
    burn: z.literal(true).optional(),
    /** Accrual as last confirmed here, to notice edits made elsewhere. */
    posting: z
      .object({ id, account: id, amount, date: day })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    entry =>
      entry.promo
        ? entry.override !== undefined
        : !!entry.burn || entry.purchases.length > 0,
    'An entry needs a purchase or an offer amount'
  )
export type TBonusEntry = z.infer<typeof bonusEntrySchema>

export const bonusIntentSchemas = [
  z
    .object({
      type: z.literal('bonuses.patchProgram'),
      programId: id,
      set: bonusProgramSettingsSchema.partial().optional(),
      unset: z
        .array(
          z.enum([
            'start',
            'archived',
            'manual',
            'minTransfer',
            'standingLimit',
            'standingThreshold',
          ])
        )
        .optional(),
      categories: z.record(id, bonusCategorySchema.nullable()).optional(),
      exceptions: z.record(id, bonusExceptionSchema.nullable()).optional(),
    })
    .strict(),
  z
    .object({ type: z.literal('bonuses.removeProgram'), programId: id })
    .strict(),
  z
    .object({
      type: z.literal('bonuses.patchTerms'),
      month,
      rates: z.record(id, bonusRateSchema.nullable()).optional(),
      limits: z.record(id, bonusLimitSchema.nullable()).optional(),
      thresholds: z.record(id, threshold.nullable()).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('bonuses.patchEntries'),
      month,
      entries: z.record(id, bonusEntrySchema.nullable()),
    })
    .strict(),
] as const

export type TBonusIntent = z.infer<(typeof bonusIntentSchemas)[number]>
