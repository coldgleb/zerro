import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toISODate } from '@/6-shared/helpers/date'
import { Amount } from '@/6-shared/ui/Amount'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Input } from '@/6-shared/ui/kit/Input'
import { ListRow } from '@/6-shared/ui/kit/ListRow'
import { Select, type SelectOption } from '@/6-shared/ui/kit/Select'
import { AccountIcon } from '@/3-widgets/account/AccountIcon'
import { useBonusText } from '@/3-widgets/bonus/useBonusText'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'

const searchLimit = 40

export function QuoteTab() {
  const { t } = useTranslation('bonuses')
  const plan = core.bonuses.usePlan()
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const merchants = core.merchants.useAll()
  const accounts = core.accounts.usePopulated()
  const explain = useBonusText()
  const [place, setPlace] = useState<string | null>(null)
  const [mcc, setMcc] = useState('')
  const [spent, setSpent] = useState(1000)

  const places = useMemo(() => {
    const names = new Map<string, number | undefined>()
    // Rules may name places that were never visited.
    Object.values(programs).forEach(program =>
      Object.values(program.categories).forEach(category =>
        category.merchants.forEach(name => names.set(name, undefined))
      )
    )
    Object.values(merchants).forEach(({ title, mcc }) =>
      names.set(title, mcc ?? undefined)
    )
    return names
  }, [programs, merchants])
  const options = useMemo(
    () =>
      [...places.keys()]
        .sort((a, b) => a.localeCompare(b))
        .map((name): SelectOption => ({ value: name, label: name })),
    [places]
  )
  const code = /^\d{4}$/.test(mcc) ? Number(mcc) : undefined
  const ready = (place !== null || code !== undefined) && spent > 0
  const quotes = ready
    ? core.bonuses.quote(
        plan,
        { programs, terms },
        { date: toISODate(new Date()), names: [place], mcc: code, spent }
      )
    : []

  return (
    <>
      <Card>
        <div className="grid gap-2 p-4 sm:grid-cols-[2fr_1fr_1fr]">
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
            onChange={next => {
              setPlace(next)
              const known = next === null ? undefined : places.get(next)
              setMcc(known ? core.bonuses.formatMcc(known) : '')
            }}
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
        </div>
      </Card>
      <Card title={t('bestCard')}>
        {!ready && <EmptyText>{t('quoteHint')}</EmptyText>}
        {quotes.map(quote => {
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
    </>
  )
}
