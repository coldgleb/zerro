import { useTranslation } from 'react-i18next'
import { Button } from '@/6-shared/ui/kit/Button'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'

/** An accrual changed outside the calculation waits for a decision. */
export function BonusReview(props: {
  item: core.bonuses.TBonusItem
  onResolved?: () => void
}) {
  const { item, onResolved } = props
  const { t } = useTranslation('bonuses')
  const resolve = useAppCommand(core.bonuses.resolve)
  const decide = (decision: 'keep' | 'recalculate') => {
    if (resolve(item.id, decision).status !== 'blocked') onResolved?.()
  }
  const merge = useAppCommand(core.bonuses.merge)
  const resolvable = item.review === 'edited' || item.review === 'deleted'
  return (
    <div className="rounded-ui-control rounded-smooth bg-ui-error/10 p-4">
      <p className="m-0">{t(getReviewText(item))}</p>
      {item.review === 'multiple' && (
        <Button
          size="sm"
          variant="secondary"
          className="mt-3"
          onClick={() => {
            if (merge(item.id).status !== 'blocked') onResolved?.()
          }}
        >
          {t('mergeAccruals')}
        </Button>
      )}
      {resolvable && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => decide('keep')}>
            {t(
              item.review === 'edited'
                ? 'keepEdited'
                : item.burn
                  ? 'keepBurnDeleted'
                  : 'keepDeleted'
            )}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => decide('recalculate')}
          >
            {t('recalculate')}
          </Button>
        </div>
      )}
    </div>
  )
}

function getReviewText({ burn, review }: core.bonuses.TBonusItem) {
  if (burn && review === 'edited') return 'burnEdited'
  if (burn && review === 'deleted') return 'burnDeleted'
  return `review_${review!}` as const
}
