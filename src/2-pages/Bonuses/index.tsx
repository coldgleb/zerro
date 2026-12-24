import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  formatDate,
  nextMonth,
  prevMonth,
  toISOMonth,
} from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { usePopup } from '@/6-shared/overlays'
import { ChevronLeftIcon, ChevronRightIcon } from '@/6-shared/ui/Icons'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import MonthSelectPopover from '@/6-shared/ui/MonthSelectPopover'
import { core } from '@/zerro-core/redux'
import { AccrueTab } from './AccrueTab'
import { MonthTab } from './MonthTab'
import { PromoTab } from './PromoTab'
import { QuoteTab } from './QuoteTab'
import { RulesTab } from './RulesTab'
import { needsAction } from './model'

const tabs = ['month', 'accrue', 'promo', 'card', 'rules'] as const
type Tab = (typeof tabs)[number]

export default function Bonuses() {
  const { t } = useTranslation('bonuses')
  const [tab, setTab] = useTab()
  const [month, setMonth] = useState(() => toISOMonth(new Date()))
  const plan = core.bonuses.usePlan()
  const hasPrograms = Object.keys(core.bonuses.usePrograms()).length > 0
  const waiting = plan.items.filter(needsAction).length
  // Without programs the other tabs have nothing to show.
  const shown = hasPrograms ? tab : 'rules'

  return (
    <>
      <title>{`${t('pageTitle')} | Zerro`}</title>
      <div className="flex flex-col gap-4 px-2 pt-2 pb-6 [.app-layout[data-navigation]:not([data-mobile])_&]:pl-0">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2">
          <h1 className="m-0 text-title">{t('pageTitle')}</h1>
          {hasPrograms && (
            <nav
              aria-label={t('sections')}
              className="-mx-2 flex flex-wrap gap-1 max-sm:order-1 max-sm:w-full max-sm:gap-0"
            >
              {tabs.map(id => (
                <Button
                  key={id}
                  size="sm"
                  variant={shown === id ? 'secondary' : 'ghost'}
                  muted={shown !== id}
                  className="max-sm:px-2 max-sm:text-ui-14"
                  aria-current={shown === id ? 'page' : undefined}
                  onClick={() => setTab(id)}
                >
                  {t(`tab_${id}`)}
                  {id === 'accrue' && waiting > 0 && ` ${waiting}`}
                </Button>
              ))}
            </nav>
          )}
          {(shown === 'month' || shown === 'promo' || shown === 'rules') && (
            <MonthSwitch month={month} onChange={setMonth} />
          )}
        </header>
        {shown === 'month' && (
          <MonthTab month={month} onOpenRules={() => setTab('rules')} />
        )}
        {shown === 'accrue' && <AccrueTab />}
        {shown === 'promo' && <PromoTab month={month} />}
        {shown === 'card' && <QuoteTab />}
        {shown === 'rules' && <RulesTab month={month} onMonth={setMonth} />}
      </div>
    </>
  )
}

function useTab(): [Tab, (tab: Tab) => void] {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const tab = tabs.find(id => id === params.get('tab')) ?? 'month'
  return [
    tab,
    // The overlay host keeps its own data in the router state.
    next => navigate({ search: `?tab=${next}` }, { replace: true, state }),
  ]
}

function MonthSwitch(props: {
  month: TISOMonth
  onChange: (month: TISOMonth) => void
}) {
  const { month, onChange } = props
  const { t } = useTranslation('bonuses')
  const popup = usePopup()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  return (
    <div className="ml-auto flex items-center">
      <IconButton
        label={t('previousMonth')}
        variant="ghost"
        muted
        size="sm"
        onClick={() => onChange(toISOMonth(prevMonth(month)))}
      >
        <ChevronLeftIcon />
      </IconButton>
      <Button
        ref={setAnchor}
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={popup.open}
        onClick={() => popup.setOpen(true)}
      >
        {formatDate(month, 'LLLL yyyy')}
      </Button>
      <IconButton
        label={t('nextMonth')}
        variant="ghost"
        muted
        size="sm"
        onClick={() => onChange(toISOMonth(nextMonth(month)))}
      >
        <ChevronRightIcon />
      </IconButton>
      <MonthSelectPopover
        open={popup.open}
        anchorEl={anchor}
        value={month}
        onClose={() => popup.setOpen(false)}
        onChange={next => {
          onChange(next)
          popup.setOpen(false)
        }}
      />
    </div>
  )
}
