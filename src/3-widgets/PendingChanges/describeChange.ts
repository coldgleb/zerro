import type { TFunction } from 'i18next'
import type { TDataStore, TISODate } from '@/6-shared/types'
import { formatDate } from '@/6-shared/helpers/date'
import { formatMoney } from '@/6-shared/helpers/money'
import { entityLabelKeys } from '@/6-shared/localization/entityLabels'
import type { TEntityChange } from '@/zerro-core/replica'

type TRow = NonNullable<TEntityChange['after']>
type TDescriptionContext = {
  t: TFunction<['pendingChanges', 'settings']>
  /** Searched in order, so an entity deleted locally still has a name. */
  stores: TDataStore[]
}

export type TChangeDescription = {
  title: string
  meta: string
  lines: string[]
}

type TField = {
  label:
    | 'amount'
    | 'account'
    | 'date'
    | 'tag'
    | 'payee'
    | 'comment'
    | 'viewed'
    | 'title'
    | 'inBalance'
    | 'archive'
    | 'startBalance'
    | 'creditLimit'
    | 'parent'
    | 'income'
    | 'outcome'
  /** Stored fields that one line covers. */
  fields: string[]
  format: (row: TRow, ctx: TDescriptionContext) => string
}

const text = (field: string) => (row: TRow) => String(row[field] ?? '')
const flag =
  (field: string) =>
  (row: TRow, { t }: TDescriptionContext) =>
    t(row[field] ? 'pendingChanges:yes' : 'pendingChanges:no')
const accountMoney = (field: string) => (row: TRow, ctx: TDescriptionContext) =>
  money(ctx, row[field], row.instrument)

const fieldsByEntity: Partial<Record<TEntityChange['entity'], TField[]>> = {
  transaction: [
    {
      label: 'amount',
      fields: ['income', 'outcome', 'incomeInstrument', 'outcomeInstrument'],
      format: transactionAmount,
    },
    {
      label: 'account',
      fields: ['incomeAccount', 'outcomeAccount'],
      format: transactionAccounts,
    },
    {
      label: 'date',
      fields: ['date'],
      format: row => day(row.date),
    },
    { label: 'tag', fields: ['tag'], format: transactionTags },
    { label: 'payee', fields: ['merchant', 'payee'], format: payee },
    { label: 'comment', fields: ['comment'], format: text('comment') },
    { label: 'viewed', fields: ['viewed'], format: flag('viewed') },
  ],
  account: [
    { label: 'title', fields: ['title'], format: text('title') },
    { label: 'inBalance', fields: ['inBalance'], format: flag('inBalance') },
    { label: 'archive', fields: ['archive'], format: flag('archive') },
    {
      label: 'startBalance',
      fields: ['startBalance'],
      format: accountMoney('startBalance'),
    },
    {
      label: 'creditLimit',
      fields: ['creditLimit'],
      format: accountMoney('creditLimit'),
    },
  ],
  tag: [
    { label: 'title', fields: ['title'], format: text('title') },
    {
      label: 'parent',
      fields: ['parent'],
      format: (row, ctx) => titleOf(ctx, 'tag', row.parent),
    },
    { label: 'archive', fields: ['archive'], format: flag('archive') },
  ],
  merchant: [{ label: 'title', fields: ['title'], format: text('title') }],
  budget: [
    {
      label: 'income',
      fields: ['income'],
      format: row => formatMoney(Number(row.income), null, 'ifAny'),
    },
    {
      label: 'outcome',
      fields: ['outcome'],
      format: row => formatMoney(Number(row.outcome), null, 'ifAny'),
    },
  ],
}

