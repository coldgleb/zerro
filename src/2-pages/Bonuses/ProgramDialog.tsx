import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import type { TAccountId } from '@/6-shared/types'
import { useAsked } from '@/6-shared/overlays'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { Input } from '@/6-shared/ui/kit/Input'
import { Select } from '@/6-shared/ui/kit/Select'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { Textarea } from '@/6-shared/ui/kit/Textarea'
import { useAccountOptions } from '@/3-widgets/account/useAccountOptions'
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
  const edit = (patch: Partial<TDraft>) => setDraft({ ...draft, ...patch })
  const payoutOptions = useAccountOptions(
    {
      selectedIds: draft.payout ? [draft.payout] : [],
      excludeIds: draft.manual ? [] : draft.accounts,
    },
    t('payout')
  )
  const { payout, start, archived, manual, ...rest } = draft
  const valid =
    !!draft.name.trim() &&
    (manual ? merchants.length > 0 : draft.accounts.length > 0) &&
    draft.unitRate > 0 &&
    draft.rounding.step > 0

  const save = () => {
    if (!payout) return
    const { status } = patchRules([
      {
        type: 'bonuses.patchProgram',
        programId: id ?? uuid(),
        set: {
          ...rest,
          name: draft.name.trim(),
          payout,
          ...(manual && { accounts: [], manual: { merchants } }),
          ...(start && { start }),
          ...(archived && { archived }),
        },
        unset: [
          ...(start ? [] : (['start'] as const)),
          ...(archived ? [] : (['archived'] as const)),
        ],
        // A new document needs both sections to be readable.
        ...(stored ? {} : { categories: {}, exceptions: {} }),
      },
    ])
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
      <div className="grid gap-4">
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
        />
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
