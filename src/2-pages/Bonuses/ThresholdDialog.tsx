import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TISOMonth } from '@/6-shared/types'
import { useAsked } from '@/6-shared/overlays'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { DialogActions } from './fields'

export function ThresholdDialog(props: {
  programId: string
  month: TISOMonth
}) {
  const { programId, month } = props
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const stored = core.bonuses.useTerms()[month]?.thresholds?.[programId]
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const [amount, setAmount] = useState(stored ?? 0)

  const save = (value: number | null) => {
    const { status } = patchRules([
      {
        type: 'bonuses.patchTerms',
        month,
        thresholds: { [programId]: value },
      },
    ])
    if (status !== 'blocked') answer()
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      title={t('threshold')}
      className="max-w-112"
    >
      <div className="grid grid-cols-1 gap-4">
        <AmountInput
          label={t('thresholdAmount')}
          labelMode="floating"
          value={amount}
          onChange={setAmount}
          description={t('thresholdHint')}
        />
        <DialogActions
          canSave={amount > 0}
          onSave={() => save(amount)}
          onRemove={stored === undefined ? undefined : () => save(null)}
        />
      </div>
    </DialogSurface>
  )
}
