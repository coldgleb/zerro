import type {
  TDataStore,
  TIntentPatch,
} from '../../domain/zenmoney/model/store'
import { compileSetTagBudget } from '../../domain/zenmoney/entities/budgets'
import { compileDeleteReminder } from '../../domain/zenmoney/entities/reminders'
import { envId, EnvType } from '../../domain/zerro/envelope-id'
import { getZerroDataAccountId } from '../../domain/zerro/accounts/read'
import {
  compileSetKeyedHiddenData,
  compileSetMonthlyHiddenData,
  compileSetSimpleHiddenData,
  compileResetMonthlyHiddenData,
  parseHiddenDataComment,
  mergePatches,
} from '../../domain/zerro/hidden-data'
import {
  documentFor,
  findDocument,
} from '../../domain/zerro/operations/prepare'
import type { TZerroOperation } from '../../domain/zerro/operations/types'

export function materializeZerro(
  data: TDataStore,
  operation: TZerroOperation,
  issuedAt: number
): TIntentPatch {
  const { type, month, key } = documentFor(operation)
  const reminder = findDocument(data, operation)
  const previous = reminder ? parseHiddenDataComment(reminder.comment) : null
  const payload = { ...((previous?.payload ?? {}) as Record<string, unknown>) }
  const dataAccount = getZerroDataAccountId(data.account)
  const ids = dataAccount
    ? [operation.storage.reminderId]
    : [operation.storage.accountId, operation.storage.reminderId]
  const ctx = {
    now: () => issuedAt,
    uuid: () => {
      const id = ids.shift()
      if (!id) throw new Error('Missing reserved storage ID')
      return id
    },
  }
  let native: TIntentPatch = {}
  switch (operation.type) {
    case 'budgets.set': {
      const tags = operation.values.filter(
        value =>
          operation.nativeTags &&
          envId.parse(value.envelopeId).type === EnvType.Tag
      )
      native = compileSetTagBudget(
        data,
        tags.map(value => ({
          month: operation.month,
          tag:
            envId.parse(value.envelopeId).id === 'null'
              ? null
              : envId.parse(value.envelopeId).id,
          value: value.amount,
        }))
      )
      for (const value of operation.values) {
        if (tags.includes(value)) continue
        if (value.amount === 0) delete payload[value.envelopeId]
        else payload[value.envelopeId] = value.amount
      }
      break
    }
    case 'goals.set':
      payload[operation.envelopeId] = operation.goal
      break
    case 'goals.stop':
      payload[operation.envelopeId] = null
      break
    case 'goals.clearOverride':
      delete payload[operation.envelopeId]
      break
    case 'envelopes.patchMeta': {
      const fields = patchFields(payload[operation.envelopeId], operation)
      if (!Object.keys(fields).length && !payload[operation.envelopeId])
        return {}
      payload[operation.envelopeId] = { ...fields, id: operation.envelopeId }
      break
    }
    case 'settings.patch':
      return write(patchFields(payload, operation))
    case 'fxRates.patch': {
      const rates = patchFields(payload.rates, operation)
      if (JSON.stringify(rates) === JSON.stringify(payload.rates ?? {}))
        return {}
      return write({ ...payload, rates, date: month, changed: issuedAt })
    }
    case 'fxRates.setQuote': {
      const { code, quoteCode, quotePerUnit, initialRates, fallbackQuoteRate } =
        operation
      // A concurrent writer may have created the month in another base.
      const rates = reminder
        ? ((payload.rates as Record<string, number> | undefined) ?? {})
        : initialRates
      const quoteRate =
        rates[quoteCode] > 0 ? rates[quoteCode] : fallbackQuoteRate
      const rate = quotePerUnit * quoteRate
      if (!Number.isFinite(rate) || rate <= 0)
        throw new Error('Unrepresentable FX quote')
      if (reminder && rates[code] === rate && rates[quoteCode] === quoteRate)
        return {}
      return write({
        ...payload,
        date: month,
        changed: issuedAt,
        rates: { ...rates, [quoteCode]: quoteRate, [code]: rate },
      })
    }
    case 'bonuses.patchProgram': {
      const { categories, exceptions } = operation
      return write({
        ...patchFields(payload, operation),
        categories: patchRecord(payload.categories, categories),
        exceptions: patchRecord(payload.exceptions, exceptions),
      })
    }
    case 'bonuses.removeProgram':
      return reminder ? compileDeleteReminder(data.reminder, reminder.id) : {}
    case 'bonuses.patchTerms': {
      const { rates, limits, thresholds } = operation
      return write({
        ...payload,
        rates: patchRecord(payload.rates, rates),
        limits: patchRecord(payload.limits, limits),
        ...(thresholds && {
          thresholds: patchRecord(payload.thresholds, thresholds),
        }),
      })
    }
    case 'bonuses.patchEntries':
      return write(patchRecord(payload, operation.entries))
    case 'fxRates.reset':
      return compileResetMonthlyHiddenData(data, type, month!)
  }
  return mergePatches(native, write(payload))

  function write(value: object): TIntentPatch {
    if (JSON.stringify(value) === JSON.stringify(previous?.payload ?? {}))
      return {}
    if (!reminder && data.reminder[operation.storage.reminderId])
      throw new Error('Reserved reminder ID is occupied')
    if (!dataAccount && data.account[operation.storage.accountId])
      throw new Error('Reserved account ID is occupied')
    const patch =
      key !== undefined
        ? compileSetKeyedHiddenData(data, type, value, key, ctx)
        : month
          ? compileSetMonthlyHiddenData(data, type, value, month, ctx)
          : compileSetSimpleHiddenData(data, type, value, ctx)
    if (previous && patch.reminder)
      patch.reminder = patch.reminder.map(row => ({
        id: row.id,
        comment: JSON.stringify({ ...previous, payload: value }),
      }))
    return patch
  }
}
/** A null value removes its entry. */
function patchRecord(
  current: unknown,
  patch: Record<string, unknown> | undefined
): Record<string, unknown> {
  const value = { ...(current as Record<string, unknown> | undefined) }
  for (const [id, item] of Object.entries(patch ?? {})) {
    if (item === null) delete value[id]
    else value[id] = item
  }
  return value
}
function patchFields(
  current: unknown,
  operation: { set?: object; unset?: string[] }
): Record<string, unknown> {
  const value = { ...((current ?? {}) as object), ...operation.set } as Record<
    string,
    unknown
  >
  for (const key of operation.unset ?? []) delete value[key]
  return value
}
