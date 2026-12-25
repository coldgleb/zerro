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
import { useMediaQueryValue } from '@/6-shared/hooks/useMediaQueryValue'
import { usePopup } from '@/6-shared/overlays'
import { ChevronLeftIcon, ChevronRightIcon } from '@/6-shared/ui/Icons'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import { useMobileLayout } from '@/6-shared/ui/layout/useMobileLayout'
import MonthSelectPopover from '@/6-shared/ui/MonthSelectPopover'
import { core } from '@/zerro-core/redux'
import { BareMccs } from './BareMccs'
import { MonthTab } from './MonthTab'
import { PlacesTab } from './PlacesTab'
import { PromoTab } from './PromoTab'
import { QuoteTab } from './QuoteTab'
import { RulesTab } from './RulesTab'
import { needsAction } from './model'

const tabs = ['month', 'promo', 'card', 'places', 'rules'] as const
type Tab = (typeof tabs)[number]
/** On a very wide screen Month also shows offers and card choice. */
const dashboardTabs: readonly Tab[] = ['month', 'places', 'rules']
const dashboardQuery = '(min-width: 2200px)'

export default function Bonuses() {
  const { t } = useTranslation('bonuses')
  const [tab, setTab] = useTab()
  const [month, setMonth] = useState(() => toISOMonth(new Date()))
  const plan = core.bonuses.usePlan()
  const hasPrograms = Object.keys(core.bonuses.usePrograms()).length > 0
  const waiting = plan.items.filter(needsAction).length
  const mobile = useMobileLayout()
  const dashboard = useMediaQueryValue(dashboardQuery)
  const visibleTabs = dashboard ? dashboardTabs : tabs
  const available = visibleTabs.includes(tab) ? tab : 'month'
  // Without programs the other tabs have nothing to show.
  const shown = hasPrograms ? available : 'rules'
  const getTabName = (id: Tab) =>
    mobile && id === 'card' ? t('shortTab_card') : t(`tab_${id}`)

  return (
    <>
      <title>{`${t('pageTitle')} | Zerro`}</title>
      <div className="flex flex-col gap-4 px-2 pt-2 pb-6 [.app-layout[data-navigation]:not([data-mobile])_&]:pl-0">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2">
          {/* As tall as the month switch, so that tabs stay put without it. */}
          <h1 className="m-0 flex min-h-10 items-center text-title">
            {t('pageTitle')}
          </h1>
          {hasPrograms && (
            <nav
              aria-label={t('sections')}
              className="-mx-2 flex flex-wrap gap-1 max-sm:order-1 max-sm:w-full max-sm:gap-0"
            >
              {visibleTabs.map(id => (
                <Button
                  key={id}
                  size="sm"
                  variant={shown === id ? 'secondary' : 'ghost'}
                  muted={shown !== id}
                  className="max-sm:px-2 max-sm:text-ui-14"
                  aria-current={shown === id ? 'page' : undefined}
                  onClick={() => setTab(id)}
                >
                  {getTabName(id)}
                  {id === 'month' && waiting > 0 && ` ${waiting}`}
                </Button>
              ))}
            </nav>
          )}
          {(shown === 'month' || shown === 'promo' || shown === 'rules') && (
            <MonthSwitch month={month} onChange={setMonth} />
          )}
        </header>
        {shown === 'month' && (
          <MonthTab
            month={month}
            onOpenRules={next => {
              setMonth(next)
              setTab('rules')
            }}
          >
            {dashboard && (
              <div className="flex min-w-0 flex-col gap-2">
                <QuoteTab narrow />
                <PromoTab month={month} />
              </div>
            )}
          </MonthTab>
        )}
        {shown === 'promo' && (
          <div className="w-full max-w-3xl">
            <PromoTab month={month} />
          </div>
        )}
        {shown === 'card' && <QuoteTab />}
        {shown === 'places' && (
          <div className="flex w-full max-w-3xl flex-col gap-4 md:gap-2">
            <BareMccs />
            <PlacesTab />
          </div>
        )}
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
