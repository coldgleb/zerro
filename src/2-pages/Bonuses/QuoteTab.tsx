import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { subDays } from 'date-fns'
import { toISODate } from '@/6-shared/helpers/date'
import { Amount } from '@/6-shared/ui/Amount'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Button } from '@/6-shared/ui/kit/Button'
import { Chip } from '@/6-shared/ui/kit/Chip'
import { Input } from '@/6-shared/ui/kit/Input'
import { ListRow } from '@/6-shared/ui/kit/ListRow'
import { Select, type SelectOption } from '@/6-shared/ui/kit/Select'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { AccountIcon } from '@/3-widgets/account/AccountIcon'
import { useBonusText } from '@/3-widgets/bonus/useBonusText'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'
import { getFrequentPlaces, getTightestLimit } from './model'
import { usePlaces } from './usePlaces'

const searchLimit = 40
const frequentLimit = 6
const frequentDays = 90

/** `narrow` stacks everything in one column of a wider page. */
export function QuoteTab({ narrow }: { narrow?: boolean }) {
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const accounts = core.accounts.usePopulated()
  const explain = useBonusText()
  const setPlaceMcc = useAppCommand(core.bonuses.setPlaceMcc)
  const [place, setPlace] = useState<string | null>(null)
  const [mcc, setMcc] = useState('')
  const [spent, setSpent] = useState(1000)

  const places = usePlaces()
  const mccs = useMemo(
    () => new Map(places.map(({ name, mcc }) => [name, mcc])),
    [places]
  )
  const options = useMemo(
    () =>
      places.map(({ name }): SelectOption => ({ value: name, label: name })),
    [places]
  )
  const favourites = useMemo(
    () =>
      getFrequentPlaces(
        plan.items,
        name => mccs.get(name) !== undefined,
        toISODate(subDays(new Date(), frequentDays))
      ).slice(0, frequentLimit),
    [plan, mccs]
  )
  const choosePlace = (next: string | null) => {
    setPlace(next)
    const known = next === null ? undefined : mccs.get(next)
    setMcc(known ? core.bonuses.formatMcc(known) : '')
  }
  const code = /^\d{4}$/.test(mcc) ? Number(mcc) : undefined
  const ready = (place !== null || code !== undefined) && spent > 0
  const quotes = ready
    ? core.bonuses.quote(
        plan,
        { programs, terms },
        { date: toISODate(new Date()), names: [place], mcc: code, spent }
      )
    : []
  const best = quotes[0]?.rubles > 0 ? quotes[0] : undefined

  return (
    <div
      className={cn(
        'grid items-start gap-4 md:gap-2',
        !narrow && 'md:grid-cols-[360px_minmax(0,768px)]'
      )}
    >
      <Card title={narrow && t('tab_card')}>
        <div className="grid grid-cols-2 gap-2 p-4 *:first:col-span-2">
          <Select
            label={t('place')}
            labelMode="floating"
            placeholder={t('anyPlace')}
            items={options}
            value={place}
            search={{
              label: t('findPlace'),
              filter: (_, query) => {
                const text = query.trim().toLowerCase()
                const found = options.filter(option =>
                  option.label.toLowerCase().includes(text)
                )
                return { items: found.slice(0, searchLimit) }
              },
            }}
            onChange={choosePlace}
          />
          <Input
            label="MCC"
            labelMode="floating"
            inputMode="numeric"
            maxLength={4}
            value={mcc}
            onValueChange={setMcc}
            invalid={mcc !== '' && code === undefined}
          />
          <AmountInput
            label={t('spent')}
            labelMode="floating"
            value={spent}
            onChange={setSpent}
          />
          {place !== null && code && code !== mccs.get(place) && (
            <Button
              variant="secondary"
              className="col-span-2"
              onClick={() => setPlaceMcc(place, code)}
            >
              {t('rememberMcc')}
            </Button>
          )}
          {favourites.length > 0 && (
            <div
              role="group"
              aria-label={t('frequentPlaces')}
              className="col-span-2 flex flex-wrap gap-2 pt-1"
            >
              {favourites.map(name => (
                <Chip
                  key={name}
                  checked={place === name}
                  onClick={() => choosePlace(name)}
                >
                  {name}
                </Chip>
              ))}
            </div>
          )}
        </div>
      </Card>
      <Card title={t('bestCard')}>
        {!ready && <EmptyText>{t('quoteHint')}</EmptyText>}
        {best && <BestCard quote={best} />}
        {(best ? quotes.slice(1) : quotes).map(quote => {
          const account = accounts[quote.account]
          return (
            <ListRow
              key={`${quote.programId}:${quote.account}`}
              start={account && <AccountIcon account={account} />}
              description={[
                programs[quote.programId].name,
                explain(quote),
                quote.cut > 0 && t('cutByLimit'),
              ]
                .filter(Boolean)
                .join(' · ')}
              end={
                <Amount
                  value={quote.rubles}
                  currency="RUB"
                  decimals="ifAny"
                  noShade
                  className="text-ui-primary tabular-nums"
                />
              }
            >
              {account?.title ?? t('unknownCard')}
            </ListRow>
          )
        })}
      </Card>
    </div>
  )
}

function BestCard({ quote }: { quote: core.bonuses.TBonusQuote }) {
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const program = core.bonuses.usePrograms()[quote.programId]
  const account = core.accounts.usePopulated()[quote.account]
  const explain = useBonusText()
  const limit = getTightestLimit(plan.limits, quote, toISODate(new Date()))
  return (
    <div className="mx-4 mb-2 rounded-ui-control bg-ui-selected p-4 rounded-smooth">
      <div className="flex items-center gap-3">
        <span className="flex size-6 shrink-0 items-center justify-center *:size-6">
          <AccountIcon account={account} />
        </span>
        <span className="min-w-0 flex-1 text-ui-20 font-medium wrap-anywhere">
          {account?.title ?? t('unknownCard')}
        </span>
        <Amount
          value={quote.rubles}
          currency="RUB"
          decimals="ifAny"
          noShade
          className="text-ui-20 font-medium text-ui-success tabular-nums"
        />
      </div>
      <div className="pl-9 text-ui-14 text-ui-secondary">
        <div>
          {[program.name, explain(quote), quote.cut > 0 && t('cutByLimit')]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {limit && (
          <div>
            {t('beforeLimit', {
              left: Math.max(0, limit.remaining).toLocaleString('ru-RU'),
              amount: `${limit.amount.toLocaleString('ru-RU')}${limit.spending ? '\u00a0₽' : ''}`,
            })}
          </div>
        )}
      </div>
    </div>
  )
}
