import type { core } from '@/zerro-core/redux'

/** Bank programs stand above programs whose bonuses a person enters. */
export const compareProgramKinds = (
  a?: Pick<core.bonuses.TBonusProgram, 'manual'>,
  b?: Pick<core.bonuses.TBonusProgram, 'manual'>
) => Number(!!a?.manual) - Number(!!b?.manual)
