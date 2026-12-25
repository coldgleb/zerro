import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/6-shared/ui/kit/Button'
import { Input } from '@/6-shared/ui/kit/Input'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'
import { getPlacesWithoutMcc, type TPlace } from './model'
import { usePlaces } from './usePlaces'

const pageSize = 50

/** Places that keep no code yet, to enter each of them once. */
export function PlacesTab() {
  const { t } = useTranslation('bonuses')
  const all = usePlaces()
  const places = useMemo(() => getPlacesWithoutMcc(all), [all])
  const [limit, setLimit] = useState(pageSize)
  return (
    <Card title={t('placesWithoutMcc')}>
      <EmptyText>
        {places.length ? t('placesWithoutMccHint') : t('noPlacesWithoutMcc')}
      </EmptyText>
      {places.length > 0 && (
        <ul className="m-0 list-none p-0">
          {places.slice(0, limit).map(place => (
            <PlaceRow key={place.name} place={place} />
          ))}
        </ul>
      )}
      {places.length > limit && (
        <div className="px-4 py-2">
          <Button
            variant="secondary"
            onClick={() => setLimit(limit + pageSize)}
          >
            {t('showMore')}
          </Button>
        </div>
      )}
    </Card>
  )
}

function PlaceRow({ place: { name, visits, codes } }: { place: TPlace }) {
  const { t } = useTranslation('bonuses')
  const setPlaceMcc = useAppCommand(core.bonuses.setPlaceMcc)
  // Different codes mean that no single one may fit, so a person decides.
  const [text, setText] = useState(
    codes.length === 1 ? core.bonuses.formatMcc(codes[0]) : ''
  )
  const valid = /^\d{4}$/.test(text) && Number(text) > 0
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
      <div className="min-w-0 flex-1 basis-24">
        <div className="wrap-anywhere">{name}</div>
        <div className="text-ui-14 text-ui-secondary">
          {[
            t('visits', { count: visits }),
            codes.length === 1 && t('mccFromPurchases'),
            codes.length > 1 &&
              t('differentMccs', {
                codes: codes.map(core.bonuses.formatMcc).join(', '),
              }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={event => {
          event.preventDefault()
          if (valid) setPlaceMcc(name, Number(text))
        }}
      >
        <Input
          label={t('mccOf', { name })}
          size="sm"
          className="w-24"
          placeholder="MCC"
          inputMode="numeric"
          maxLength={4}
          value={text}
          onValueChange={setText}
          invalid={text.length === 4 && !valid}
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!valid}>
          {t('remember')}
        </Button>
      </form>
    </li>
  )
}
