import { useTranslation } from 'react-i18next'
import type { TTransactionId } from '@/6-shared/types'
import { AddIcon } from '@/6-shared/ui/Icons'
import { ListRowButton, ListRowHeader } from '@/6-shared/ui/kit/ListRow'
import { useAppSelector } from '@/store'
import { core } from '@/zerro-core/redux'
import { BonusRow } from './BonusRow'
import { usePromoDialog } from './PromoDialog'

/** Bonuses that this purchase earns: one row per program, then its offers. */
export function TransactionBonus({ id }: { id: TTransactionId }) {
  const { t } = useTranslation('bonuses')
  const items = core.bonuses.usePlan().byTransaction[id] ?? []
  const programs = Object.values(core.bonuses.usePrograms())
  const transaction = useAppSelector(core.transactions.selectAll)[id]
  const openPromo = usePromoDialog()
  const canAdd =
    programs.some(program => !program.archived) &&
    !!transaction &&
    !transaction.deleted &&
    transaction.outcome > 0 &&
    // A transfer is a purchase only when a program already counts it.
    (transaction.income === 0 || items.length > 0) &&
    programs.every(program => program.payout !== transaction.outcomeAccount)
  if (!items.length && !canAdd) return null
  return (
    <section className="rounded-ui-control rounded-smooth bg-ui-highlight">
      <ListRowHeader>{t('bonus')}</ListRowHeader>
      {items.map(item => (
        <BonusRow key={item.id} item={item} hideTitle />
      ))}
      {canAdd && (
        <ListRowButton
          start={<AddIcon />}
          onClick={() => openPromo({ transactionId: id })}
        >
          {t('addPromo')}
        </ListRowButton>
      )}
    </section>
  )
}
