import { AccountType } from '@/6-shared/types'
import { AccountIcon } from '@/3-widgets/account/AccountIcon'
import { core } from '@/zerro-core/redux'

const apelsinPlaces = new Set(
  ['Пятёрочка', 'Перекрёсток'].map(core.bonuses.normalizeName)
)

/** Logo of the program: its own, or of the bank that issued its cards. Bonus
 * accounts often have no bank in Zenmoney, so they come last. */
export function ProgramIcon(props: {
  program?: Pick<core.bonuses.TBonusProgram, 'manual' | 'accounts' | 'payout'>
}) {
  const { program } = props
  const accounts = core.accounts.usePopulated()
  const isApelsin = program?.manual?.merchants.some(name =>
    apelsinPlaces.has(core.bonuses.normalizeName(name))
  )
  if (isApelsin) return <ApelsinIcon />
  const payout = accounts[program?.payout ?? '']
  const issued = [...(program?.accounts ?? []).map(id => accounts[id]), payout]
  const branded = issued.find(
    account => account?.company != null && account.type !== AccountType.Cash
  )
  return <AccountIcon account={branded ?? payout} />
}

function ApelsinIcon() {
  return (
    <svg
      viewBox="0 0 512 512"
      width={20}
      height={20}
      aria-hidden
      data-program-icon="apelsin"
    >
      <rect width="512" height="512" rx="112" fill="#fa6400" />
      <path
        d="M120 243h272q16 0 16 16c-6 84-70 149-152 149S110 343 104 259q0-16 16-16Z"
        fill="#fff"
      />
    </svg>
  )
}
