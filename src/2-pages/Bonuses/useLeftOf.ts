import { useTranslation } from 'react-i18next'

const format = (value: number) =>
  value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })

/** Wordings of what is left of an amount, from the longest to the shortest.
 * Without the word "left" the first number is what has been collected, like in
 * the bar below it. The sign follows the whole amount. */
export function useLeftOf() {
  const { t } = useTranslation('bonuses')
  return (rest: number, total: number, sign?: string) => {
    const left = format(rest)
    const amount = [format(total), sign].filter(Boolean).join('\u00a0')
    const spent = format(total - rest)
    return [
      t('limitLeft', { left, amount }),
      t('limitLeftShort', { left, amount }),
      t('thresholdProgress', { spent, amount }),
      `${spent}/${amount}`,
    ]
  }
}
