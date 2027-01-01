import { describe, expect, it } from 'vitest'
import { AccountType } from '@/6-shared/types'
import { accountChoices, groupByBank, sortByBank } from './model'
const accounts = [
  { id: 'cash', title: 'Cash', archive: false, fxCode: 'EUR' },
  { id: 'old', title: 'Old bank', archive: true, fxCode: 'USD' },
  { id: 'card', title: 'Card', archive: false, fxCode: 'USD' },
]
describe('account choices', () => {
  it('hides service accounts in browse, expansion and search unless selected', () => {
    const service = {
      id: 'service',
      title: 'Zerro Data',
      archive: true,
      fxCode: 'EUR',
      isService: true,
    }
    for (const options of [{}, { expanded: true }, { query: 'Zerro' }]) {
      expect(accountChoices([service], options)).toEqual({
        items: [],
        hasMore: false,
      })
      expect(
        accountChoices([service], { ...options, selectedIds: ['service'] })
      ).toEqual({ items: [service], hasMore: false })
    }
    expect(
      accountChoices([service], {
        selectedIds: ['service'],
        excludeIds: ['service'],
      }).items
    ).toEqual([])
  })
  it('keeps source order and exposes archive expansion only when needed', () => {
    expect(accountChoices(accounts)).toEqual({
      items: [accounts[0], accounts[2]],
      hasMore: true,
    })
    expect(accountChoices(accounts, { expanded: true })).toEqual({
      items: accounts,
      hasMore: false,
    })
  })
  it('keeps selected archived accounts visible in single and multiple selection', () => {
    expect(accountChoices(accounts, { selectedIds: ['old'] })).toEqual({
      items: accounts,
      hasMore: false,
    })
    expect(
      accountChoices(accounts, { selectedIds: ['old', 'cash'] }).items
    ).toEqual(accounts)
  })
  it('offers one currency but keeps a chosen account of another one', () => {
    const only = (options: object) =>
      accountChoices(accounts, { fxCode: 'EUR', ...options })
    expect(only({ expanded: true }).items).toEqual([accounts[0]])
    expect(only({ query: 'card' }).items).toEqual([])
    // An archived account of another currency is not worth expanding for.
    expect(only({}).hasMore).toBe(false)
    expect(only({ selectedIds: ['card'] }).items).toEqual([
      accounts[0],
      accounts[2],
    ])
  })
  it('searches names and currencies including archived accounts', () => {
    expect(accountChoices(accounts, { query: ' OLD ' })).toEqual({
      items: [accounts[1]],
      hasMore: false,
    })
    expect(accountChoices(accounts, { query: 'usd' }).items).toEqual(
      accounts.slice(1)
    )
  })
  it.each([{}, { expanded: true }, { query: 'old' }, { selectedIds: ['old'] }])(
    'keeps exclusions absolute with %j',
    options => {
      const result = accountChoices(accounts, {
        ...options,
        excludeIds: ['old'],
      })
      expect(result.items.map(item => item.id)).not.toContain('old')
      expect(result.hasMore).toBe(false)
    }
  )
})

describe('sortByBank', () => {
  it('orders by bank, then title, with cash and bankless accounts last', () => {
    const account = (
      title: string,
      company: number | null,
      type = AccountType.Ccard
    ) => ({ title, company, type })
    const sorted = sortByBank(
      [
        account('Wallet', 1, AccountType.Cash),
        account('Black', 2),
        account('Savings', 1),
        account('Broker', null),
        account('Card', 1),
        account('# Vault', 1),
        account('Unknown', 9),
      ],
      { 1: { title: 'Alfa' }, 2: { title: 'T-Bank' } }
    )
    expect(sorted.map(({ title }) => title)).toEqual([
      '# Vault',
      'Card',
      'Savings',
      'Black',
      'Broker',
      'Unknown',
      'Wallet',
    ])
  })
})

describe('groupByBank', () => {
  it('orders banks by name, keeps account order and puts bankless last', () => {
    const account = (
      id: string,
      company: number | null,
      type = AccountType.Ccard
    ) => ({ id, company, type })
    const groups = groupByBank(
      [
        account('wallet', 1, AccountType.Cash),
        account('t-rich', 2),
        account('a-rich', 1),
        account('broker', null),
        account('t-poor', 2),
        account('unknown', 9),
        account('a-poor', 1),
      ],
      { 1: { title: 'Alfa' }, 2: { title: 'T-Bank' } }
    )
    expect(
      groups.map(({ bank, accounts }) => [bank, accounts.map(a => a.id)])
    ).toEqual([
      ['Alfa', ['a-rich', 'a-poor']],
      ['T-Bank', ['t-rich', 't-poor']],
      [undefined, ['wallet', 'broker', 'unknown']],
    ])
  })
})
