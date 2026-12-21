import { expect, it } from 'vitest'
import { formatMccRanges, getCommentMcc, parseMccRanges } from './mcc'

it('reads and prints compact MCC lists', () => {
  const ranges = parseMccRanges('5814, 5812-5813; 742')
  expect(ranges).toEqual([
    [742, 742],
    [5812, 5814],
  ])
  expect(formatMccRanges(ranges!)).toBe('0742, 5812-5814')
  expect(parseMccRanges('')).toEqual([])
})

it.each(['58125', '5814-5812', 'еда'])('rejects %s', text => {
  expect(parseMccRanges(text)).toBeNull()
})

it.each([
  ['обед [MCC 5812]', 5812],
  ['mcc 5411', 5411],
  ['0742', 742],
  ['заказ 5812', undefined],
  ['MCC 54111', undefined],
  [null, undefined],
])('finds the MCC in %s', (comment, mcc) => {
  expect(getCommentMcc(comment)).toBe(mcc)
})
