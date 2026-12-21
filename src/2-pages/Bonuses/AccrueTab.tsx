import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { accrualsToCheck, bonusAccruals } from '@/6-shared/localFlag'
import { useAsk } from '@/6-shared/overlays'
import { Button } from '@/6-shared/ui/kit/Button'
import { Checkbox } from '@/6-shared/ui/kit/Checkbox'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { toast } from '@/6-shared/ui/kit/Toast'
import { BonusRow } from '@/3-widgets/bonus/BonusRow'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'
import { needsAction, needsAmount } from './model'

export function AccrueTab() {
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const accrue = useAppCommand(core.bonuses.accrue)
  const enabled = bonusAccruals.use()
  const plan = core.bonuses.usePlan()
  const items = useMemo(() => plan.items.filter(needsAction).reverse(), [plan])
  const ready = items.filter(core.bonuses.isAccruable)
  const review = items.filter(item => item.status === 'review')
  const awaiting = items.filter(needsAmount)
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const selected = ready.filter(item => !skipped.has(item.id))

  const toggle = (id: string, on: boolean) =>
    setSkipped(previous => {
      const next = new Set(previous)
      if (on) next.delete(id)
      else next.add(id)
      return next
    })

  const enable = async () => {
    const confirmed = await ask<boolean>(
      <Confirm
        title={t('enableAccruals')}
        description={t('enableAccrualsDetails')}
        okText={t('enable')}
      />
    )
    if (confirmed) bonusAccruals.set(true)
  }

  return (
    <>
      {!enabled && (
        <Card
          title={t('accrualsOff')}
          actions={
            <Button size="sm" variant="secondary" onClick={enable}>
              {t('enable')}
            </Button>
          }
        >
          <EmptyText>{t('accrualsOffDetails')}</EmptyText>
        </Card>
      )}
      {review.length > 0 && (
        <Card title={t('toReview')}>
          {review.map(item => (
            <BonusRow key={item.id} item={item} />
          ))}
        </Card>
      )}
      {awaiting.length > 0 && (
        <Card title={t('toEnter')}>
          {awaiting.map(item => (
            <BonusRow key={item.id} item={item} />
          ))}
        </Card>
      )}
      <Card
        title={t('ready')}
        actions={
          ready.length > 0 && (
            <>
              <Button
                size="sm"
                variant="ghost"
                muted
                onClick={() =>
                  setSkipped(
                    new Set(selected.length ? ready.map(item => item.id) : [])
                  )
                }
              >
                {t(selected.length ? 'clearSelection' : 'selectAll')}
              </Button>
              <Button
                size="sm"
                disabled={!enabled || !selected.length}
                onClick={() => {
                  const { status } = accrue(selected.map(item => item.id))
                  if (status !== 'applied') return
                  accrualsToCheck.set(true)
                  toast.add({
                    type: 'success',
                    title: t('accrued', { count: selected.length }),
                    description: t('accruedDetails'),
                  })
                }}
              >
                {t('accrue', { number: selected.length })}
              </Button>
            </>
          )
        }
      >
        {!ready.length && <EmptyText>{t('nothingToAccrue')}</EmptyText>}
        {ready.map(item => (
          <div key={item.id} className="flex items-center pl-4">
            <Checkbox
              aria-label={t('selectBonus', {
                place: item.title || t('unknownPlace'),
              })}
              checked={!skipped.has(item.id)}
              onCheckedChange={on => toggle(item.id, on)}
            />
            <div className="min-w-0 flex-1">
              <BonusRow item={item} />
            </div>
          </div>
        ))}
      </Card>
    </>
  )
}
