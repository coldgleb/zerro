import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v1 as uuid } from 'uuid'
import type { TISOMonth } from '@/6-shared/types'
import { useAsked } from '@/6-shared/overlays'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { DialogActions, MatcherFields, splitPlaces } from './fields'
import { useRuleScope } from './useLimitName'

type TException = core.bonuses.TBonusException
type TSection = {
  ids: string[]
  rule: TException
  mcc: string
  places: string
}

/** All exceptions of a program in one place. Lists stay apart only when they
 * serve different cards or dates. */
export function ExceptionsDialog(props: {
  programId: string
  month: TISOMonth
}) {
  const { programId, month } = props
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[programId]
  const patchRules = useAppCommand(core.bonuses.patchRules)
  const getScope = useRuleScope()
  const [sections, setSections] = useState(() =>
    makeSections(program?.exceptions ?? {}, month)
  )
  if (!program) return null

  const valid = sections.every(
    section => core.bonuses.parseMccRanges(section.mcc) !== null
  )

  const save = () => {
    const exceptions: Record<string, TException | null> = {}
    for (const { ids, rule, ...text } of sections) {
      const mcc = core.bonuses.parseMccRanges(text.mcc) ?? []
      const merchants = splitPlaces(text.places)
      ids.forEach(id => (exceptions[id] = null))
      if (mcc.length || merchants.length)
        exceptions[ids[0] ?? uuid()] = { ...rule, mcc, merchants }
    }
    const { status } = patchRules([
      { type: 'bonuses.patchProgram', programId, exceptions },
    ])
    if (status !== 'blocked') answer()
  }

  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      disablePointerDismissal
      title={`${t('exceptions')} · ${program.name}`}
      className="max-w-120"
    >
      <div className="grid gap-4">
        {sections.map((section, index) => {
          const change = (patch: Partial<TSection>) =>
            setSections(
              sections.map((old, i) =>
                i === index ? { ...old, ...patch } : old
              )
            )
          const scope = getScope(section.rule)
          return (
            <div
              key={index}
              role="group"
              aria-label={scope || t('exceptions')}
              className="grid gap-4"
            >
              {scope && <h3 className="m-0 text-ui-16 font-medium">{scope}</h3>}
              <MatcherFields
                mcc={section.mcc}
                onMcc={mcc => change({ mcc })}
                places={section.places}
                onPlaces={places => change({ places })}
              />
            </div>
          )
        })}
        <DialogActions canSave={valid} onSave={save} />
      </div>
    </DialogSurface>
  )
}

function makeSections(
  exceptions: Record<string, TException>,
  month: TISOMonth
): TSection[] {
  const groups = new Map<string, { ids: string[]; rules: TException[] }>()
  for (const [id, rule] of Object.entries(exceptions)) {
    if (!core.bonuses.isInMonth(rule, month)) continue
    const key = JSON.stringify([
      rule.from,
      rule.to,
      rule.accounts && [...rule.accounts].sort(),
    ])
    const group = groups.get(key) ?? { ids: [], rules: [] }
    group.ids.push(id)
    group.rules.push(rule)
    groups.set(key, group)
  }
  if (!groups.size)
    groups.set('', { ids: [], rules: [{ name: '', mcc: [], merchants: [] }] })
  return [...groups.values()].map(({ ids, rules }) => {
    const { mcc, merchants } = mergeMatchers(rules)
    return {
      ids,
      rule: rules[0],
      mcc: core.bonuses.formatMccRanges(mcc),
      places: merchants.join('\n'),
    }
  })
}

export const mergeMatchers = (
  rules: Pick<TException, 'mcc' | 'merchants'>[]
) => ({
  mcc: core.bonuses.cleanMccRanges(rules.flatMap(rule => rule.mcc)),
  merchants: core.bonuses.uniqueNames(rules.flatMap(rule => rule.merchants)),
})
