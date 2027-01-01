import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import { formatDate } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { useAsked } from '@/6-shared/overlays'
import { DeleteIcon } from '@/6-shared/ui/Icons'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { FieldAddon } from '@/6-shared/ui/kit/Field'
import { Input } from '@/6-shared/ui/kit/Input'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import {
  DialogActions,
  getLimitKind,
  isPeriodValid,
  LimitFields,
  MatcherFields,
  PeriodFields,
  ProgramCardSelect,
  RoundingFields,
  splitPlaces,
  trimPeriod,
} from './fields'

type TRate = core.bonuses.TBonusRate

/** Edits a category together with its rates of one month. */
export function RuleDialog(props: {
  programId: string
  ruleId?: string
  month: TISOMonth
}) {
  const { programId, month } = props
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[programId]
  const terms = core.bonuses.useTerms()
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const [ruleId] = useState(() => props.ruleId ?? uuid())
  const stored = program?.categories[ruleId]
  const [storedRates] = useState(() =>
    Object.fromEntries(
      Object.entries(terms[month]?.rates ?? {}).filter(
        ([, rate]) => rate.program === programId && rate.category === ruleId
      )
    )
  )

  // Limits of one card or of some days stay in a dialog of their own.
  const [[limitId, storedLimit]] = useState(
    () =>
      Object.entries(terms[month]?.limits ?? {}).find(([, item]) => {
        const { program, category, account, from, to } = trimPeriod(month, item)
        return (
          program === programId &&
          category === ruleId &&
          !account &&
          !from &&
          !to
        )
      }) ?? ([uuid(), undefined] as const)
  )

  const [name, setName] = useState(stored?.name ?? '')
  const [mccText, setMccText] = useState(
    core.bonuses.formatMccRanges(stored?.mcc ?? [])
  )
  const [places, setPlaces] = useState(stored?.merchants.join('\n') ?? '')
  const [base, setBase] = useState(!!stored?.base)
  const [rounding, setRounding] = useState(stored?.rounding)
  const [rates, setRates] = useState<Record<string, TRate>>(() =>
    !props.ruleId ? { [uuid()]: newRate() } : storedRates
  )
  const [limit, setLimit] = useState(() => ({
    kind: getLimitKind(storedLimit),
    amount: storedLimit?.amount ?? 0,
  }))
  if (!program) return null

  function newRate(): TRate {
    return { program: programId, category: ruleId, rate: 0 }
  }
  const mcc = core.bonuses.parseMccRanges(mccText)
  const merchants = splitPlaces(places)
  // Two rules with one name would look like a mistake and compete for a rate.
  const duplicate = Object.entries(program.categories).some(
    ([id, category]) =>
      id !== ruleId &&
      core.bonuses.isInMonth(category, month) &&
      core.bonuses.normalizeName(category.name) ===
        core.bonuses.normalizeName(name) &&
      sharesCards(category, stored)
  )
  const matches = base || !!mcc?.length || merchants.length > 0
  const valid =
    mcc !== null &&
    matches &&
    !!name.trim() &&
    !duplicate &&
    (!rounding || rounding.step > 0) &&
    (limit.kind === 'none' || limit.amount > 0) &&
    Object.values(rates).every(
      rate => rate.rate <= 1 && isPeriodValid(month, rate)
    )

  const getLimit = (): core.bonuses.TBonusLimit | null =>
    limit.kind === 'none'
      ? null
      : {
          program: programId,
          category: ruleId,
          amount: limit.amount,
          ...(limit.kind === 'spending' && { spending: true }),
        }

  const finish = (intents: core.bonuses.TBonusIntent[]) => {
    if (patchRules(intents).status !== 'blocked') answer()
  }

  const save = () => {
    // Accounts and dates come from an import and have no fields here.
    const { base: _, rounding: __, ...kept } = stored ?? {}
    const rule = { ...kept, name: name.trim(), mcc: mcc ?? [], merchants }
    const removed = Object.keys(storedRates).filter(id => !(id in rates))
    finish([
      {
        type: 'bonuses.patchProgram',
        programId,
        categories: {
          [ruleId]: {
            ...rule,
            ...(base && { base }),
            ...(rounding && { rounding }),
          },
        },
      },
      {
        type: 'bonuses.patchTerms',
        month,
        rates: {
          ...Object.fromEntries(removed.map(id => [id, null])),
          ...rates,
        },
        ...((storedLimit || limit.kind !== 'none') && {
          limits: { [limitId]: getLimit() },
        }),
      },
    ])
  }

  const remove = () => {
    // Rates and limits of a removed category would never apply again.
    const own = <T extends { program: string; category?: string }>(
      items: Record<string, T>
    ) =>
      Object.fromEntries(
        Object.entries(items)
          .filter(
            ([, item]) => item.program === programId && item.category === ruleId
          )
          .map(([id]) => [id, null])
      )
    finish([
      {
        type: 'bonuses.patchProgram',
        programId,
        categories: { [ruleId]: null },
      },
      ...Object.entries(terms).map(
        ([key, value]): core.bonuses.TBonusIntent => ({
          type: 'bonuses.patchTerms',
          month: key as TISOMonth,
          rates: own(value.rates),
          limits: own(value.limits),
        })
      ),
    ])
  }

  const setRate = (id: string, patch: Partial<TRate>) =>
    setRates({ ...rates, [id]: { ...rates[id], ...patch } })

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      disablePointerDismissal
      title={stored?.name || t('newCategory')}
      className="max-w-120"
    >
      <div className="grid grid-cols-1 gap-4">
        <Input
          label={t('name')}
          labelMode="floating"
          value={name}
          onValueChange={setName}
          error={duplicate ? t('duplicateCategory') : undefined}
        />
        <SwitchField
          label={t('baseCategory')}
          checked={base}
          onCheckedChange={setBase}
        />
        <MatcherFields
          mcc={mccText}
          onMcc={setMccText}
          places={places}
          onPlaces={setPlaces}
        />
        <h3 className="m-0 text-ui-16 font-medium">
          {t('ratesFor', { month: formatDate(month, 'LLLL yyyy') })}
        </h3>
        {Object.entries(rates).map(([id, rate]) => (
          <div key={id} className="grid grid-cols-1 gap-2">
            <div className="flex items-center gap-2">
              <AmountInput
                label={t('rate')}
                labelMode="floating"
                className="w-28 shrink-0"
                value={toPercent(rate.rate)}
                invalid={rate.rate > 1}
                onChange={percent =>
                  setRate(id, { rate: Math.max(0, fromPercent(percent)) })
                }
                end={<FieldAddon>%</FieldAddon>}
              />
              <div className="min-w-0 flex-1">
                <ProgramCardSelect
                  programId={programId}
                  value={rate.account}
                  onChange={account => setRate(id, { account })}
                />
              </div>
              <IconButton
                label={t('removeRate')}
                variant="ghost"
                muted
                size="sm"
                onClick={() => {
                  const { [id]: _, ...rest } = rates
                  setRates(rest)
                }}
              >
                <DeleteIcon />
              </IconButton>
            </div>
            <PeriodFields
              month={month}
              from={rate.from}
              to={rate.to}
              onChange={period => setRate(id, period)}
            />
          </div>
        ))}
        <Button
          variant="secondary"
          size="sm"
          className="justify-self-start"
          onClick={() => setRates({ ...rates, [uuid()]: newRate() })}
        >
          {t('addRate')}
        </Button>
        <LimitFields
          canBeNone
          unit={program.unit}
          {...limit}
          onChange={(kind, amount) => setLimit({ kind, amount })}
        />
        <SwitchField
          label={t('ownRounding')}
          checked={!!rounding}
          onCheckedChange={on => setRounding(on ? program.rounding : undefined)}
        />
        {rounding && <RoundingFields value={rounding} onChange={setRounding} />}
        <DialogActions
          canSave={valid}
          onSave={save}
          removeDetails={t('removeCategoryDetails')}
          onRemove={stored && remove}
        />
      </div>
    </DialogSurface>
  )
}

type TCards = { accounts?: string[] }

const sharesCards = (a: TCards, b: TCards | undefined) =>
  !a.accounts || !b?.accounts || a.accounts.some(id => b.accounts!.includes(id))

// Whole steps keep 1.1% from turning into 0.011000000000000001.
const toPercent = (rate: number) => Math.round(rate * 1e6) / 1e4
const fromPercent = (percent: number) => Math.round(percent * 1e4) / 1e6
