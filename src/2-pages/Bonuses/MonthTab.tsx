import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { Amount } from '@/6-shared/ui/Amount'
import { Button } from '@/6-shared/ui/kit/Button'
import { ListRow, ListRowButton } from '@/6-shared/ui/kit/ListRow'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { BonusAmount } from '@/3-widgets/bonus/BonusAmount'
import { useOpenBonus } from '@/3-widgets/bonus/BonusDialog'
import { ProgramIcon } from '@/3-widgets/bonus/ProgramIcon'
import { isRubleUnit } from '@/3-widgets/bonus/unitLabel'
import { useTransactionDrawer } from '@/3-widgets/global/TransactionListDrawer'
import { accountTransactions } from '@/3-widgets/transaction/relatedTransactionFilters'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText, RowColumns } from './Card'
import { LimitBar } from './LimitBar'
import { MissingRates } from './MissingRates'
import { Notices } from './Notices'
import { getListEntries, getProgramTotals, needsData } from './model'
import { PurchaseList } from './PurchaseList'
import { SplitLine } from './SplitLine'
import { ThresholdBar } from './ThresholdBar'
import { TransferBar } from './TransferBar'

const pageSize = 100

export function MonthTab(props: {
  month: TISOMonth
  onOpenRules: (month: TISOMonth) => void
  /** One more column for a very wide screen. */
  children?: ReactNode
}) {
  const { month, onOpenRules, children } = props
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const programs = core.bonuses.usePrograms()
  const accounts = core.accounts.usePopulated()
  const merchants = core.merchants.useAll()
  const adoptIncome = useAppCommand(core.bonuses.adoptIncome)
  const openTransactions = useTransactionDrawer()
  const openBonus = useOpenBonus()
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [shown, setShown] = useState(pageSize)

  const items = useMemo(
    () => plan.items.filter(item => item.month === month),
    [plan, month]
  )
  const totals = getProgramTotals(items, programs)
  const rubles = totals.reduce((sum, program) => sum + program.rubles, 0)
  const limits = plan.limits.filter(limit => limit.month === month)
  const thresholds = plan.thresholds.filter(state => state.month === month)
  const burns = items.filter(item => item.burn && item.amount)
  const unmatched = plan.unmatched.filter(income => income.month === month)
  const entries = useMemo(
    () => getListEntries(items, programs),
    [items, programs]
  )
  const problems = entries.filter(({ item }) => needsData(item))
  const filtered = onlyProblems && problems.length > 0
  const visible = filtered ? problems : entries
  const page = visible.slice(0, shown)

  return (
    <div
      className={cn(
        'grid items-start gap-4 md:gap-2',
        children
          ? 'grid-cols-[400px_minmax(0,1fr)_500px]'
          : 'md:grid-cols-[360px_minmax(0,1fr)] lg:grid-cols-[400px_minmax(0,1fr)]'
      )}
    >
      <div className="flex min-w-0 flex-col gap-4 md:gap-2">
        <MissingRates onOpenRules={onOpenRules} />
        <Card
          title={t('monthTotal')}
          actions={
            <Amount
              value={rubles}
              currency="RUB"
              decimals="ifAny"
              noShade
              className="text-title tabular-nums"
            />
          }
        >
          {totals.map(({ id, program, total, offers, burned, unaccrued }) => {
            const account = accounts[program.payout]
            const row = {
              start: <ProgramIcon program={program} />,
              description: [
                account &&
                  t('balanceOf', {
                    amount: (account.balance / program.unitRate).toLocaleString(
                      'ru-RU',
                      { maximumFractionDigits: 2 }
                    ),
                  }),
                unaccrued > 0 &&
                  t('unaccruedOf', {
                    amount: unaccrued.toLocaleString('ru-RU'),
                  }),
              ]
                .filter(Boolean)
                .join(' · '),
              end: (
                <BonusAmount
                  value={total}
                  unit={program.unit}
                  className="text-ui-primary"
                />
              ),
              children: program.name,
            }
            // The payout account may have been deleted in Zenmoney.
            return (
              <div key={id}>
                {account ? (
                  <ListRowButton
                    {...row}
                    onClick={() =>
                      openTransactions(accountTransactions(account))
                    }
                  />
                ) : (
                  <ListRow {...row} />
                )}
                {(offers > 0 || burned < 0) && (
                  <div className="pb-3">
                    <SplitLine
                      label={t('regularBonus')}
                      value={total - offers - burned}
                      unit={program.unit}
                    />
                    {offers > 0 && (
                      <SplitLine
                        label={t('tab_promo')}
                        value={offers}
                        unit={program.unit}
                      />
                    )}
                    {burns
                      .filter(burn => burn.programId === id)
                      .map(burn => (
                        <SplitLine
                          key={burn.id}
                          label={t('burn')}
                          value={burn.amount}
                          unit={program.unit}
                          onClick={() => openBonus(burn.id)}
                        />
                      ))}
                  </div>
                )}
                {thresholds
                  .filter(threshold => threshold.programId === id)
                  .map(threshold => (
                    <ThresholdBar key={id} threshold={threshold} />
                  ))}
                {limits
                  .filter(limit => limit.program === id)
                  .map(limit => (
                    <LimitBar key={limit.id} limit={limit} />
                  ))}
                {account &&
                  program.minTransfer &&
                  isRubleUnit(program.unit) && (
                    <TransferBar
                      balance={account.balance / program.unitRate}
                      minimum={program.minTransfer}
                    />
                  )}
              </div>
            )
          })}
        </Card>
        <Notices />
        {unmatched.length > 0 && (
          <Card title={t('unmatched')}>
            <EmptyText>{t('unmatchedHint')}</EmptyText>
            {unmatched.map(({ transaction, programId, amount }) => {
              const { id, date, merchant, payee, comment } = transaction
              const place =
                merchants[merchant ?? '']?.title || payee || t('unknownPlace')
              return (
                <ListRow
                  key={id}
                  description={[
                    formatDate(date, 'd MMM'),
                    programs[programId]?.name,
                    comment,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  end={
                    <span className="flex items-center gap-3">
                      <BonusAmount
                        value={amount}
                        unit={programs[programId]?.unit}
                        className="text-ui-primary"
                      />
                      <Button
                        size="xs"
                        variant="secondary"
                        aria-label={t('adoptNamed', { place })}
                        onClick={() => adoptIncome(id)}
                      >
                        {t('adopt')}
                      </Button>
                    </span>
                  }
                >
                  {place}
                </ListRow>
              )
            })}
          </Card>
        )}
      </div>
      <Card
        title={t('purchases')}
        actions={
          problems.length > 0 && (
            <SwitchField
              label={t('onlyProblems', { number: problems.length })}
              checked={onlyProblems}
              onCheckedChange={setOnlyProblems}
            />
          )
        }
      >
        {!visible.length && <EmptyText>{t('noPurchases')}</EmptyText>}
        <RowColumns>
          <PurchaseList entries={page} />
        </RowColumns>
        {visible.length > page.length && (
          <div className="px-4 py-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShown(count => count + pageSize)}
            >
              {t('showMore')}
            </Button>
          </div>
        )}
      </Card>
      {children}
    </div>
  )
}
