const separators = '[\\s\\-–—:|·,./]'
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** An account title without the marks in front of it and without its bank. The
 * bank may be written with or without the word "bank" at either end. */
export function trimBankName(title: string, bank = ''): string {
  // An asterisk usually starts the last digits of a card.
  const marked = title.replace(/^[^\p{L}\p{N}*]+/u, '').trim() || title
  const words = bank
    .replace(/["«»“”]/g, ' ')
    .replace(/(банк|bank)(?![\p{L}\p{N}])/giu, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  if (!words.length) return marked

  const core = words.map(escape).join(`${separators}*`)
  const word = `(?:банк|bank)`
  // One letter is a bank only together with the word: "T-Bank".
  const suffix = `(?:${separators}*${word})${words.join('').length > 1 ? '?' : ''}`
  const name = `(?:${word}${separators}+)?${core}${suffix}`
  const rest = marked
    .replace(new RegExp(`^${name}(?![\\p{L}\\p{N}])${separators}*`, 'iu'), '')
    .replace(new RegExp(`${separators}+${name}$`, 'iu'), '')
    .trim()
  return rest || marked
}
