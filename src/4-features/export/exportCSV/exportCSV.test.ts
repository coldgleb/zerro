import { configureStore } from '@reduxjs/toolkit'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rootReducer } from '@/store/rootReducer'
import { makeTestRootState } from '@/store/testing'
import {
  makeAccount,
  makeInstrument,
  makeStore,
  makeTag,
  makeTransaction,
} from '@/zerro-core/support/testing/zenmoneyTestData'

import { exportCSV } from './exportCSV'

afterEach(() => {
  vi.restoreAllMocks()
})

type RowText = {
  category?: string
  account?: string
  payee?: string
  comment?: string
}

/** Runs the export for one outcome and returns the file without its header. */
async function exportRow({
  category = 'Food',
  account = 'Card',
  payee = 'Shop',
  comment = 'Plain',
}: RowText) {
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: makeTestRootState(
      makeStore({
        instrument: { 1: makeInstrument({ id: 1, shortTitle: 'USD' }) },
        account: { card: makeAccount({ id: 'card', title: account }) },
        tag: { food: makeTag({ id: 'food', title: category }) },
        transaction: {
          tr: makeTransaction({
            id: 'tr',
            date: '2026-07-11',
            created: new Date(2026, 6, 11, 12, 30).getTime(),
            tag: ['food'],
            income: 0,
            incomeAccount: 'card',
            incomeInstrument: 1,
            outcome: 10.5,
            outcomeAccount: 'card',
            outcomeInstrument: 1,
            payee,
            comment,
          }),
        },
      })
    ),
  })
  const createObjectURL = vi
    .spyOn(window.URL, 'createObjectURL')
    .mockReturnValue('blob:csv')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

  store.dispatch(exportCSV)

  const content = await (createObjectURL.mock.calls[0][0] as Blob).text()
  return content.slice(content.indexOf('\r\n') + 2)
}

const row = (
  category: string,
  account: string,
  payee: string,
  comment: string
) =>
  `2026-07-11,2026-07-11 12:30,Расход,${category},,${account},10.5,USD,${account},,USD,${payee},${comment}\r\n`

describe('exportCSV', () => {
  it('leaves plain text unquoted', async () => {
    expect(await exportRow({})).toBe(row('Food', 'Card', 'Shop', 'Plain'))
  })

  it.each([
    ['LF', 'one\ntwo', '"one\ntwo"'],
    ['CRLF', 'one\r\ntwo', '"one\r\ntwo"'],
    ['CR', 'one\rtwo', '"one\rtwo"'],
    ['comma', 'one,two', '"one,two"'],
    ['double quote', 'one "two"', '"one ""two"""'],
    ['all combined', 'a, "b"\nc', '"a, ""b""\nc"'],
  ])('quotes a comment with %s', async (_, comment, expected) => {
    expect(await exportRow({ comment })).toBe(
      row('Food', 'Card', 'Shop', expected)
    )
  })

  it('quotes line breaks in every text column', async () => {
    expect(
      await exportRow({
        category: 'Fo\nod',
        account: 'Ca\nrd',
        payee: 'Sh\nop',
      })
    ).toBe(row('"Fo\nod"', '"Ca\nrd"', '"Sh\nop"', 'Plain'))
  })
})
