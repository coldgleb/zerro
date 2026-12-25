import { useTranslation } from 'react-i18next'
import { formatDate, prevMonth, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { WarningIcon } from '@/6-shared/ui/Icons'
import { Button } from '@/6-shared/ui/kit/Button'
import { ListRow } from '@/6-shared/ui/kit/ListRow'
import { toast } from '@/6-shared/ui/kit/Toast'
import { core } from '@/zerro-core/redux'
import { Card } from './Card'
import { getMonthWithoutRates } from './model'
import { useCopyTerms } from './useCopyTerms'

/** Offers the terms of the month before, or opens the rules if it has none. */
export function MissingRates(props: {
  onOpenRules: (month: TISOMonth) => void
}) {
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const missing = getMonthWithoutRates(programs, terms, new Date())
  return missing && <Reminder {...props} {...missing} />
}

function Reminder(props: {
  month: TISOMonth
  programIds: string[]
  onOpenRules: (month: TISOMonth) => void
}) {
  const { month, programIds, onOpenRules } = props
  const { t } = useTranslation('bonuses')
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const previous = toISOMonth(prevMonth(month))
  const copyTerms = useCopyTerms(previous)
  const copied = core.bonuses
    .getTermsPrograms(terms[previous])
    .filter(id => programIds.includes(id))
  const toNames = (ids: string[]) => ids.map(id => programs[id].name).join(', ')

  const copy = async () => {
    if (!(await copyTerms(copied))) return
    toast.add({
      type: 'success',
      title: t('termsCopied', {
        name: toNames(copied),
        month: formatDate(month, 'LLLL'),
      }),
    })
    onOpenRules(month)
  }

  return (
    <Card>
      <ListRow
        start={<WarningIcon className="text-ui-error" />}
        description={
          copied.length === programIds.length
            ? t('canCopyTerms', { month: formatDate(previous, 'MMMM') })
            : toNames(copied.length ? copied : programIds)
        }
        end={
          <Button
            size="xs"
            variant="secondary"
            onClick={() => (copied.length ? void copy() : onOpenRules(month))}
          >
            {t(copied.length ? 'copyRates' : 'setRates')}
          </Button>
        }
      >
        {t('noRatesFor', { month: formatDate(month, 'LLLL yyyy') })}
      </ListRow>
    </Card>
  )
}
