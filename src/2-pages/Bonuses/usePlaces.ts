import { useMemo } from 'react'
import { subYears } from 'date-fns'
import { toISODate } from '@/6-shared/helpers/date'
import { useAppSelector } from '@/store'
import { core } from '@/zerro-core/redux'
import { getPlaces } from './model'

/** Every known place. Visits are counted over the last year. */
export function usePlaces() {
  const programs = core.bonuses.usePrograms()
  const merchants = core.merchants.useAll()
  const transactions = useAppSelector(core.transactions.selectAll)
  const since = toISODate(subYears(new Date(), 1))
  return useMemo(
    () => getPlaces(programs, merchants, transactions, since),
    [programs, merchants, transactions, since]
  )
}
