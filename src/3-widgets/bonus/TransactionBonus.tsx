import { useTranslation } from 'react-i18next'
import type { TTransactionId } from '@/6-shared/types'
import { ListRowHeader } from '@/6-shared/ui/kit/ListRow'
import { core } from '@/zerro-core/redux'
import { BonusRow } from './BonusRow'

/** Bonuses that this purchase earns, one row per program. */
export function TransactionBonus({ id }: { id: TTransactionId }) {
  const { t } = useTranslation('bonuses')
  const items = core.bonuses.usePlan().byTransaction[id]
  if (!items?.length) return null
  return (
    <section className="rounded-ui-control rounded-smooth bg-ui-highlight">
      <ListRowHeader>{t('bonus')}</ListRowHeader>
      {items.map(item => (
        <BonusRow key={item.id} item={item} hideTitle />
      ))}
    </section>
  )
}
