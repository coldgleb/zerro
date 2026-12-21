import { useId, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'react-redux'
import { v1 as uuid } from 'uuid'
import { formatDate, nextMonth, toISOMonth } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import { useAsk } from '@/6-shared/overlays'
import { AddIcon, ChevronRightIcon, EditIcon } from '@/6-shared/ui/Icons'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { ListRowButton, ListRowHeader } from '@/6-shared/ui/kit/ListRow'
import { toast } from '@/6-shared/ui/kit/Toast'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { BonusAmount } from '@/3-widgets/bonus/BonusAmount'
import { formatRate } from '@/3-widgets/bonus/useBonusText'
import {
  downloadRules,
  importRules,
  previewRules,
} from '@/4-features/bonuses/rulesFile'
import { useAppCommand, useAppDispatch, type RootState } from '@/store'
import { core } from '@/zerro-core/redux'
import { Card, EmptyText } from './Card'
import { ExceptionsDialog, mergeMatchers } from './ExceptionsDialog'
import { LimitDialog } from './LimitDialog'
import { PasteRulesDialog } from './PasteRulesDialog'
import { ProgramDialog } from './ProgramDialog'
import { RuleDialog } from './RuleDialog'
import { useLimitName } from './useLimitName'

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
          <Button size="sm" onClick={() => void ask(<ProgramDialog />)}>
            <AddIcon data-icon="inline-start" />
            {t('addProgram')}
          </Button>
          {withTerms.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                if (await copyTerms(withTerms)) onMonth(next)
              }}
            >
              {t('copyAllTerms', { month: formatDate(next, 'LLLL') })}
            </Button>
          )}
          <RulesFileButtons canExport={sorted.length > 0} />
        </div>
      </Card>
      {sorted.map(([id, program]) => (
        <ProgramCard
          key={id}
          id={id}
          program={program}
          month={month}
          startOpen={sorted.length === 1}
        />
      ))}
    </>
  )
}

/** Copies the terms of the given programs to the next month. */
function useCopyTerms(month: TISOMonth) {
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

function ProgramCard(props: {
  id: string
  program: core.bonuses.TBonusProgram
  month: TISOMonth
  startOpen: boolean
}) {
  const { id, program, month, startOpen } = props
  const [open, setOpen] = useState(startOpen)
  const contentId = useId()
  const { t } = useTranslation('bonuses')
  const ask = useAsk()
  const terms = core.bonuses.useTerms()[month]
  const limitName = useLimitName()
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
  const exceptions = Object.values(program.exceptions).filter(rule =>
    core.bonuses.isInMonth(rule, month)
  )
  const editExceptions = () =>
    void ask(<ExceptionsDialog programId={id} month={month} />)

  return (
    <Card
      title={
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          className="flex w-full cursor-pointer items-center gap-2 rounded-ui-control-inner border-0 bg-transparent p-0 py-2 text-left text-inherit [font:inherit] focusable"
          onClick={() => setOpen(!open)}
        >
          <ChevronRightIcon
            className={cn(
              'shrink-0 text-ui-secondary transition-transform motion-reduce:transition-none',
              open && 'rotate-90'
            )}
          />
          <span>
            {program.name}
            {program.archived && (
              <span className="font-normal text-ui-secondary">
                {' · '}
                {t('archived')}
              </span>
            )}
          </span>
        </button>
      }
      actions={
        <>
          {open && (
            <div className="flex flex-wrap gap-1 max-md:order-last max-md:-ml-2 max-md:w-full">
              <Button
                size="sm"
                variant="ghost"
                muted
                onClick={() =>
                  void ask(<RuleDialog programId={id} month={month} />)
                }
              >
                {t('addCategory')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                muted
                onClick={() =>
                  void ask(<LimitDialog programId={id} month={month} />)
                }
              >
                {t('addLimit')}
              </Button>
              {!exceptions.length && (
                <Button
                  size="sm"
                  variant="ghost"
                  muted
                  onClick={editExceptions}
                >
                  {t('addExceptions')}
                </Button>
              )}
              {rates.length + limits.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  muted
                  onClick={async () => {
                    if (await copyTerms([id]))
                      toast.add({
                        type: 'success',
                        title: t('termsCopied', {
                          name: program.name,
                          month: nextName,
                        }),
                      })
                  }}
                >
                  {t('copyTerms', { month: nextName })}
                </Button>
              )}
            </div>
          )}
          <IconButton
            label={t('editProgram', { name: program.name })}
            variant="ghost"
            muted
            size="sm"
            onClick={() => void ask(<ProgramDialog id={id} />)}
          >
            <EditIcon />
          </IconButton>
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
            <ListRowHeader>
              {t('categoriesAndRates', { month: formatDate(month, 'LLLL') })}
            </ListRowHeader>
            {categories.map(([categoryId, category]) => {
              const rate = topRate(categoryId)
              return (
                <ListRowButton
                  key={categoryId}
                  description={
                    <span className="line-clamp-2">
                      {category.base ? t('baseCategory') : describe(category)}
                    </span>
                  }
                  end={rate < 0 ? t('noRate') : formatRate(rate)}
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
              )
            })}
            {exceptions.length > 0 && (
              <ListRowButton
                description={
                  <span className="line-clamp-2">
                    {describe(mergeMatchers(exceptions))}
                  </span>
                }
                onClick={editExceptions}
              >
                {t('exceptions')}
              </ListRowButton>
            )}
            {limits.length > 0 && <ListRowHeader>{t('limits')}</ListRowHeader>}
            {limits.map(([limitId, limit]) => (
              <ListRowButton
                key={limitId}
                end={<BonusAmount value={limit.amount} unit={program.unit} />}
                onClick={() =>
                  void ask(
                    <LimitDialog
                      programId={id}
                      limitId={limitId}
                      month={month}
                    />
                  )
                }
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
      <Button
        size="sm"
        variant="secondary"
        onClick={() => input.current?.click()}
      >
        {t('importRules')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={async () => {
          const text = await ask<string>(<PasteRulesDialog />)
          if (text) await load(text)
        }}
      >
        {t('pasteRules')}
      </Button>
      {canExport && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => dispatch(downloadRules)}
        >
          {t('exportRules')}
        </Button>
      )}
    </>
  )
}
