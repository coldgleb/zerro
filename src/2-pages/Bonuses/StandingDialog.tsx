import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import { formatDate, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { useAsked } from '@/6-shared/overlays'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { getUnitLabel } from '@/3-widgets/bonus/unitLabel'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { DialogActions } from './fields'

/** The overall limit or the spending threshold of a program. It holds from the
 * month on, unless a person narrows it to this month. */
export function StandingDialog(props: {
  programId: string
  kind: core.bonuses.TStandingKind
  month: TISOMonth
}) {
  const { programId, kind, month } = props
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const state = core.bonuses.getStandingState(
    { programs, terms },
    programId,
    kind,
    month
  )
  const currentMonth = toISOMonth(new Date())
  const isPast = month < currentMonth
  const [amount, setAmount] = useState(state.amount ?? 0)
  const [onlyMonth, setOnlyMonth] = useState(
    isPast || (state.own !== undefined && state.standing !== undefined)
  )
  const program = programs[programId]
  if (!program) return null

  const format = (value: number) => value.toLocaleString('ru-RU')
  const save = (value: number | null) => {
    const { status } = patchRules(
      core.bonuses.getStandingIntents(
        { programs, terms },
        { programId, kind, month },
        value,
        { onlyMonth, currentMonth },
        uuid
      )
    )
    if (status !== 'blocked') answer()
  }

  const usual = core.bonuses.getUsualAmount(state, amount)
  const { next } = state
  const getScope = () => {
    if (isPast) return t('standingPast')
    if (onlyMonth)
      return usual
        ? t('standingReturns', { amount: format(usual) })
        : t('standingOnce')
    return t('standingFrom', { month: formatDate(month, 'MMMM yyyy') })
  }
  const canRemove = isPast ? state.own !== undefined : !!state.amount
  const returns = state.own !== undefined && !!state.standing

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      title={t(kind === 'limit' ? 'wholeProgram' : 'threshold')}
      className="max-w-112"
    >
      <div className="grid grid-cols-1 gap-4">
        <AmountInput
          label={
            kind === 'limit'
              ? t('limitAmount', { unit: getUnitLabel(program.unit) })
              : t('thresholdAmount')
          }
          labelMode="floating"
          value={amount}
          onChange={setAmount}
          description={t(
            kind === 'limit' ? 'wholeProgramHint' : 'thresholdHint'
          )}
        />
        <div className="grid grid-cols-1 gap-1">
          <SwitchField
            label={t('onlyThisMonth')}
            checked={onlyMonth}
            disabled={isPast}
            onCheckedChange={setOnlyMonth}
          />
          <p className="m-0 text-ui-14 text-ui-secondary">
            {getScope()}
            {next && !isPast && (
              <>
                {' '}
                {t(next.amount ? 'standingNext' : 'standingEnds', {
                  month: formatDate(next.month, 'MMMM yyyy'),
                  amount: format(next.amount),
                })}
              </>
            )}
          </p>
        </div>
        <DialogActions
          canSave={amount > 0}
          onSave={() => save(amount)}
          onRemove={canRemove ? () => save(null) : undefined}
          removeDetails={
            returns
              ? t('standingRemoveOwn', { amount: format(state.standing!) })
              : isPast
                ? t('standingPast')
                : t('standingRemove')
          }
        />
      </div>
    </DialogSurface>
  )
}
