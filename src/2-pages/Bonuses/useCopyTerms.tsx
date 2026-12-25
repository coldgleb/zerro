import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import { formatDate, nextMonth, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { useAsk } from '@/6-shared/overlays'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'

/** Copies the terms of the given programs to the next month. */
export function useCopyTerms(month: TISOMonth) {
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const patchRules = useAppCommand(core.bonuses.patchRules)

  return async (programIds: string[]): Promise<boolean> => {
    const next = toISOMonth(nextMonth(month))
    const replaced = core.bonuses
      .getTermsPrograms(terms[next])
      .filter(id => programIds.includes(id) && programs[id])
    if (replaced.length) {
      const confirmed = await ask<boolean>(
        <Confirm
          title={t('replaceTerms')}
          description={t('replaceTermsDetails', {
            month: formatDate(next, 'LLLL'),
            programs: replaced.map(id => programs[id].name).join(', '),
          })}
          okText={t('replace')}
        />
      )
      if (!confirmed) return false
    }
    const { status } = patchRules([
      core.bonuses.getCopyIntent(
        { programs, terms },
        month,
        next,
        programIds,
        uuid
      ),
    ])
    return status !== 'blocked'
  }
}
