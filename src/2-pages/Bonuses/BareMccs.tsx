import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { formatMoney } from '@/6-shared/helpers/money/format'
import { Button } from '@/6-shared/ui/kit/Button'
import { CheckboxField } from '@/6-shared/ui/kit/Checkbox'
import { useAppCommand, useAppSelector } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'

const pageSize = 50

/** Comments of four digits, to say which of them are codes. With `onlyLikely`
 * the list is hidden while only years, sums and transfers are left. */
export function BareMccs({ onlyLikely }: { onlyLikely?: boolean }) {
  const { t } = useTranslation('bonuses')
  const transactions = useAppSelector(core.transactions.selectAll)
  const programs = core.bonuses.usePrograms()
  const merchants = core.merchants.useAll()
  const accounts = core.accounts.usePopulated()
  const confirm = useAppCommand(core.bonuses.confirmBareMccs)
  const rows = useMemo(
    () => core.bonuses.getBareMccs(transactions, programs),
    [transactions, programs]
  )
  // Only what the person has changed, so that new rows get their own default.
  const [changed, setChanged] = useState<Record<string, boolean>>({})
  const [limit, setLimit] = useState(pageSize)
  if (!rows.some(row => row.likely || !onlyLikely)) return null

  const shown = rows.slice(0, limit)
  const chosen = shown
    .filter(({ transaction, likely }) => changed[transaction.id] ?? likely)
    .map(({ transaction }) => transaction.id)
  return (
    <Card title={t('bareMccs')}>
      <EmptyText>{t('bareMccsHint')}</EmptyText>
      <div className="grid gap-1 px-4 pb-2">
        {shown.map(({ transaction: tr, mcc }) => {
          const account = accounts[tr.outcomeAccount ?? '']
          const place =
            merchants[tr.merchant ?? '']?.title ||
            tr.payee ||
            (tr.incomeAccount !== tr.outcomeAccount &&
              accounts[tr.incomeAccount ?? '']?.title) ||
            t('unknownPlace')
          return (
            <CheckboxField
              key={tr.id}
              checked={chosen.includes(tr.id)}
              onCheckedChange={on => setChanged({ ...changed, [tr.id]: on })}
              label={
                <span className="grid">
                  <span className="wrap-anywhere">
                    {core.bonuses.formatMcc(mcc)} · {place}
                  </span>
                  <span className="text-ui-14 text-ui-secondary">
                    {formatDate(tr.date, 'd MMM yyyy')} ·{' '}
                    {formatMoney(tr.outcome, account?.fxCode)}
                  </span>
                </span>
              }
            />
          )
        })}
        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!chosen.length}
            onClick={() => confirm(chosen)}
          >
            {t('confirmBareMccs', { number: chosen.length })}
          </Button>
          {rows.length > limit && (
            <Button
              size="sm"
              variant="ghost"
              muted
              onClick={() => setLimit(limit + pageSize)}
            >
              {t('showMore')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}
