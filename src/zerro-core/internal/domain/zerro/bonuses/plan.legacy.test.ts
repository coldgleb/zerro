import { expect, it } from 'vitest'
import {
  makeMerchant,
  makeTransaction,
} from '../../../../support/testing/zenmoneyTestData'
import type { TISODate } from '../../zenmoney/primitives'
import { hasMcc, toMccRanges } from './mcc'
import { buildBonusPlan } from './plan'
import { bsPlanRows } from './testing/legacySheet'
import type { TBonusProgram, TBonusRounding, TBonusTerms } from './types'

function randomizer(seed: number) {
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const int = (max: number) => Math.floor(next() * max)
  return {
    int,
    chance: (p: number) => next() < p,
    pick: <T>(list: readonly T[]) => list[int(list.length)],
  }
}

const legacyBase = { purchase: 'Сумма', bonus: 'Кешбэк' }
const legacyMode = { down: 'Вниз', up: 'Вверх', nearest: 'Математика' }
const codes = [5411, 5412, 5812, 5912, 6011]
const places = ['Ёлка', 'Аптека  Ромашка', 'Такси', 'Рынок']
const cards = ['card-a', 'card-b', 'card-c']
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}` as TISODate

/** One random ledger expressed in both the sheet's rows and our documents. */
function makeCase(seed: number) {
  const { int, chance, pick } = randomizer(seed)
  const programs: Record<string, TBonusProgram> = {}
  const terms: TBonusTerms = { rates: {}, limits: {} }
  const sheet = {
    programs: [] as unknown[][],
    cats: [] as unknown[][],
    rates: [] as unknown[][],
    exceptions: [] as unknown[][],
    limits: [] as unknown[][],
    rows: [] as unknown[][],
  }
  for (const programId of ['P1', 'P2']) {
    const accounts = programId === 'P1' ? cards.slice(0, 2) : cards.slice(1)
    const payout = `bonus-${programId}`
    const start = day(1 + int(4))
    const program: TBonusProgram = {
      name: programId,
      payout,
      accounts,
      unitRate: 1,
      unit: '',
      rounding: { base: 'bonus', mode: 'nearest', step: 1 },
      start,
      categories: {},
      exceptions: {},
    }
    programs[programId] = program
    sheet.programs.push([
      programId,
      programId,
      '',
      '',
      'Комбинированное',
      '',
      1,
      start,
      payout,
      payout,
      true,
    ])
    ;['На всё', 'Еда', 'Здоровье', 'Дорога'].forEach((name, index) => {
      if (index && chance(0.15)) return
      const rounding: TBonusRounding = {
        base: pick(['purchase', 'bonus']),
        mode: pick(['down', 'up', 'nearest']),
        step: pick([0.01, 1, 100]),
      }
      const mcc = index ? codes.filter(() => chance(0.4)) : []
      const merchants = index ? places.filter(() => chance(0.2)) : []
      const served = accounts.filter(() => chance(0.85))
      const id = `${programId}-${index}`
      program.categories[id] = {
        name,
        mcc: toMccRanges(mcc),
        merchants,
        accounts: served,
        base: !index,
        rounding,
      }
      for (const account of served) {
        const rows: [unknown, unknown][] = [
          ...mcc.map((m): [unknown, unknown] => [m, '']),
          ...merchants.map((m): [unknown, unknown] => ['', m.toUpperCase()]),
        ]
        if (!rows.length) rows.push(['', ''])
        rows.forEach(([m, place]) =>
          sheet.cats.push([
            'Карта',
            name,
            m,
            place,
            '',
            '',
            legacyBase[rounding.base],
            rounding.step,
            legacyMode[rounding.mode],
            programId,
            account,
          ])
        )
      }
      for (const account of accounts) {
        if (chance(0.2)) continue
        // Distinct rates keep the choice between equal categories defined.
        const rate = (index + 1 + int(3) * 4) / 100
        const from = day(1 + int(8))
        const to = day(20 + int(11))
        terms.rates[`${id}-${account}`] = {
          program: programId,
          category: id,
          account,
          rate,
          from,
          to,
        }
        sheet.rates.push(['', name, from, to, rate, programId, account])
      }
      if (chance(0.4)) {
        const amount = int(60)
        const account = chance(0.5) ? pick(accounts) : undefined
        const category = chance(0.5) ? id : undefined
        terms.limits[id] = {
          program: programId,
          amount,
          account,
          category,
          from: day(1),
          to: day(15 + int(16)),
        }
        sheet.limits.push([
          programId,
          '',
          account ?? '',
          category ? name : '',
          day(1),
          terms.limits[id].to,
          'Период',
          amount,
        ])
      }
    })
    if (chance(0.7)) {
      // Unlike the sheet, a category with a rate beats an excluded MCC, so the
      // comparison covers only codes that no category lists.
      const free = codes.filter(
        code =>
          !Object.values(program.categories).some(({ mcc }) =>
            hasMcc(mcc, code)
          )
      )
      const code = free.length ? pick(free) : undefined
      const place = chance(0.5) ? pick(places) : undefined
      program.exceptions.x = {
        name: '',
        mcc: code === undefined ? [] : [[code, code]],
        merchants: place ? [place] : [],
      }
      if (code !== undefined)
        sheet.exceptions.push(['', '', '', '', code, '', programId, ''])
      if (place)
        sheet.exceptions.push(['', '', '', '', '', place, programId, ''])
    }
  }

  const merchants = Object.fromEntries(
    places.map((title, i) => [
      `m${i}`,
      makeMerchant({
        id: `m${i}`,
        title,
        mcc: chance(0.7) ? pick(codes) : null,
      }),
    ])
  )
  const transactions = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => {
      const account = pick([...cards, 'cash', 'bonus-P1'])
      const transfer = chance(0.1)
      const merchant = chance(0.8) ? pick(Object.keys(merchants)) : null
      // Repeated minutes produce split purchases.
      const created = 1_000_000 + int(25) * 60_000
      const tr = makeTransaction({
        id: `t${String(i).padStart(2, '0')}`,
        date: day(1 + int(28)),
        created,
        outcome: (1 + int(300_000)) / 100,
        outcomeAccount: account,
        income: transfer ? 5 : 0,
        incomeAccount: transfer ? 'cash-2' : account,
        merchant,
        payee: merchant ? merchants[merchant].title : pick([null, 'Такси']),
        comment: chance(0.2) ? `[MCC ${pick(codes)}]` : null,
        deleted: chance(0.05),
        mcc: null,
      })
      return [tr.id, tr]
    })
  )
  const txs = Object.values(transactions).map(tr => {
    const merchant = tr.merchant ? merchants[tr.merchant] : undefined
    // The sheet read codes of linked places only. Ours also serve plain names.
    const place =
      merchant ?? Object.values(merchants).find(m => m.title === tr.payee)
    const comment = tr.comment?.match(/\d{4}/)
    return {
      ...tr,
      merchantName: merchant?.title ?? tr.payee ?? '',
      mccResolved: comment ? Number(comment[0]) : (place?.mcc ?? ''),
    }
  })
  return { programs, terms, merchants, transactions, sheet: { ...sheet, txs } }
}

it('matches the spreadsheet calculation on random ledgers', () => {
  let compared = 0
  let capped = 0
  for (let seed = 1; seed <= 400; seed++) {
    const { programs, terms, merchants, transactions, sheet } = makeCase(seed)
    const plan = buildBonusPlan({
      accounts: {},
      programs,
      merchants,
      transactions,
      entries: [],
      tags: {},
      currentMonth: '2026-12',
      terms: { '2026-12': terms },
    })
    const actual = Object.fromEntries(
      plan.items
        // The sheet skips purchases without rates. We report them instead.
        .filter(item => item.reason !== 'noRates')
        .map(item => [
          `${item.programId}:${item.transactionIds.join()}`,
          item.amount ?? '',
        ])
    )
    const expected = Object.fromEntries(
      bsPlanRows(sheet).rows.map((row: unknown[]) => [
        `${row[1]}:${row[15]}`,
        row[8],
      ])
    )
    // Rates may exist only for categories the card does not serve.
    const extra = Object.keys(expected).filter(key => !(key in actual))
    extra.forEach(key => {
      expect([0, '']).toContain(expected[key])
      delete expected[key]
    })
    expect(actual, `seed ${seed}`).toEqual(expected)
    compared += Object.keys(expected).length
    capped += plan.items.filter(item => item.cut > 0).length
  }
  expect(compared).toBeGreaterThan(5000)
  expect(capped).toBeGreaterThan(200)
})
