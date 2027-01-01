import { useTranslation } from 'react-i18next'
import type { TAccountId, TISOMonth } from '@/6-shared/types'
import { getMonthLength } from '@/6-shared/helpers/date'
import { useAsk } from '@/6-shared/overlays'
import { Button } from '@/6-shared/ui/kit/Button'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { Input } from '@/6-shared/ui/kit/Input'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { MultiSelect } from '@/6-shared/ui/kit/MultiSelect'
import { Select } from '@/6-shared/ui/kit/Select'
import { Textarea } from '@/6-shared/ui/kit/Textarea'
import { useAccountOptions } from '@/3-widgets/account/useAccountOptions'
import { getUnitLabel } from '@/3-widgets/bonus/unitLabel'
import { core } from '@/zerro-core/redux'

type TRounding = core.bonuses.TBonusRounding

export function RoundingFields(props: {
  value: TRounding
  onChange: (value: TRounding) => void
}) {
  const { value, onChange } = props
  const { t } = useTranslation('bonuses')
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <Select
        required
        label={t('roundBase')}
        labelMode="floating"
        value={value.base}
        items={(['bonus', 'purchase'] as const).map(base => ({
          value: base,
          label: t(`round_${base}`),
        }))}
        onChange={base => onChange({ ...value, base })}
      />
      <Select
        required
        label={t('roundMode')}
        labelMode="floating"
        value={value.mode}
        items={(['down', 'up', 'nearest'] as const).map(mode => ({
          value: mode,
          label: t(`round_${mode}`),
        }))}
        onChange={mode => onChange({ ...value, mode })}
      />
      <AmountInput
        label={t('roundStep')}
        labelMode="floating"
        value={value.step}
        onChange={step => onChange({ ...value, step })}
      />
    </div>
  )
}

/** Bonuses are counted in rubles, so cards in other currencies are not offered. */
export function AccountsField(props: {
  label: string
  value: TAccountId[]
  onChange: (ids: TAccountId[]) => void
  excludeIds?: TAccountId[]
}) {
  const { label, value, onChange, excludeIds } = props
  const options = useAccountOptions(
    { selectedIds: value, excludeIds, fxCode: 'RUB' },
    label
  )
  return (
    <MultiSelect
      {...options}
      label={label}
      labelMode="floating"
      value={value}
      onChange={onChange}
      renderValue={() =>
        // One card per line, in the order of the list.
        options.items
          .filter(item => value.includes(item.value))
          .map(item => (
            <span
              key={item.value}
              title={item.label}
              className="block truncate"
            >
              {item.label}
            </span>
          ))
      }
    />
  )
}

export const splitPlaces = (text: string) =>
  core.bonuses.uniqueNames(
    text
      .split('\n')
      .map(place => place.trim())
      .filter(Boolean)
  )

/** What a rule applies to: MCC codes and places, as text. */
export function MatcherFields(props: {
  mcc: string
  onMcc: (text: string) => void
  places: string
  onPlaces: (text: string) => void
}) {
  const { mcc, onMcc, places, onPlaces } = props
  const { t } = useTranslation('bonuses')
  const invalid = core.bonuses.parseMccRanges(mcc) === null
  return (
    <>
      <Textarea
        label="MCC"
        labelMode="floating"
        maxRows={5}
        value={mcc}
        onValueChange={onMcc}
        error={invalid ? t('invalidMcc') : undefined}
        description={t('mccListHint')}
      />
      <Textarea
        label={t('places')}
        labelMode="floating"
        maxRows={5}
        value={places}
        onValueChange={onPlaces}
        description={t('placesHint')}
      />
    </>
  )
}

const allCards = 'all'

/** One card of the program, or all of them. */
export function ProgramCardSelect(props: {
  programId: string
  value: TAccountId | undefined
  onChange: (id: TAccountId | undefined) => void
}) {
  const { programId, value, onChange } = props
  const { t } = useTranslation('bonuses')
  const accounts = core.accounts.usePopulated()
  const program = core.bonuses.usePrograms()[programId]
  return (
    <Select
      required
      label={t('card')}
      labelMode="floating"
      value={value ?? allCards}
      items={[
        { value: allCards, label: t('allCards') },
        ...program.accounts.map(id => ({
          value: id,
          label: accounts[id]?.title ?? t('unknownCard'),
          truncateLabel: true,
        })),
      ]}
      onChange={id => onChange(id === allCards ? undefined : id)}
    />
  )
}

