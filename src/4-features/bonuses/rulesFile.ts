import type { AppThunk, RootState } from '@/store'
import { formatDate } from '@/6-shared/helpers/date'
import { core } from '@/zerro-core/redux'

export const downloadRules: AppThunk<void> = (_, getState) => {
  const bundle = core.bonuses.toBundle(core.bonuses.selectRules(getState()))
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json',
  })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = `zerro-bonuses-${formatDate(Date.now(), 'yyyy-MM-dd')}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(href)
}

export type TRulesPreview = {
  bundle: core.bonuses.TBonusBundle
  /** Names of the programs that the import touches. Others stay as they are. */
  added: string[]
  replaced: string[]
  months: number
  merchants: number
  /** Accounts of the file that this user does not have. */
  missing: number
}

/** A chat may wrap copied JSON into a code block. */
const unwrap = (text: string) => text.trim().replace(/^```\w*\s*|\s*```$/g, '')

/** Null means that the text does not hold bonus rules. */
export function previewRules(
  state: RootState,
  text: string
): TRulesPreview | null {
  let json: unknown
  try {
    json = JSON.parse(unwrap(text))
  } catch {
    return null
  }
  const parsed = core.bonuses.bundleSchema.safeParse(json)
  if (!parsed.success) return null
  const bundle = parsed.data
  const accounts = core.accounts.selectAll(state)
  const programs = Object.entries(bundle.programs)
  const stored = core.bonuses.selectPrograms(state)
  const used = new Set(
    programs.flatMap(([, program]) => [program.payout, ...program.accounts])
  )
  return {
    bundle,
    added: programs.filter(([id]) => !stored[id]).map(([, p]) => p.name),
    replaced: programs.filter(([id]) => stored[id]).map(([, p]) => p.name),
    months: Object.keys(bundle.terms).length,
    merchants: Object.keys(bundle.merchants ?? {}).length,
    missing: [...used].filter(id => !accounts[id]).length,
  }
}

export const importRules =
  (bundle: core.bonuses.TBonusBundle): AppThunk<boolean> =>
  dispatch =>
    dispatch(core.bonuses.importBundle(bundle)).status !== 'blocked'
