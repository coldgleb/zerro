import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/6-shared/ui/kit/Button'
import { useAppCommand } from '@/store'
import { BonusRow } from '@/3-widgets/bonus/BonusRow'
import { core } from '@/zerro-core/redux'
import { BareMccs } from './BareMccs'
import { Card, EmptyText } from './Card'
import { needsAmount } from './model'

type TItem = core.bonuses.TBonusItem

const pageSize = 5

/** Bonuses of any month that wait for a person. All others accrue themselves. */
export function Notices() {
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const accrue = useAppCommand(core.bonuses.accrue)
  const decline = useAppCommand(core.bonuses.decline)
  const items = useMemo(() => [...plan.items].reverse(), [plan])
  const backlog = items.filter(core.bonuses.isBacklog)
  const backlogIds = backlog.map(item => item.id)
  return (
    <>
      <BareMccs onlyLikely />
      <NoticeCard
        title={t('toReview')}
        items={items.filter(item => item.status === 'review')}
      />
      <NoticeCard title={t('toEnter')} items={items.filter(needsAmount)} />
      {backlog.length > 0 && (
        <NoticeCard title={t('backlog')} items={backlog}>
          <EmptyText>{t('backlogHint')}</EmptyText>
          <div className="flex flex-wrap gap-2 px-4 pb-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => accrue(backlogIds)}
            >
              {t('accrue', { number: backlog.length })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              muted
              onClick={() => decline(backlogIds)}
            >
              {t('keepDeleted')}
            </Button>
          </div>
        </NoticeCard>
      )}
    </>
  )
}

function NoticeCard(props: {
  title: string
  items: TItem[]
  children?: ReactNode
}) {
  const { title, items, children } = props
  const { t } = useTranslation('bonuses')
  const [shown, setShown] = useState(pageSize)
  if (!items.length) return null
  return (
    <Card title={title}>
      {children}
      {items.slice(0, shown).map(item => (
        <BonusRow key={item.id} item={item} />
      ))}
      {items.length > shown && (
        <div className="px-4 py-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShown(count => count + pageSize * 4)}
          >
            {t('showMore')}
          </Button>
        </div>
      )}
    </Card>
  )
}
