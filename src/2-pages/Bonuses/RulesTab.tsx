import { useId, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'react-redux'
import { Amount } from '@/6-shared/ui/Amount'
import { formatDate, nextMonth, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { useAsk } from '@/6-shared/overlays'
import { AddIcon, ChevronRightIcon, MoreHorizIcon } from '@/6-shared/ui/Icons'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { ListRowButton, ListRowHeader } from '@/6-shared/ui/kit/ListRow'
import { Menu, type MenuItem } from '@/6-shared/ui/kit/Menu'
import { toast } from '@/6-shared/ui/kit/Toast'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { BonusAmount } from '@/3-widgets/bonus/BonusAmount'
import { ProgramIcon } from '@/3-widgets/bonus/ProgramIcon'
import { compareProgramKinds } from '@/3-widgets/bonus/programOrder'
import { formatRate } from '@/3-widgets/bonus/useBonusText'
import {
  downloadRules,
  importRules,
  previewRules,
} from '@/4-features/bonuses/rulesFile'
import { useAppDispatch, type RootState } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'
import { CardPageDialog } from './CardPageDialog'
import { ExceptionsDialog, mergeMatchers } from './ExceptionsDialog'
import { LimitDialog } from './LimitDialog'
import { StandingDialog } from './StandingDialog'
import { PasteRulesDialog } from './PasteRulesDialog'
import { ProgramDialog } from './ProgramDialog'
import { RuleDialog } from './RuleDialog'
import { useCopyTerms } from './useCopyTerms'
import { useLimitName, useRuleScope } from './useLimitName'

export function RulesTab(props: {
  month: TISOMonth
  onMonth: (month: TISOMonth) => void
}) {
  const { month, onMonth } = props
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const programs = core.bonuses.usePrograms()
  const terms = core.bonuses.useTerms()
  const copyTerms = useCopyTerms(month)
  const next = toISOMonth(nextMonth(month))
  const sorted = Object.entries(programs).sort(
    ([, a], [, b]) =>
      Number(!!a.archived) - Number(!!b.archived) ||
      compareProgramKinds(a, b) ||
      a.name.localeCompare(b.name)
  )
  const withTerms = core.bonuses
    .getTermsPrograms(terms[month])
    .filter(id => programs[id])

  return (
    <>
      {!sorted.length && (
        <Card title={t('noPrograms')}>
          <EmptyText>{t('noProgramsDetails')}</EmptyText>
        </Card>
      )}
      <Card>
        <div className="flex flex-wrap gap-2 px-4 py-2">
          {withTerms.length > 0 && (
            <Button
              size="sm"
              onClick={async () => {
                if (await copyTerms(withTerms)) onMonth(next)
              }}
            >
              {t('copyAllTerms', { month: formatDate(next, 'LLLL') })}
            </Button>
          )}
          <Button
            size="sm"
            variant={withTerms.length > 0 ? 'secondary' : 'primary'}
            onClick={() => void ask(<ProgramDialog />)}
          >
            <AddIcon data-icon="inline-start" />
            {t('addProgram')}
          </Button>
          <RulesFileButtons canExport={sorted.length > 0} />
        </div>
      </Card>
      <div className="grid items-start gap-4 md:grid-cols-[repeat(auto-fill,minmax(400px,1fr))] md:gap-2">
        {sorted.map(([id, program]) => (
          <ProgramCard key={id} id={id} program={program} month={month} />
        ))}
      </div>
    </>
  )
}

function ProgramCard(props: {
  id: string
  program: core.bonuses.TBonusProgram
  month: TISOMonth
}) {
  const { id, program, month } = props
  const [open, setOpen] = useState(false)
  const contentId = useId()
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const programs = core.bonuses.usePrograms()
  const allTerms = core.bonuses.useTerms()
  const terms = allTerms[month]
  const limitName = useLimitName()
  const getScope = useRuleScope()
  const copyTerms = useCopyTerms(month)
  const nextName = formatDate(toISOMonth(nextMonth(month)), 'LLLL')
  const rates = Object.values(terms?.rates ?? {}).filter(
    rate => rate.program === id
  )
  const limits = Object.entries(terms?.limits ?? {}).filter(
    ([, limit]) => limit.program === id
  )
  const topRate = (categoryId: string) =>
    Math.max(
      -1,
      ...rates.filter(r => r.category === categoryId).map(r => r.rate)
    )
  const describe = (
    rule: Pick<core.bonuses.TBonusException, 'mcc' | 'merchants'>
  ) =>
    [
      rule.mcc.length && `MCC ${core.bonuses.formatMccRanges(rule.mcc)}`,
      rule.merchants.join(', '),
    ]
      .filter(Boolean)
      .join(' · ')
  const categories = Object.entries(program.categories)
    .filter(([, category]) => core.bonuses.isInMonth(category, month))
    .sort(
      ([a, left], [b, right]) =>
        Number(!!right.base) - Number(!!left.base) ||
        topRate(b) - topRate(a) ||
        left.name.localeCompare(right.name)
    )
  const earning = categories.filter(([categoryId]) => topRate(categoryId) > 0)
  const summary = program.manual
    ? [t('manualProgram')]
    : earning.map(([key, { name }]) => `${formatRate(topRate(key))} ${name}`)
  const categoryIds = new Set(categories.map(([categoryId]) => categoryId))
  // The limits of a category stand under it, the others in their own section.
  const otherLimits = limits.filter(
    ([, limit]) =>
      !core.bonuses.isOverallLimit(limit) &&
      (!limit.category || !categoryIds.has(limit.category))
  )
  const editLimit = (limitId: string) =>
    void ask(<LimitDialog programId={id} limitId={limitId} month={month} />)
  const getStanding = (kind: core.bonuses.TStandingKind) =>
    core.bonuses.getStandingState(
      { programs, terms: allTerms },
      id,
      kind,
      month
    )
  const overallLimit = getStanding('limit')
  const threshold = getStanding('threshold')
  const isException = ({ own, standing }: typeof threshold) =>
    own !== undefined && standing !== undefined
  const editOverallLimit = () =>
    void ask(<StandingDialog programId={id} kind="limit" month={month} />)
  const editThreshold = () =>
    void ask(<StandingDialog programId={id} kind="threshold" month={month} />)
  const exceptions = Object.values(program.exceptions).filter(rule =>
    core.bonuses.isInMonth(rule, month)
  )
  const editExceptions = () =>
    void ask(<ExceptionsDialog programId={id} month={month} />)

  const menuLabel = t('programActions', { name: program.name })
  const settings: MenuItem = {
    id: 'settings',
    label: t('programSettings'),
    onSelect: () => void ask(<ProgramDialog id={id} />),
  }
  const actions: MenuItem[] = program.manual
    ? [settings]
    : [
        {
          id: 'category',
          label: t('addCategory'),
          onSelect: () => void ask(<RuleDialog programId={id} month={month} />),
        },
        {
          id: 'limit',
          label: t('addLimit'),
          onSelect: () =>
            void ask(<LimitDialog programId={id} month={month} />),
        },
        { id: 'overall', label: t('wholeProgram'), onSelect: editOverallLimit },
        { id: 'threshold', label: t('threshold'), onSelect: editThreshold },
        ...(exceptions.length
          ? []
          : [
              {
                id: 'exceptions',
                label: t('addExceptions'),
                onSelect: editExceptions,
              },
            ]),
        { id: 'compare-line', type: 'separator' },
        {
          id: 'compare',
          label: t('compareCardPage'),
          onSelect: () => void compareCardPage(),
        },
        ...(rates.length + limits.length > 0 || threshold.own !== undefined
          ? [
              {
                id: 'copy',
                label: t('copyTerms', { month: nextName }),
                onSelect: () => void copyToNextMonth(),
              },
            ]
          : []),
        { id: 'settings-line', type: 'separator' },
        settings,
      ]

  async function compareCardPage() {
    const applied = await ask<number>(
      <CardPageDialog programId={id} month={month} />
    )
    if (applied)
      toast.add({
        type: 'success',
        title: t('cardPageApplied', { name: program.name }),
      })
  }
  async function copyToNextMonth() {
    if (await copyTerms([id]))
      toast.add({
        type: 'success',
        title: t('termsCopied', { name: program.name, month: nextName }),
      })
  }

  return (
    <Card
      title={
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          className="flex w-full cursor-pointer items-start gap-2 rounded-ui-control-inner border-0 bg-transparent p-0 py-2 text-left text-inherit [font:inherit] focusable"
          onClick={() => setOpen(!open)}
        >
          <ChevronRightIcon
            className={cn(
              'mt-0.5 shrink-0 text-ui-secondary transition-transform motion-reduce:transition-none',
              open && 'rotate-90'
            )}
          />
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center *:size-5">
            <ProgramIcon program={program} />
          </span>
          <span className="min-w-0">
            {program.name}
            {program.archived && (
              <span className="font-normal text-ui-secondary">
                {' · '}
                {t('archived')}
              </span>
            )}
            {!open &&
              summary.map(line => (
                <span
                  key={line}
                  className="block text-ui-14 font-normal text-ui-secondary"
                >
                  {line}
                </span>
              ))}
          </span>
        </button>
      }
      actions={
        <>
          <Menu
            label={menuLabel}
            items={actions}
            trigger={
              <IconButton label={menuLabel} variant="ghost" muted size="sm">
                <MoreHorizIcon />
              </IconButton>
            }
          />
        </>
      }
    >
      <div id={contentId} hidden={!open}>
        {open && program.manual && (
          <ListRowButton
            description={program.manual.merchants.join(', ')}
            onClick={() => void ask(<ProgramDialog id={id} />)}
          >
            {t('manualProgram')}
          </ListRowButton>
        )}
        {open && !program.manual && (
          <>
            {categories.map(([categoryId, category]) => {
              const rate = topRate(categoryId)
              return (
                <div key={categoryId}>
                  <ListRowButton
                    description={
                      category.base ? t('baseCategory') : describe(category)
                    }
                    end={
                      rate < 0 ? (
                        t('noRate')
                      ) : (
                        <span
                          className={cn(
                            'text-ui-primary tabular-nums',
                            rate > 0 &&
                              !category.base &&
                              'font-medium text-ui-success'
                          )}
                        >
                          {formatRate(rate)}
                        </span>
                      )
                    }
                    onClick={() =>
                      void ask(
                        <RuleDialog
                          programId={id}
                          ruleId={categoryId}
                          month={month}
                        />
                      )
                    }
                  >
                    {category.name}
                  </ListRowButton>
                  {limits
                    .filter(([, limit]) => limit.category === categoryId)
                    .map(([limitId, limit]) => (
                      <ListRowButton
                        key={limitId}
                        size="sm"
                        className="-mt-2 min-h-0 px-4 py-1.5 text-ui-14 text-ui-secondary"
                        end={<LimitAmount limit={limit} unit={program.unit} />}
                        onClick={() => editLimit(limitId)}
                      >
                        {[
                          t(limit.spending ? 'spendingLimit' : 'limit'),
                          getScope({
                            ...(limit.account && {
                              accounts: [limit.account],
                            }),
                            from: limit.from,
                            to: limit.to,
                          }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </ListRowButton>
                    ))}
                </div>
              )
            })}
            {exceptions.length > 0 && (
              <ListRowButton
                description={describe(mergeMatchers(exceptions))}
                onClick={editExceptions}
              >
                {t('exceptions')}
              </ListRowButton>
            )}
            {threshold.amount !== undefined && (
              <ListRowButton
                description={[
                  isException(threshold) && t('onlyThisMonth'),
                  t('thresholdHint'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                end={
                  <Amount
                    value={threshold.amount}
                    currency="RUB"
                    decimals="ifAny"
                    noShade
                    className="whitespace-nowrap text-ui-primary tabular-nums"
                  />
                }
                onClick={editThreshold}
              >
                {t('threshold')}
              </ListRowButton>
            )}
            {(otherLimits.length > 0 || overallLimit.amount !== undefined) && (
              <ListRowHeader>{t('limits')}</ListRowHeader>
            )}
            {overallLimit.amount !== undefined && (
              <ListRowButton
                description={
                  isException(overallLimit) ? t('onlyThisMonth') : undefined
                }
                end={
                  <BonusAmount
                    value={overallLimit.amount}
                    unit={program.unit}
                  />
                }
                onClick={editOverallLimit}
              >
                {t('wholeProgram')}
              </ListRowButton>
            )}
            {otherLimits.map(([limitId, limit]) => (
              <ListRowButton
                key={limitId}
                description={limit.spending ? t('spendingLimit') : undefined}
                end={<LimitAmount limit={limit} unit={program.unit} />}
                onClick={() => editLimit(limitId)}
              >
                {limitName(limit)}
              </ListRowButton>
            ))}
          </>
        )}
      </div>
    </Card>
  )
}

function LimitAmount(props: { limit: core.bonuses.TBonusLimit; unit: string }) {
  const { limit, unit } = props
  if (!limit.spending) return <BonusAmount value={limit.amount} unit={unit} />
  return (
    <Amount
      value={limit.amount}
      currency="RUB"
      decimals="ifAny"
      noShade
      className="whitespace-nowrap tabular-nums"
    />
  )
}

function RulesFileButtons({ canExport }: { canExport: boolean }) {
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const dispatch = useAppDispatch()
  const store = useStore<RootState>()
  const input = useRef<HTMLInputElement>(null)

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Reset first, so picking the same file again still fires a change.
    event.target.value = ''
    if (file) await load(await file.text())
  }

  const load = async (text: string) => {
    const preview = previewRules(store.getState(), text)
    if (!preview || preview.missing) {
      toast.add({
        type: 'error',
        title: t('importFailed'),
        description: preview
          ? t('missingAccounts', { number: preview.missing })
          : t('notRulesFile'),
      })
      return
    }
    const confirmed = await ask<boolean>(
      <Confirm
        title={t('importRules')}
        description={[
          preview.added.length > 0 &&
            t('importAdded', { names: preview.added.join(', ') }),
          preview.replaced.length > 0 &&
            t('importReplaced', { names: preview.replaced.join(', ') }),
          t('importOthers'),
          t('importPreview', {
            months: preview.months,
            merchants: preview.merchants,
          }),
        ]
          .filter(Boolean)
          .join(' ')}
        okText={t('import')}
      />
    )
    if (confirmed && dispatch(importRules(preview.bundle)))
      toast.add({ type: 'success', title: t('imported') })
  }

  const chooseFile = () => input.current?.click()
  const paste = async () => {
    const text = await ask<string>(<PasteRulesDialog />)
    if (text) await load(text)
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label={t('importRules')}
        onChange={readFile}
      />
      {canExport ? (
        <Menu
          label={t('rulesFile')}
          items={[
            { id: 'import', label: t('importRules'), onSelect: chooseFile },
            {
              id: 'paste',
              label: t('pasteRules'),
              onSelect: () => void paste(),
            },
            {
              id: 'export',
              label: t('exportRules'),
              onSelect: () => void dispatch(downloadRules),
            },
          ]}
          trigger={
            <IconButton
              label={t('rulesFile')}
              variant="ghost"
              muted
              size="sm"
              className="ml-auto"
            >
              <MoreHorizIcon />
            </IconButton>
          }
        />
      ) : (
        <>
          <Button size="sm" variant="secondary" onClick={chooseFile}>
            {t('importRules')}
          </Button>
          <Button size="sm" variant="secondary" onClick={paste}>
            {t('pasteRules')}
          </Button>
        </>
      )}
    </>
  )
}
