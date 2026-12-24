/** Revert a chosen command while keeping the later ones that do not need it. */
import {
  applyPatch,
  dataEntityKeys,
  type TDataStore,
  type TNormalizedPatch,
} from '../../domain/zenmoney'
import { validateDataStore } from '../../domain/zenmoney/model/validateStore'
import { findDocument } from '../../domain/zerro/operations/prepare'
import { materializeCommand, type TCommand } from '../materialization'
import { replayOutbox, type TOutboxState } from './outbox'

/** Ascending indexes to revert: the chosen command and the later ones that
 * cannot stand without it, such as an edit of a transaction it created. */
export function planOutboxRevert(
  base: TDataStore,
  outbox: readonly TCommand[],
  index: number
): number[] {
  if (!Number.isInteger(index) || index < 0 || index >= outbox.length)
    throw new Error('Outbox revert target is out of range')

  const plan = collectDependents(base, outbox, index, false)
  const rest = outbox.filter((_, position) => !plan.includes(position))
  if (validateDataStore(replayOutbox(base, rest)).ok) return plan
  // An issue that was there before is not caused by the revert.
  if (!validateDataStore(replayOutbox(base, outbox)).ok) return plan
  // Checking references after every command is slow, so only do it when needed.
  return collectDependents(base, outbox, index, true)
}

/** Move commands to redo so that repeated redo reapplies them oldest first. */
export function revertOutbox(
  outbox: readonly TCommand[],
  redo: readonly TCommand[],
  indexes: readonly number[]
): TOutboxState {
  const reverted = new Set(indexes)
  return {
    outbox: outbox.filter((_, index) => !reverted.has(index)),
    redo: [
      ...redo,
      ...outbox.filter((_, index) => reverted.has(index)).reverse(),
    ],
  }
}

function collectDependents(
  base: TDataStore,
  outbox: readonly TCommand[],
  index: number,
  validate: boolean
): number[] {
  const reverted: number[] = []
  const absentIds = new Set<string>()
  let original = replayOutbox(base, outbox.slice(0, index))
  let next = original

  for (let position = index; position < outbox.length; position++) {
    const command = outbox[position]
    const patch = materializeCommand(original, command)
    const applied =
      position === index ||
      dependsOnReverted(original, next, command, absentIds)
        ? null
        : applyIndependent(next, command, patch, validate)
    if (applied) next = applied
    else {
      reverted.push(position)
      addCreatedIds(absentIds, original, command, patch)
    }
    original = applyPatch(original, patch)
  }
  return reverted
}

function applyIndependent(
  current: TDataStore,
  command: TCommand,
  originalPatch: TNormalizedPatch,
  validate: boolean
): TDataStore | null {
  try {
    const patch = materializeCommand(current, command)
    // Nothing left to send: keeping it would only inflate the pending count.
    if (!Object.keys(patch).length && Object.keys(originalPatch).length)
      return null
    const applied = applyPatch(current, patch)
    return validate && !validateDataStore(applied).ok ? null : applied
  } catch {
    return null
  }
}

function dependsOnReverted(
  original: TDataStore,
  next: TDataStore,
  command: TCommand,
  absentIds: ReadonlySet<string>
): boolean {
  return command.operations.some(operation => {
    // Changing one rate needs the full month document it was made against.
    if (
      operation.type === 'fxRates.patch' &&
      findDocument(original, operation) &&
      !findDocument(next, operation)
    )
      return true
    return mentions(operation, absentIds)
  })
}

function addCreatedIds(
  ids: Set<string>,
  before: TDataStore,
  command: TCommand,
  patch: TNormalizedPatch
): void {
  dataEntityKeys.forEach(key => {
    const rows = before[key] as Record<string | number, unknown>
    patch[key]?.forEach(({ id }) => {
      if (rows[id] === undefined) ids.add(String(id))
    })
  })
  command.operations.forEach(operation => {
    if (
      operation.type === 'bonuses.patchProgram' &&
      !findDocument(before, operation)
    )
      ids.add(operation.programId)
  })
}

/** Ids appear as values, record keys and envelope ids such as `tag#<id>`.
 * Reserved storage ids are recreated on demand and never form a dependency. */
function mentions(value: unknown, ids: ReadonlySet<string>): boolean {
  if (typeof value === 'string')
    return ids.has(value) || ids.has(value.slice(value.indexOf('#') + 1))
  if (Array.isArray(value)) return value.some(item => mentions(item, ids))
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(
    ([key, item]) =>
      key !== 'storage' && (mentions(key, ids) || mentions(item, ids))
  )
}
