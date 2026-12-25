import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TISODate, TTransactionId } from '@/6-shared/types'
import { formatDate, parseDate, toISODate } from '@/6-shared/helpers/date'
import { formatMoney } from '@/6-shared/helpers/money/format'
import { useAsk, useAsked } from '@/6-shared/overlays'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Button } from '@/6-shared/ui/kit/Button'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { FieldAddon } from '@/6-shared/ui/kit/Field'
import { Input } from '@/6-shared/ui/kit/Input'
import { Select, type SelectOption } from '@/6-shared/ui/kit/Select'
import { useAppCommand, useAppSelector } from '@/store'
import { core } from '@/zerro-core/redux'
import { BonusReview } from './BonusReview'
import { compareProgramKinds } from './programOrder'
import { getUnitLabel } from './unitLabel'

type TPromoDraft = {
  /** An existing offer to edit. */
  item?: core.bonuses.TBonusItem
  date?: TISODate
  transactionId?: TTransactionId
}

export function usePromoDialog() {
  const ask = useAsk()
  return useCallback(
    (draft: TPromoDraft) => void ask(<PromoDialog {...draft} />),
    [ask]
  )
}

function PromoDialog({ item, date, transactionId }: TPromoDraft) {
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const programs = core.bonuses.usePrograms()
  const transactions = useAppSelector(core.transactions.selectAll)
  // A sync can change the offer while the form is open.
  const live = core.bonuses.usePlan().byId[item?.id ?? '']
  const savePromo = useAppCommand(core.bonuses.savePromo)
  const removePromo = useAppCommand(core.bonuses.removePromo)

  const [form, setForm] = useState(() => {
    const linkedId = item ? item.transactionIds[0] : transactionId
    const linked = linkedId ? transactions[linkedId] : undefined
    const active = Object.keys(programs)
      .filter(id => !programs[id].archived)
      .sort((a, b) => compareProgramKinds(programs[a], programs[b]))
    const own = active.find(id =>
      programs[id].accounts.includes(linked?.outcomeAccount ?? '')
    )
    return {
      programId: item?.programId ?? own ?? active[0] ?? '',
      amount: item?.amount ?? 0,
      date: item?.date ?? date ?? linked?.date ?? toISODate(new Date()),
      name: item?.promo?.name ?? '',
      transactionId: linkedId ?? null,
    }
  })
  const program = programs[form.programId]
  const purchases = usePurchaseOptions(form.date, form.transactionId)
  const accrued = !!live?.entry?.posting

  const save = () => {
    const name = form.name.trim()
    const { status } = savePromo(item?.id ?? null, {
      ...form,
      name: name || undefined,
    })
    if (status !== 'blocked') answer()
  }
  const remove = async (id: string) => {
    const confirmed = await ask<boolean>(
      <Confirm
        intent="danger"
        title={t('removeTitle')}
        description={accrued ? t('removePromoDetails') : undefined}
        okText={t('remove')}
      />
    )
    if (confirmed && removePromo(id).status !== 'blocked') answer()
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      title={t(item ? 'promo' : 'newPromo')}
      className="max-w-112"
    >
      <div className="grid grid-cols-1 gap-4">
        {live?.review && (
          <BonusReview item={live} onResolved={() => answer()} />
        )}
        <Select
          required
          label={t('program')}
          labelMode="floating"
          // The income already sits on the account of this program.
          disabled={accrued}
          value={form.programId}
          items={Object.entries(programs)
            .filter(([id, { archived }]) => !archived || id === form.programId)
            .sort(([, a], [, b]) => compareProgramKinds(a, b))
            .map(([id, { name }]) => ({ value: id, label: name }))}
          onChange={programId => setForm({ ...form, programId })}
        />
        <div className="grid grid-cols-2 gap-2">
          <AmountInput
            label={t('promoAmount')}
            labelMode="floating"
            value={form.amount}
            onChange={amount =>
              setForm({ ...form, amount: Math.max(0, amount) })
            }
            end={
              program?.unit ? (
                <FieldAddon>
                  {getUnitLabel(program.unit, form.amount)}
                </FieldAddon>
              ) : undefined
            }
          />
          <Input
            type="date"
            label={t('promoDate')}
            labelMode="floating"
            value={form.date}
            onValueChange={value =>
              setForm({ ...form, date: value as TISODate })
            }
          />
        </div>
        <Input
          label={t('promoName')}
          labelMode="floating"
          value={form.name}
          onValueChange={name => setForm({ ...form, name })}
        />
        <Select
          label={t('promoPurchase')}
          labelMode="floating"
          placeholder={t('noPurchase')}
          items={purchases}
          value={form.transactionId}
          search={{ label: t('findPurchase') }}
          onChange={id => setForm({ ...form, transactionId: id })}
        />
        <div className="flex flex-wrap justify-between gap-2">
          {item && live && (
            <Button variant="destructive" onClick={() => remove(item.id)}>
              {t('remove')}
            </Button>
          )}
          <Button
            className="ml-auto"
            disabled={!program || !form.date || !(form.amount > 0)}
            onClick={save}
          >
            {t('save')}
          </Button>
        </div>
      </div>
    </DialogSurface>
  )
}

/** Banks pay for offers weeks later, so earlier purchases are listed too. */
const lookbackMonths = 3

function usePurchaseOptions(
  date: TISODate,
  selectedId: TTransactionId | null
): SelectOption[] {
  const { t } = useTranslation('bonuses')
  const transactions = useAppSelector(core.transactions.selectAll)
  const merchants = core.merchants.useAll()
  const accounts = core.accounts.usePopulated()
  const programs = core.bonuses.usePrograms()
  return useMemo(() => {
    const payouts = new Set(Object.values(programs).map(p => p.payout))
    // The field is empty while a new date is being typed.
    const start = date ? parseDate(date) : null
    start?.setMonth(start.getMonth() - lookbackMonths)
    const from = start ? toISODate(start) : ''
    return Object.values(transactions)
      .filter(tr => {
        if (tr.id === selectedId) return true
        return (
          !tr.deleted &&
          tr.outcome > 0 &&
          tr.income === 0 &&
          tr.date >= from &&
          (!date || tr.date <= date) &&
          !payouts.has(tr.outcomeAccount ?? '')
        )
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created)
      .map(tr => {
        const place = tr.merchant ? merchants[tr.merchant]?.title : tr.payee
        const account = accounts[tr.outcomeAccount ?? '']
        return {
          value: tr.id,
          label: place || t('unknownPlace'),
          description: [formatDate(tr.date, 'd MMM yyyy'), account?.title]
            .filter(Boolean)
            .join(' · '),
          end: formatMoney(tr.outcome, account?.fxCode),
          keywords: [String(tr.outcome), tr.comment ?? ''],
        }
      })
  }, [transactions, merchants, accounts, programs, date, selectedId, t])
}
