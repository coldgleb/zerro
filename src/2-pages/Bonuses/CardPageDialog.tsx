import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import { formatDate, parseDate } from '@/6-shared/helpers/date'
import type { TISOMonth } from '@/6-shared/types'
import {
  CardPageError,
  fetchCardPage,
  type TCardPageFailure,
} from '@/6-shared/api/cardPage'
import { useAsked } from '@/6-shared/overlays'
import { Button } from '@/6-shared/ui/kit/Button'
import { CheckboxField } from '@/6-shared/ui/kit/Checkbox'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { Input } from '@/6-shared/ui/kit/Input'
import { Link } from '@/6-shared/ui/kit/Link'
import {
  CARD_SITE,
  getCardLink,
  parseCardPage,
  readCardPath,
  saveCardPath,
  type TCardPage,
} from '@/4-features/bonuses/cardPage'
import {
  compareWithCard,
  getCardIntents,
  type TCardChange,
} from '@/4-features/bonuses/cardRules'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'

const kinds = ['changed', 'exceptions', 'new'] as const

/** Compares a program with a card page of procash.app. Nothing is selected at
 * first: the bank's own document decides, and the page can be wrong. */
export function CardPageDialog(props: { programId: string; month: TISOMonth }) {
  const { programId, month } = props
  const { controller, answer } = useAsked<number>()
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[programId]
  const terms = core.bonuses.useTerms()
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const [link, setLink] = useState(() =>
    getCardLink(programId, program?.name ?? '')
  )
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<TCardPageFailure | 'unreadable'>()
  const [loaded, setLoaded] = useState<{ path: string; page: TCardPage }>()
  const [selected, setSelected] = useState<string[]>([])
  if (!program) return null

  const path = readCardPath(link)

  const load = async () => {
    if (!path || loading) return
    setLoading(true)
    setFailure(undefined)
    setLoaded(undefined)
    setSelected([])
    try {
      const page = parseCardPage(await fetchCardPage(path))
      if (page) {
        setLoaded({ path, page })
        saveCardPath(programId, path)
      } else setFailure('unreadable')
    } catch (error) {
      setFailure(error instanceof CardPageError ? error.reason : 'unreadable')
    }
    setLoading(false)
  }

  const comparison = loaded && compareWithCard(program, loaded.page, month)
  const changes = comparison?.changes ?? []
  const chosen = changes.filter(({ key }) => selected.includes(key))

  const apply = () => {
    const intents = getCardIntents(
      programId,
      program,
      terms,
      month,
      chosen,
      uuid
    )
    if (patchRules(intents).status !== 'blocked') answer(chosen.length)
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      disablePointerDismissal
      title={`${t('cardPage')} · ${program.name}`}
      className="max-w-140"
    >
      <div className="grid gap-4">
        <form
          className="grid gap-2"
          onSubmit={event => {
            event.preventDefault()
            void load()
          }}
        >
          <Input
            label={t('cardPageLink')}
            labelMode="floating"
            inputMode="url"
            value={link}
            onValueChange={setLink}
            error={link.trim() && !path ? t('cardPageBadLink') : undefined}
            description={t('cardPageHint')}
          />
          <Button
            type="submit"
            variant={loaded ? 'secondary' : 'primary'}
            className="justify-self-end"
            disabled={!path || loading}
          >
            {t(loading ? 'cardPageLoading' : 'cardPageCompare')}
          </Button>
        </form>

        {failure && (
          <p role="alert" className="m-0 text-ui-14 text-ui-error">
            {t(`cardPageFailure_${failure}`)}
          </p>
        )}

        {loaded && comparison && (
          <>
            <div className="grid gap-1 text-ui-14 text-ui-secondary">
              <span>
                <Link
                  href={CARD_SITE + loaded.path}
                  target="_blank"
                  rel="noreferrer"
                >
                  {loaded.page.title || loaded.path}
                </Link>
                {loaded.page.updated &&
                  ` · ${t('cardPageUpdated', {
                    date: formatDate(
                      parseDate(loaded.page.updated),
                      'd MMMM yyyy'
                    ),
                  })}`}
              </span>
              {loaded.page.notes.map(({ name, text }) => (
                <span key={name}>
                  {name}: {text}
                </span>
              ))}
              <span>{t('cardPageNotes')}</span>
            </div>

            {!changes.length && (
              <p className="m-0 text-ui-16">{t('cardPageNoChanges')}</p>
            )}
            {kinds.map(kind => (
              <ChangeList
                key={kind}
                kind={kind}
                changes={changes.filter(change => change.kind === kind)}
                selected={selected}
                onSelect={setSelected}
              />
            ))}

            <div className="grid gap-1 text-ui-14 text-ui-secondary">
              <span>{t('cardPageSame', { number: comparison.same })}</span>
              {comparison.renamed.length > 0 && (
                <span>
                  {t('cardPageRenamed', {
                    names: comparison.renamed
                      .map(({ name, own }) => `${name} = ${own}`)
                      .join(', '),
                  })}
                </span>
              )}
              {comparison.planned.length > 0 && (
                <span>
                  {t('cardPagePlanned', {
                    names: comparison.planned
                      .map(name => name || t('exceptions'))
                      .join(', '),
                  })}
                </span>
              )}
              {comparison.onlyOwn.length > 0 && (
                <span>
                  {t('cardPageOnlyOwn', {
                    names: comparison.onlyOwn.join(', '),
                  })}
                </span>
              )}
            </div>

            {changes.length > 0 && (
              <div className="grid gap-2">
                <p className="m-0 text-ui-14 text-ui-secondary">
                  {t('cardPageStart', {
                    date: formatDate(`${month}-01`, 'd MMMM yyyy'),
                  })}
                </p>
                <Button
                  className="justify-self-end"
                  disabled={!chosen.length}
                  onClick={apply}
                >
                  {t('cardPageApply', { number: chosen.length })}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </DialogSurface>
  )
}

function ChangeList(props: {
  kind: TCardChange['kind']
  changes: TCardChange[]
  selected: string[]
  onSelect: (keys: string[]) => void
}) {
  const { kind, changes, selected, onSelect } = props
  const { t } = useTranslation('bonuses')
  if (!changes.length) return null
  const keys = changes.map(({ key }) => key)
  const others = selected.filter(key => !keys.includes(key))
  const all = keys.every(key => selected.includes(key))
  const title = t(`cardPage_${kind}`)
  return (
    <div role="group" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-ui-16 font-medium">{title}</h3>
        {keys.length > 1 && (
          <Button
            size="sm"
            variant="ghost"
            muted
            onClick={() => onSelect(all ? others : [...others, ...keys])}
          >
            {t(all ? 'clearSelection' : 'selectAll')}
          </Button>
        )}
      </div>
      {changes.map(({ key, name, added, removed }) => (
        <CheckboxField
          key={key}
          checked={selected.includes(key)}
          onCheckedChange={on =>
            onSelect(on ? [...selected, key] : selected.filter(k => k !== key))
          }
          label={
            <span className="grid">
              <span>{name || t('exceptions')}</span>
              <span className="text-ui-14 break-words text-ui-secondary">
                {kind === 'new' ? (
                  core.bonuses.formatMccRanges(added)
                ) : (
                  <>
                    {added.length > 0 && (
                      <span className="block">
                        {t('cardPageAdded', {
                          codes: core.bonuses.formatMccRanges(added),
                        })}
                      </span>
                    )}
                    {removed.length > 0 && (
                      <span className="block">
                        {t('cardPageRemoved', {
                          codes: core.bonuses.formatMccRanges(removed),
                        })}
                      </span>
                    )}
                  </>
                )}
              </span>
            </span>
          }
        />
      ))}
    </div>
  )
}
