import { expect, it } from 'vitest'
import { getUnitLabel } from './unitLabel'

it.each([
  [0, 'баллов'],
  [1, 'балл'],
  [2, 'балла'],
  [12, 'баллов'],
  [21, 'балл'],
  [200, 'баллов'],
  [2737, 'баллов'],
  [12.5, 'балла'],
  [undefined, 'баллы'],
])('declines points for %s', (value, expected) => {
  expect(getUnitLabel('Баллы', value)).toBe(expected)
})

it('keeps any other unit as it was entered', () => {
  expect(getUnitLabel('RUB', 5)).toBe('RUB')
  expect(getUnitLabel('points', 1)).toBe('points')
})
