import {
  applyPatch,
  dataEntityKeys,
  isSameEntityFieldValue,
  type TDataEntityKey,
  type TDataStore,
} from '../../domain/zenmoney'
import {
  isPurgedByAmounts,
  materializeCommand,
  materializePrimaryCommand,
  type TCommand,
} from '../materialization'
import { summaryKeyFor, type TChangeSummaryKey } from './changeSummary'

type TRow = { id: string | number; deleted?: boolean; [field: string]: unknown }

export type TEntityChange = {
  /** What the row means to a person: hidden data has its own keys. */
  key: TChangeSummaryKey
  entity: TDataEntityKey
  id: string | number
  kind: 'created' | 'updated' | 'removed'
  before?: TRow
  after?: TRow
  /** Changed fields of an updated row. */
  fields: string[]
}

const technicalFields = new Set(['id', 'user', 'changed', 'created', 'deleted'])

/** What each pending command changed when it was applied. Predicted effects,
 * such as an account balance after a new transaction, are left out. */
export function listOutboxChanges(
  base: TDataStore,
  outbox: readonly TCommand[]
): TEntityChange[][] {
  let current = base
  return outbox.map(command => {
    const patch = materializePrimaryCommand(current, command)
    const changes: TEntityChange[] = []
    dataEntityKeys.forEach(entity => {
      const rows = current[entity] as unknown as Record<string, TRow>
      patch[entity]?.forEach(row => {
        const after = row as unknown as TRow
        const before = rows[row.id]
        const key = summaryKeyFor(entity, after)
        if (key) changes.push(toChange(key, entity, before, after))
      })
    })
    patch.deletion?.forEach(({ object, id }) => {
      const entity = object as TDataEntityKey
      const before = (current[entity] as unknown as Record<string, TRow>)[id]
      const key = before ? summaryKeyFor(entity, before) : entity
      if (key)
        changes.push({ key, entity, id, kind: 'removed', before, fields: [] })
    })
    current = applyPatch(current, materializeCommand(current, command))
    return changes
  })
}

function toChange(
  key: TChangeSummaryKey,
  entity: TDataEntityKey,
  before: TRow | undefined,
  after: TRow
): TEntityChange {
  const removed =
    after.deleted === true ||
    (entity === 'transaction' &&
      isPurgedByAmounts(
        after as unknown as { income: number; outcome: number }
      ))
  const created = !before || (before.deleted === true && !removed)
  return {
    key,
    entity,
    id: after.id,
    kind: removed ? 'removed' : created ? 'created' : 'updated',
    before,
    after,
    fields:
      removed || created
        ? []
        : Object.keys(after).filter(
            field =>
              !technicalFields.has(field) &&
              !isSameEntityFieldValue(
                entity as Parameters<typeof isSameEntityFieldValue>[0],
                field,
                before[field],
                after[field]
              )
          ),
  }
}
