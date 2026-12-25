import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { formatMoney } from '@/6-shared/helpers/money/format'
import { ListRowButton, ListRowHeader } from '@/6-shared/ui/kit/ListRow'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { AccountIcon } from '@/3-widgets/account/AccountIcon'
import { BonusAmount } from '@/3-widgets/bonus/BonusAmount'
import { useOpenBonus } from '@/3-widgets/bonus/BonusDialog'
import { ProgramIcon } from '@/3-widgets/bonus/ProgramIcon'
import { usePromoDialog } from '@/3-widgets/bonus/PromoDialog'
import { formatRate, useBonusText } from '@/3-widgets/bonus/useBonusText'
import { core } from '@/zerro-core/redux'
import { getEnteredRate, type TListEntry } from './model'
import { SplitLine } from './SplitLine'

type TItem = core.bonuses.TBonusItem

/** Purchases and separate offers under their days. */
export function PurchaseList({ entries }: { entries: TListEntry[] }) {
  const days = useMemo(() => groupByDay(entries), [entries])
  return days.map(([date, rows]) => (
    <div key={date} className="break-inside-avoid pb-2">
      <ListRowHeader>{formatDate(date, 'd MMMM, EEEEEE')}</ListRowHeader>
      {rows.map(({ item, offers }) => {
        const Row = item.promo ? OfferRow : PurchaseRow
        return <Row key={item.id} item={item} offers={offers} />
      })}
    </div>
  ))
}

function PurchaseRow({ item, offers }: TListEntry) {
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[item.programId]
  const accounts = core.accounts.usePopulated()
  const explain = useBonusText()
  const openBonus = useOpenBonus()
  const openPromo = usePromoDialog()
  const account = item.account ? accounts[item.account] : undefined
  const spent = formatMoney(item.spent, account?.fxCode, 'ifAny')
  const category = program?.categories[item.categoryId ?? '']
  const calculated =
    item.override === undefined && item.rate !== undefined && !!category
  const entered =
    program && account?.fxCode === 'RUB'
      ? getEnteredRate(item, program)
      : undefined
  const offered = offers.reduce((sum, offer) => sum + (offer.amount ?? 0), 0)
  const total = offers.length ? (item.amount ?? 0) + offered : item.amount
  const raised = calculated && !category.base && !!item.amount
  const details = [
    program?.name,
    ...(calculated
      ? [
          t('rateOf', { rate: formatRate(item.rate!), amount: spent }),
          !category.base && category.name,
        ]
      : [
          entered === undefined
            ? spent
            : t('rateOf', { rate: formatRate(entered, 1), amount: spent }),
          !program?.manual && explain(item),
        ]),
    item.cut > 0 && t('cutByLimit'),
  ]
  const attention = item.status === 'review' || item.status === 'blocked'
  const status = getStatusText()

  function getStatusText() {
    // An accrued purchase needs nothing more, so it stays quiet.
    if (item.status === 'none' || item.status === 'posted') return null
    if (item.status === 'create') return t('waiting')
    if (item.status === 'blocked' && item.reason === 'noMcc')
      return t('enterMcc')
    return t(`status_${item.status}`)
  }

  const row = (
    <ListRowButton
      start={
        program?.manual ? (
          <ProgramIcon program={program} />
        ) : (
          <AccountIcon account={account} />
        )
      }
      onClick={() => openBonus(item.id)}
      description={details.filter(Boolean).join(' · ')}
      end={
        <span className="flex flex-col items-end">
          {total !== undefined && (
            <BonusAmount
              value={total}
              unit={program?.unit}
              className={cn(
                total ? 'text-ui-primary' : 'text-ui-secondary',
                raised && 'font-medium text-ui-success'
              )}
            />
          )}
          {status && (
            <span
              className={cn(
                'text-ui-14',
                attention && 'text-ui-error',
                item.status === 'awaiting' && 'text-ui-primary'
              )}
            >
              {status}
            </span>
          )}
        </span>
      }
    >
      {item.title || t('unknownPlace')}
    </ListRowButton>
  )
  if (!offers.length) return row
  return (
    <div className="pb-2">
      {row}
      <SplitLine
        label={t('regularBonus')}
        value={item.amount}
        unit={program?.unit}
      />
      {offers.map(offer => (
        <SplitLine
          key={offer.id}
          label={getOfferLabel(offer)}
          value={offer.amount}
          unit={program?.unit}
          onClick={() => openPromo({ item: offer })}
        />
      ))}
    </div>
  )

  function getOfferLabel({ promo, status }: TItem) {
    const name = promo?.name
      ? t('promoNamed', { name: promo.name })
      : t('promo')
    if (status === 'none' || status === 'posted') return name
    const state = status === 'create' ? t('waiting') : t(`status_${status}`)
    return `${name} · ${state}`
  }
}

/** Offer points without a purchase that the same program counts this month. */
function OfferRow({ item }: TListEntry) {
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[item.programId]
  const openPromo = usePromoDialog()
  const name = item.promo?.name
  const { status } = item
  const waiting = status === 'create'
  const settled = status === 'none' || status === 'posted'
  return (
    <ListRowButton
      start={<ProgramIcon program={program} />}
      onClick={() => openPromo({ item })}
      description={[program?.name, t('promo'), item.title && name]
        .filter(Boolean)
        .join(' · ')}
      end={
        <span className="flex flex-col items-end">
          <BonusAmount
            value={item.amount ?? 0}
            unit={program?.unit}
            className="text-ui-primary"
          />
          {!settled && (
            <span
              className={cn(
                'text-ui-14',
                status === 'review' && 'text-ui-error'
              )}
            >
              {waiting ? t('waiting') : t(`status_${status}`)}
            </span>
          )}
        </span>
      }
    >
      {item.title || name || t('promo')}
    </ListRowButton>
  )
}

function groupByDay(entries: TListEntry[]): [TItem['date'], TListEntry[]][] {
  const days = new Map<TItem['date'], TListEntry[]>()
  entries.forEach(entry => {
    const day = days.get(entry.item.date)
    if (day) day.push(entry)
    else days.set(entry.item.date, [entry])
  })
  return [...days]
}
