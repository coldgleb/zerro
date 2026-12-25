import type { TMccRange } from './types'

const commentPatterns = [/\[\s*MCC\s+(\d{4})\s*\]/i, /\bMCC\s+(\d{4})(?!\d)/i]
const bareCode = /^\d{4}$/

/** An MCC a person wrote in the comment, such as `[MCC 5411]`. */
export function getCommentMcc(comment: string | null | undefined) {
  const text = (comment ?? '').trim()
  for (const pattern of commentPatterns) {
    const match = text.match(pattern)
    if (match) return Number(match[1])
  }
  return undefined
}

/** Four digits as the whole comment. The spreadsheet read them as an MCC, but
 * they can be a year or a sum too, so a person confirms them first. */
export function getBareMcc(comment: string | null | undefined) {
  const text = (comment ?? '').trim()
  return bareCode.test(text) && isMcc(Number(text)) ? Number(text) : undefined
}

/** Replaces the code of the comment, or adds one at the end. */
export function setCommentMcc(comment: string | null | undefined, mcc: number) {
  const text = (comment ?? '').trim()
  const tag = `[MCC ${formatMcc(mcc)}]`
  const pattern = [...commentPatterns, bareCode].find(p => p.test(text))
  return pattern ? text.replace(pattern, tag) : [text, tag].join(' ').trim()
}

/** Zenmoney can send a placeholder such as -1 instead of a code. */
export const isMcc = (mcc: number | null | undefined): mcc is number =>
  typeof mcc === 'number' && Number.isInteger(mcc) && mcc > 0 && mcc <= 9999

export function hasMcc(ranges: readonly TMccRange[], mcc: number | undefined) {
  return mcc !== undefined && ranges.some(([a, b]) => a <= mcc && mcc <= b)
}

/** Banks list 3990-3992 for purchases inside partner apps. They say nothing
 * about the goods, so no rule may rely on them. */
const isPartnerMcc = (mcc: number) => mcc >= 3990 && mcc <= 3992

/** Sorted, merged and without partner codes. */
export function cleanMccRanges(ranges: readonly TMccRange[]): TMccRange[] {
  const codes = new Set<number>()
  for (const [from, to] of ranges)
    for (let code = from; code <= to; code++) codes.add(code)
  return toMccRanges(codes)
}

export function toMccRanges(codes: Iterable<number>): TMccRange[] {
  const result: TMccRange[] = []
  for (const code of [...new Set(codes)]
    .filter(code => !isPartnerMcc(code))
    .sort((a, b) => a - b)) {
    const last = result.at(-1)
    if (last && code === last[1] + 1) last[1] = code
    else result.push([code, code])
  }
  return result
}

/** Reads `5411, 5812-5814`. Returns null when any part is not a code. */
export function parseMccRanges(text: string): TMccRange[] | null {
  const codes = new Set<number>()
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    const match = part.match(/^(\d{1,4})(?:[-–—](\d{1,4}))?$/)
    if (!match) return null
    const from = Number(match[1])
    const to = Number(match[2] ?? match[1])
    if (from > to) return null
    for (let code = from; code <= to; code++) codes.add(code)
  }
  return toMccRanges(codes)
}

export const formatMcc = (mcc: number) => String(mcc).padStart(4, '0')

export function formatMccRanges(ranges: readonly TMccRange[]) {
  return ranges
    .map(([a, b]) =>
      a === b ? formatMcc(a) : `${formatMcc(a)}-${formatMcc(b)}`
    )
    .join(', ')
}
