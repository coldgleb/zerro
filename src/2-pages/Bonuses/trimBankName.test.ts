import { describe, expect, it } from 'vitest'
import { trimBankName } from './trimBankName'

describe('trimBankName', () => {
  it.each([
    ['(!!!) ОТП - Карта с лимитом', 'ОТП Банк', 'Карта с лимитом'],
    ['ОТП Банк. Дебетовая', 'ОТП Банк', 'Дебетовая'],
    ['Кредитка Альфа-Банк', 'Альфа-Банк', 'Кредитка'],
    ['Альфа Банк Кредитка', 'Альфа-Банк', 'Кредитка'],
    ['сбер прайм', 'Сбербанк', 'прайм'],
    ['Сбербанк *1234', 'Сбербанк', '*1234'],
    ['Т-Банк Black', 'Т-Банк', 'Black'],
  ])('shortens %s', (title, bank, expected) => {
    expect(trimBankName(title, bank)).toBe(expected)
  })

  it.each([
    ['Альфа-Банк', 'Альфа-Банк'],
    ['Сберкарта', 'Сбербанк'],
    ['Т карта', 'Т-Банк'],
    ['Общий ОТПуск', 'ОТП Банк'],
    ['Карта', undefined],
    ['Карта', 'Банк'],
    ['!!!', 'ОТП Банк'],
  ])('keeps %s', (title, bank) => {
    expect(trimBankName(title, bank)).toBe(title)
  })
})