export function describeChange(
  change: TEntityChange,
  ctx: TDescriptionContext
): TChangeDescription {
  const { t } = ctx
  const row = change.after ?? change.before
  const known = (!isHiddenData(change) && fieldsByEntity[change.entity]) || []
  const covered = new Set(known.flatMap(field => field.fields))
  const lines =
    change.kind === 'updated'
      ? known.flatMap(field => {
          if (!field.fields.some(name => change.fields.includes(name)))
            return []
          const empty = t('pendingChanges:noValue')
          const before = field.format(change.before!, ctx) || empty
          const after = field.format(change.after!, ctx) || empty
          // A linked place can replace the same free text.
          if (before === after) return []
          return [
            `${t(`pendingChanges:field_${field.label}`)}: ${before} → ${after}`,
          ]
        })
      : []
  if (
    change.kind === 'updated' &&
    !isHiddenData(change) &&
    (!lines.length || change.fields.some(name => !covered.has(name)))
  )
    lines.push(t('pendingChanges:otherFields'))

  const details =
    row && change.entity === 'transaction'
      ? [transactionAmount(row, ctx), day(row.date)]
      : []
  return {
    title: changeTitle(change, row, ctx),
    meta: [t(`pendingChanges:${change.kind}`), ...details]
      .filter(Boolean)
      .join(' · '),
    lines,
  }
}

/** Zerro keeps its own documents in reminders; their raw fields mean nothing. */
function isHiddenData(change: TEntityChange): boolean {
  return change.key !== change.entity
}

function changeTitle(
  change: TEntityChange,
  row: TRow | undefined,
  ctx: TDescriptionContext
): string {
  const { t } = ctx
  const labelKey = entityLabelKeys.find(([key]) => key === change.key)![1]
  const kindOfEntity = t(`settings:${labelKey}`)
  if (!row || isHiddenData(change)) return kindOfEntity
  switch (change.entity) {
    case 'transaction':
      return (
        payee(row, ctx) ||
        String(row.comment ?? '') ||
        transactionTags(row, ctx) ||
        transactionAccounts(row, ctx) ||
        t('pendingChanges:unnamed')
      )
    case 'account':
    case 'tag':
    case 'merchant':
      return String(row.title || t('pendingChanges:unnamed'))
    case 'budget': {
      const tag = titleOf(ctx, 'tag', row.tag)
      return [kindOfEntity, tag, formatDate(row.date as TISODate, 'LLLL yyyy')]
        .filter(Boolean)
        .join(' · ')
    }
    default:
      return kindOfEntity
  }
}

function titleOf(
  { stores }: TDescriptionContext,
  key: 'account' | 'tag' | 'merchant',
  id: unknown
): string {
  if (typeof id !== 'string') return ''
  return stores.map(store => store[key][id]?.title).find(Boolean) ?? ''
}

function money(
  { stores }: TDescriptionContext,
  value: unknown,
  instrument: unknown
): string {
  const code = stores
    .map(store => store.instrument[instrument as number]?.shortTitle)
    .find(Boolean)
  return formatMoney(Number(value ?? 0), code, 'ifAny')
}

function transactionAmount(row: TRow, ctx: TDescriptionContext): string {
  const outcome = money(ctx, row.outcome, row.outcomeInstrument)
  const income = money(ctx, row.income, row.incomeInstrument)
  if (row.outcome && row.income)
    return outcome === income ? outcome : `${outcome} / ${income}`
  return row.income ? `+${income}` : `−${outcome}`
}

function transactionAccounts(row: TRow, ctx: TDescriptionContext): string {
  const from = titleOf(ctx, 'account', row.outcomeAccount)
  const to = titleOf(ctx, 'account', row.incomeAccount)
  return row.outcomeAccount === row.incomeAccount
    ? from
    : [from, to].filter(Boolean).join(' / ')
}

function transactionTags(row: TRow, ctx: TDescriptionContext): string {
  return ((row.tag as string[] | null) ?? [])
    .map(id => titleOf(ctx, 'tag', id))
    .filter(Boolean)
    .join(', ')
}

function payee(row: TRow, ctx: TDescriptionContext): string {
  return titleOf(ctx, 'merchant', row.merchant) || String(row.payee ?? '')
}

function day(date: unknown): string {
  return formatDate(date as TISODate, 'd MMM yyyy')
}
