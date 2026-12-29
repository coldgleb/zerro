import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import type { TISOMonth } from '@/6-shared/types'
import { useAsked } from '@/6-shared/overlays'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { Select } from '@/6-shared/ui/kit/Select'
import { getUnitLabel } from '@/3-widgets/bonus/unitLabel'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import {
  DialogActions,
  fillPeriod,
  isPeriodValid,
  PeriodFields,
  ProgramCardSelect,
  trimPeriod,
} from './fields'

const allCategories = 'all'

export function LimitDialog(props: {
  programId: string
  limitId?: string
  month: TISOMonth
}) {
  const { programId, limitId, month } = props
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[programId]
  const stored = core.bonuses.useTerms()[month]?.limits[limitId ?? '']
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const [limit, setLimit] = useState<core.bonuses.TBonusLimit>(() =>
    fillPeriod(month, stored ?? { program: programId, amount: 0 })
  )
  if (!program) return null
  const { category, account, from, to } = limit
  const trimmed = trimPeriod(month, limit)
  // The overall limit has a dialog of its own, where it does not end.
  const isOverall = core.bonuses.isOverallLimit(trimmed)

  const save = (value: core.bonuses.TBonusLimit | null) => {
    const { status } = patchRules([
      {
        type: 'bonuses.patchTerms',
        month,
        limits: { [limitId ?? uuid()]: value },
      },
    ])
    if (status !== 'blocked') answer()
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      title={t(stored ? 'limit' : 'newLimit')}
      className="max-w-112"
    >
      <div className="grid grid-cols-1 gap-4">
        <AmountInput
          label={t('limitAmount', { unit: getUnitLabel(program.unit) })}
          labelMode="floating"
          value={limit.amount}
          onChange={amount => setLimit({ ...limit, amount })}
        />
        <Select
          required
          label={t('category')}
          labelMode="floating"
          value={category ?? allCategories}
          items={[
            { value: allCategories, label: t('allCategories') },
            ...Object.entries(program.categories)
              .filter(
                ([id, rule]) =>
                  id === category || core.bonuses.isInMonth(rule, month)
              )
              .map(([id, { name }]) => ({ value: id, label: name })),
          ]}
          onChange={id =>
            setLimit({
              ...limit,
              category: id === allCategories ? undefined : id,
            })
          }
        />
        <ProgramCardSelect
          programId={programId}
          value={account}
          onChange={id => setLimit({ ...limit, account: id })}
        />
        <PeriodFields
          month={month}
          from={from}
          to={to}
          onChange={period => setLimit({ ...limit, ...period })}
        />
        {isOverall && (
          <p className="m-0 text-ui-14 text-ui-secondary">
            {t('narrowLimitHint')}
          </p>
        )}
        <DialogActions
          canSave={
            limit.amount > 0 && !isOverall && isPeriodValid(month, limit)
          }
          onSave={() => save(trimmed)}
          onRemove={stored && (() => save(null))}
        />
      </div>
    </DialogSurface>
  )
}
