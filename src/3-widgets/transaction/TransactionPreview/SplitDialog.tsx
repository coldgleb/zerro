import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TTagId, TTransaction, TTransactionId } from '@/6-shared/types'
import { track } from '@/6-shared/analytics'
import {
  formatAmountToFourDecimals,
  formatMoney,
} from '@/6-shared/helpers/money/format'
import { useAsked, type SurfaceController } from '@/6-shared/overlays'
import { AddIcon, CategoryIcon, CloseIcon } from '@/6-shared/ui/Icons'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { FieldAddon, FieldSurface } from '@/6-shared/ui/kit/Field'
import { useAppCommand, useAppSelector } from '@/store'
import { core } from '@/zerro-core/redux'
import { CategoryRow } from '../../category/CategoryRow'
import { applyCategoryAction } from '../../category/model'
import { useRemoveWhenGone } from '../../useRemoveWhenGone'

type TPart = { key: number; amount: number; tag: TTagId[] }

/** The last part always takes what the others leave. */
export function SplitDialog({ id }: { id: TTransactionId }) {
  const { controller, answer } = useAsked<void>()
  // A sync can change or remove the transaction while the dialog is open.
  const transaction = useAppSelector(core.transactions.selectAll)[id]
  const available = useAppSelector(state =>
    core.transactions.selectCanSplit(state, id)
  )
  useRemoveWhenGone(!available, answer)
  if (!transaction) return null
  return (
    <SplitForm
      transaction={transaction}
      available={available}
      controller={controller}
      onDone={() => answer()}
    />
  )
}

function SplitForm(props: {
  transaction: TTransaction
  available: boolean
  controller: SurfaceController
  onDone: () => void
}) {
  const { transaction, available, controller, onDone } = props
  const { t } = useTranslation('transactionSplit')
  const split = useAppCommand(core.transactions.split)
  const tags = useAppSelector(core.tags.selectAll)
  const instruments = core.instruments.useAll()
  const type = core.transactions.getType(transaction)
  const incoming = type === 'income'
  const total = incoming ? transaction.income : transaction.outcome
  const instrument = incoming
    ? transaction.incomeInstrument
    : transaction.outcomeInstrument
  const currency = instruments[instrument]?.shortTitle
  // Some transactions carry four decimals, and every one has to be shared.
  const precise = Number(total.toFixed(2)) !== total
  const format = (amount: number) =>
    precise
      ? formatAmountToFourDecimals(amount)
      : formatMoney(amount, currency, 'ifAny')

  const newPart = (key: number): TPart => ({
    key,
    amount: 0,
    // A category can be gone from the data while the row still names it.
    tag: (transaction.tag ?? []).filter(id => tags[id]),
  })
  const [parts, setParts] = useState(() => [newPart(0), newPart(1)])
  const entered = parts.slice(0, -1).map(part => part.amount)
  const remainder = core.transactions.getSplitRemainder(total, entered)
  const canSave =
    available && remainder > 0 && entered.every(amount => amount > 0)

  const edit = (key: number, change: Partial<TPart>) =>
    setParts(current =>
      current.map(part => (part.key === key ? { ...part, ...change } : part))
    )
  // A new part goes before the last one, which keeps showing the remainder.
  const add = () =>
    setParts(current => [
      ...current.slice(0, -1),
      newPart(Math.max(...current.map(part => part.key)) + 1),
      ...current.slice(-1),
    ])

  const save = () => {
    if (!canSave) return
    const { status } = split(
      transaction.id,
      parts.map(({ tag }, index) => ({
        amount: entered[index] ?? remainder,
        tagIds: tag.filter(tagId => tags[tagId]),
      }))
    )
    if (status === 'blocked') return
    track('transaction_split', { source: 'preview' })
    onDone()
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      title={t('title')}
      className="max-w-112"
      disablePointerDismissal
    >
      <p className="m-0 mb-4 text-ui-14 text-ui-secondary">
        {t('total', { amount: format(total) })}
      </p>
      <div className="flex flex-col gap-4">
        {parts.map(({ key, amount, tag }, index) => {
          const last = index === parts.length - 1
          const number = index + 1
          return (
            <div
              key={key}
              role="group"
              aria-label={t('part', { number })}
              className="flex flex-col gap-1"
            >
              <div className="flex items-start gap-1">
                <AmountInput
                  className="min-w-0 grow"
                  label={last ? t('remainder') : t('part', { number })}
                  labelMode="floating"
                  autoFocus={index === 0}
                  readOnly={last}
                  precision={precise ? 4 : 2}
                  value={last ? Math.max(0, remainder) : amount}
                  onChange={value => edit(key, { amount: Math.max(0, value) })}
                  onEnter={save}
                  error={
                    last && remainder < 0
                      ? t('tooMuch', { amount: format(-remainder) })
                      : last && remainder === 0
                        ? t('nothingLeft')
                        : undefined
                  }
                  end={currency && <FieldAddon>{currency}</FieldAddon>}
                />
                {parts.length > 2 && (
                  <IconButton
                    variant="ghost"
                    label={t('remove', { number })}
                    onClick={() =>
                      setParts(parts.filter(part => part.key !== key))
                    }
                  >
                    <CloseIcon />
                  </IconButton>
                )}
              </div>
              <FieldSurface
                addonAlign="first-line"
                start={
                  <FieldAddon kind="icon">
                    <CategoryIcon />
                  </FieldAddon>
                }
              >
                <CategoryRow
                  value={tag.filter(tagId => tags[tagId])}
                  preferredType={incoming ? 'income' : 'outcome'}
                  onAction={action =>
                    edit(key, { tag: applyCategoryAction(tag, action) })
                  }
                  className="min-w-0 flex-1 py-2"
                />
              </FieldSurface>
            </div>
          )
        })}
      </div>
      <Button variant="ghost" className="mt-3" onClick={add}>
        <AddIcon />
        {t('add')}
      </Button>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => controller.setOpen(false)}>
          {t('cancel')}
        </Button>
        <Button variant="primary" disabled={!canSave} onClick={save}>
          {t('save')}
        </Button>
      </div>
    </DialogSurface>
  )
}
