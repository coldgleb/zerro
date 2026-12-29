import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import type { TAccountId, TISODate } from '@/6-shared/types'
import { formatDate, parseDate } from '@/6-shared/helpers/date'
import { useAsked } from '@/6-shared/overlays'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { Input } from '@/6-shared/ui/kit/Input'
import { Select, type SelectOption } from '@/6-shared/ui/kit/Select'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { AddIcon } from '@/6-shared/ui/Icons'
import { Textarea } from '@/6-shared/ui/kit/Textarea'
import { useAccountOptions } from '@/3-widgets/account/useAccountOptions'
import { getUnitLabel, isRubleUnit } from '@/3-widgets/bonus/unitLabel'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import {
  AccountsField,
  DialogActions,
  RoundingFields,
  splitPlaces,
} from './fields'

type TDraft = Omit<core.bonuses.TBonusProgramSettings, 'payout'> & {
  payout: TAccountId | null
}

/** Stands for an account that is created together with the program. */
const newPayout = 'new'

const emptyDraft: TDraft = {
  name: '',
  payout: null,
  accounts: [],
  unit: '',
  unitRate: 1,
  rounding: { base: 'bonus', mode: 'down', step: 1 },
}

export function ProgramDialog({ id }: { id?: string }) {
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const stored = core.bonuses.usePrograms()[id ?? '']
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const [draft, setDraft] = useState<TDraft>(() => {
    if (!stored) return emptyDraft
    const { categories: _, exceptions: __, ...settings } = stored
    return settings
  })
  const [places, setPlaces] = useState(
    () => stored?.manual?.merchants.join('\n') ?? ''
  )
  const merchants = splitPlaces(places)
  const allAccounts = core.accounts.useAll()
  // Null follows the name of the program.
  const [payoutName, setPayoutName] = useState<string | null>(null)
  const [opening, setOpening] = useState(0)
  const edit = (patch: Partial<TDraft>) => setDraft({ ...draft, ...patch })
  const payoutOptions = useAccountOptions(
    {
      selectedIds: draft.payout ? [draft.payout] : [],
      excludeIds: draft.manual ? [] : draft.accounts,
    },
    t('payout')
  )
  const {
    payout,
    start,
    archived,
    manual,
    minTransfer: enteredMinimum,
    ...rest
  } = draft
  // Other units never become rubles, so a stored minimum is dropped on save.
  const transferable = isRubleUnit(draft.unit)
  const minTransfer = transferable ? enteredMinimum : undefined
  const creating = payout === newPayout
  const payoutTitle = (payoutName ?? draft.name).trim()
  const duplicatePayout =
    creating &&
    Object.values(allAccounts).some(
      ({ title }) =>
        title.trim().toLowerCase() === payoutTitle.toLowerCase() &&
        !!payoutTitle
    )
  const unitLabel = getUnitLabel(draft.unit.trim())
  const createOption: SelectOption = {
    value: newPayout,
    label: t('newPayout'),
    start: <AddIcon />,
  }
  const valid =
    (!creating || (!!payoutTitle && !duplicatePayout)) &&
    !!draft.name.trim() &&
    (manual ? merchants.length > 0 : draft.accounts.length > 0) &&
    draft.unitRate > 0 &&
    (minTransfer ?? 1) > 0 &&
    draft.rounding.step > 0

  const save = () => {
    if (!payout) return
    const payoutId = creating ? uuid() : payout
    const intents: core.bonuses.TBonusIntent[] = [
      {
        type: 'bonuses.patchProgram',
        programId: id ?? uuid(),
        set: {
          ...rest,
          name: draft.name.trim(),
          payout: payoutId,
          ...(manual && { accounts: [], manual: { merchants } }),
          ...(start && { start }),
          ...(archived && { archived }),
          ...(minTransfer && { minTransfer }),
        },
        unset: [
          ...(start ? [] : (['start'] as const)),
          ...(archived ? [] : (['archived'] as const)),
          ...(minTransfer ? [] : (['minTransfer'] as const)),
        ],
        // A new document needs both sections to be readable.
        ...(stored ? {} : { categories: {}, exceptions: {} }),
      },
    ]
    const cards = manual ? [] : draft.accounts
    const { status } = creating
      ? patchRules(intents, {
          id: payoutId,
          title: payoutTitle,
          // The bank of the cards gives the account its icon.
          company:
            cards.map(card => allAccounts[card]?.company).find(Boolean) ?? null,
          startBalance: core.bonuses.toRubles(opening, draft.unitRate),
        })
      : patchRules(intents)
    if (status !== 'blocked') answer()
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      disablePointerDismissal
      title={stored ? stored.name : t('newProgram')}
      className="max-w-120"
    >
      <div className="grid grid-cols-1 gap-4">
        <Input
          label={t('name')}
          labelMode="floating"
          value={draft.name}
          onValueChange={name => edit({ name })}
        />
        {/* Switching a program with history would orphan its rules. */}
        {!stored && (
          <SwitchField
            label={t('manualProgram')}
            checked={!!manual}
            onCheckedChange={on =>
              edit({ manual: on ? { merchants: [] } : undefined })
            }
          />
        )}
        {manual ? (
          <Textarea
            label={t('places')}
            labelMode="floating"
            maxRows={5}
            value={places}
            onValueChange={setPlaces}
            description={t('manualPlacesHint')}
          />
        ) : (
          <AccountsField
            label={t('cards')}
            value={draft.accounts}
            excludeIds={payout ? [payout] : []}
            onChange={accounts => edit({ accounts })}
          />
        )}
        <Select
          {...payoutOptions}
          required
          label={t('payout')}
          labelMode="floating"
          value={payout}
          onChange={next => edit({ payout: next })}
          items={[createOption, ...payoutOptions.items]}
          renderValue={item =>
            creating ? t('newPayoutValue') : (item?.label ?? payout)
          }
          search={{
            ...payoutOptions.search,
            filter: (...args) => {
              const found = payoutOptions.search.filter!(...args)
              return { ...found, items: [createOption, ...found.items] }
            },
          }}
        />
        {creating && (
          <>
            <Input
              label={t('payoutName')}
              labelMode="floating"
              value={payoutName ?? draft.name}
              onValueChange={setPayoutName}
              error={duplicatePayout ? t('duplicatePayout') : undefined}
            />
            <AmountInput
              label={
                unitLabel
                  ? t('openingBalance', { unit: unitLabel })
                  : t('openingBalancePlain')
              }
              labelMode="floating"
              value={opening}
              onChange={setOpening}
              description={
                start
                  ? t('openingBalanceFrom', {
                      date: formatDate(
                        parseDate(start as TISODate),
                        'd MMMM yyyy'
                      ),
                    })
                  : t('openingBalanceHint')
              }
            />
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Input
            label={t('unit')}
            labelMode="floating"
            value={draft.unit}
            onValueChange={unit => edit({ unit })}
          />
          <AmountInput
            label={t('unitRate')}
            labelMode="floating"
            precision={4}
            value={draft.unitRate}
            onChange={unitRate => edit({ unitRate })}
          />
        </div>
        {transferable && (
          <AmountInput
            label={t('minTransfer')}
            labelMode="floating"
            value={minTransfer ?? 0}
            onChange={value => edit({ minTransfer: value || undefined })}
            description={t('minTransferHint')}
          />
        )}
        {!manual && (
          <RoundingFields
            value={draft.rounding}
            onChange={rounding => edit({ rounding })}
          />
        )}
        <Input
          type="date"
          label={t('start')}
          labelMode="floating"
          description={t('startDetails')}
          value={start ?? ''}
          onValueChange={value => edit({ start: value || undefined })}
        />
        {stored && (
          <SwitchField
            label={t('archiveProgram')}
            checked={!!archived}
            onCheckedChange={next => edit({ archived: next || undefined })}
          />
        )}
        <DialogActions
          canSave={valid && !!payout}
          onSave={save}
          removeDetails={t('removeProgramDetails')}
          onRemove={
            stored &&
            (() => {
              const { status } = patchRules([
                { type: 'bonuses.removeProgram', programId: id! },
              ])
              if (status !== 'blocked') answer()
            })
          }
        />
      </div>
    </DialogSurface>
  )
}