const getMonthPeriod = (month: TISOMonth) => ({
  from: `${month}-01`,
  to: `${month}-${getMonthLength(month)}`,
})

/** Shows the dates that an open period implies. */
export const fillPeriod = <T extends { from?: string; to?: string }>(
  month: TISOMonth,
  rule: T
): T => {
  const whole = getMonthPeriod(month)
  return { ...rule, from: rule.from ?? whole.from, to: rule.to ?? whole.to }
}

/** Drops the dates that match the edges of the month. */
export const trimPeriod = <T extends { from?: string; to?: string }>(
  month: TISOMonth,
  { from, to, ...rule }: T
) => {
  const whole = getMonthPeriod(month)
  return {
    ...rule,
    ...(from && from !== whole.from && { from }),
    ...(to && to !== whole.to && { to }),
  }
}

const limitKinds = ['none', 'spending', 'bonus'] as const
export type TLimitKind = (typeof limitKinds)[number]

export const getLimitKind = (
  limit: core.bonuses.TBonusLimit | undefined
): TLimitKind => (!limit ? 'none' : limit.spending ? 'spending' : 'bonus')

/** What a limit counts, purchases or bonuses, and its amount. */
export function LimitFields(props: {
  unit: string
  kind: TLimitKind
  amount: number
  canBeNone?: boolean
  onChange: (kind: TLimitKind, amount: number) => void
}) {
  const { unit, kind, amount, canBeNone, onChange } = props
  const { t } = useTranslation('bonuses')
  return (
    <>
      <Select
        required
        label={t('limit')}
        labelMode="floating"
        value={kind}
        items={limitKinds
          .filter(item => canBeNone || item !== 'none')
          .map(item => ({ value: item, label: t(`limitKind_${item}`) }))}
        // Points and rubles are not comparable, so the amount starts over.
        onChange={next => next !== kind && onChange(next, 0)}
      />
      {kind !== 'none' && (
        <AmountInput
          label={
            kind === 'spending'
              ? t('spendingLimitAmount')
              : t('limitAmount', { unit: getUnitLabel(unit) })
          }
          labelMode="floating"
          value={amount}
          onChange={value => onChange(kind, value)}
        />
      )}
    </>
  )
}

/** Empty dates mean the whole month. */
export function PeriodFields(props: {
  month: TISOMonth
  from: string | undefined
  to: string | undefined
  onChange: (period: { from?: string; to?: string }) => void
}) {
  const { month, from, to, onChange } = props
  const { t } = useTranslation('bonuses')
  const whole = getMonthPeriod(month)
  const bounds = { min: whole.from, max: whole.to }
  return (
    <div className="grid grid-cols-2 gap-2">
      <Input
        {...bounds}
        type="date"
        label={t('from')}
        labelMode="floating"
        value={from ?? ''}
        onValueChange={value => onChange({ from: value || undefined, to })}
      />
      <Input
        {...bounds}
        type="date"
        label={t('to')}
        labelMode="floating"
        value={to ?? ''}
        onValueChange={value => onChange({ from, to: value || undefined })}
      />
    </div>
  )
}

export const isPeriodValid = (
  month: TISOMonth,
  { from, to }: { from?: string; to?: string }
) =>
  (!from || from.startsWith(month)) &&
  (!to || to.startsWith(month)) &&
  (!from || !to || from <= to)

export function DialogActions(props: {
  canSave: boolean
  onSave: () => void
  onRemove?: () => void
  removeDetails?: string
}) {
  const { canSave, onSave, onRemove, removeDetails } = props
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  return (
    <div className="flex flex-wrap justify-between gap-2">
      {onRemove && (
        <Button
          variant="destructive"
          onClick={async () => {
            const confirmed = await ask<boolean>(
              <Confirm
                intent="danger"
                title={t('removeTitle')}
                description={removeDetails}
                okText={t('remove')}
              />
            )
            if (confirmed) onRemove()
          }}
        >
          {t('remove')}
        </Button>
      )}
      <Button className="ml-auto" disabled={!canSave} onClick={onSave}>
        {t('save')}
      </Button>
    </div>
  )
}
