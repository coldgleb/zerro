import '@testing-library/jest-dom/vitest'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { bankIconById } from '@/6-shared/zenmoney-assets/bankIcons'
import { core } from '@/zerro-core/redux'
import { ProgramIcon } from './ProgramIcon'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const useAccounts = (accounts: object) =>
  vi
    .spyOn(core.accounts, 'usePopulated')
    .mockReturnValue(accounts as ReturnType<typeof core.accounts.usePopulated>)

it('takes the logo from the first card whose bank is known', async () => {
  useAccounts({
    points: { company: null, type: 'checking' },
    plain: { company: null, type: 'ccard' },
    card: { company: 12574, type: 'ccard' },
  })
  const { findByAltText } = render(
    <ProgramIcon program={{ payout: 'points', accounts: ['plain', 'card'] }} />
  )
  expect(await findByAltText('')).toHaveAttribute('src', bankIconById[12574])
})

it('falls back to the bonus account', async () => {
  useAccounts({
    points: { company: 4417, type: 'checking' },
    card: { company: null, type: 'ccard' },
  })
  const { findByAltText } = render(
    <ProgramIcon program={{ payout: 'points', accounts: ['card'] }} />
  )
  expect(await findByAltText('')).toHaveAttribute('src', bankIconById[4417])
})

it('shows the own logo of the Apelsin program', () => {
  useAccounts({ points: { company: 4417, type: 'checking' } })
  const { container } = render(
    <ProgramIcon
      program={{
        payout: 'points',
        accounts: [],
        manual: { merchants: ['Пятерочка'] },
      }}
    />
  )
  expect(
    container.querySelector('[data-program-icon="apelsin"]')
  ).not.toBeNull()
})
