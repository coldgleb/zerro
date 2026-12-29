const pointsWord = /^балл(ы|а|ов)?$/i
const pluralRules = new Intl.PluralRules('ru')
const pointsForms: Record<string, string> = {
  one: 'балл',
  few: 'балла',
  many: 'баллов',
  other: 'балла',
}

/** Only bonuses counted in rubles can be transferred to rubles. The bonus
 * account is always kept in rubles, so its currency does not tell. */
export const isRubleUnit = (unit: string) => /^(rub|₽)$/i.test(unit.trim())

/** The unit is free text, but the usual Russian word agrees with its number. */
export function getUnitLabel(unit: string, value?: number): string {
  if (!pointsWord.test(unit.trim())) return unit
  if (value === undefined) return 'баллы'
  // Amounts are shown with two decimals at most.
  const shown = Math.round(Math.abs(value) * 100) / 100
  return pointsForms[pluralRules.select(shown)]
}
