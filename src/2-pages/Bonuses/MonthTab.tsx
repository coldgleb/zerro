import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { Amount } from '@/6-shared/ui/Amount'
import { WarningIcon } from '@/6-shared/ui/Icons'
import { Button } from '@/6-shared/ui/kit/Button'
import { ListRow, ListRowButton } from '@/6-shared/ui/kit/ListRow'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { BonusAmount } from '@/3-widgets/bonus/BonusAmount'
import { BonusRow } from '@/3-widgets/bonus/BonusRow'
import { useTransactionDrawer } from '@/3-widgets/global/TransactionListDrawer'
import { accountTransactions } from '@/3-widgets/transaction/relatedTransactionFilters'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'
import { useLimitName } from './useLimitName'
import { getMonthWithoutRates, getProgramTotals, needsData } from './model'

const pageSize = 100

export function MonthTab(props: { month: TISOMonth; onOpenRules: () => void }) {
  const { month, onOpenRules } = props
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const accounts = core.accounts.usePopulated()
  const merchants = core.merchants.useAll()
  const adoptIncome = useAppCommand(core.bonuses.adoptIncome)
  const openTransactions = useTransactionDrawer()
  const limitName = useLimitName()
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [shown, setShown] = useState(pageSize)

  const items = useMemo(
    () => plan.items.filter(item => item.month === month).reverse(),
    [plan, month]
  )
  const totals = getProgramTotals(items, programs)
  const rubles = totals.reduce((sum, program) => sum + program.rubles, 0)
  const limits = plan.limits.filter(limit => limit.month === month)
  const unmatched = plan.unmatched.filter(income => income.month === month)
  const purchases = items.filter(item => !item.promo)
  const problems = purchases.filter(needsData)
  const visible = onlyProblems && problems.length ? problems : purchases
  const missing = getMonthWithoutRates(programs, terms, new Date())

  return (
    <>
      {missing && (
        <Card>
          <ListRow
            start={<WarningIcon className="text-ui-error" />}
            description={missing.programs.join(', ')}
            end={
              <Button size="xs" variant="secondary" onClick={onOpenRules}>
                {t('setRates')}
              </Button>
            }
          >
            {t('noRatesFor', { month: formatDate(missing.month, 'LLLL yyyy') })}
          </ListRow>
        </Card>
      )}
      <Card
        title={t('monthTotal')}
        actions={
          <Amount
            value={rubles}
            currency="RUB"
            noShade
            className="text-title tabular-nums"
          />
        }
      >
        {totals.map(({ id, program, total, posted }) => {
          const account = accounts[program.payout]
          const row = {
            description: [
              t('postedOf', { amount: posted.toLocaleString('ru-RU') }),
              account &&
                t('balanceOf', {
                  amount: (account.balance / program.unitRate).toLocaleString(
                    'ru-RU',
                    { maximumFractionDigits: 2 }
                  ),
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
          return account ? (
            <ListRowButton
              key={id}
              {...row}
              onClick={() => openTransactions(accountTransactions(account))}
            />
          ) : (
            <ListRow key={id} {...row} />
          )
        })}
      </Card>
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
      {limits.length > 0 && (
        <Card title={t('limits')}>
          {limits.map(limit => (
            <ListRow
              key={limit.id}
              description={limitName(limit)}
              end={
                <span>
                  <BonusAmount
                    value={Math.max(0, limit.remaining)}
                    className="text-ui-primary"
                  />
                  {' / '}
                  <BonusAmount
                    value={limit.amount}
                    unit={programs[limit.program]?.unit}
                  />
                </span>
              }
            >
              {programs[limit.program]?.name}
            </ListRow>
          ))}
        </Card>
      )}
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
        {visible.slice(0, shown).map(item => (
          <BonusRow key={item.id} item={item} />
        ))}
        {visible.length > shown && (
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
    </>
  )
}
