import { safeLocalStorage } from '@/6-shared/api/browserStorage'
import type { TISODate } from '@/6-shared/types'
import { core } from '@/zerro-core/redux'

type TMccRange = core.bonuses.TMccRange

export const CARD_SITE = 'https://procash.app'

export type TCardPage = {
  title: string
  /** Day when the site last changed the categories. */
  updated?: TISODate
  categories: { name: string; mcc: TMccRange[] }[]
  /** Absent when the page has no list of exceptions. */
  exceptions?: TMccRange[]
  /** Rates and limits are prose there, so they are only shown. */
  notes: { name: string; text: string }[]
}

/** Null when the text is not a link to a card. */
export function readCardPath(link: string): string | null {
  const match = link
    .trim()
    .match(
      /^(?:(?:https?:\/\/)?(?:www\.)?procash\.app)?(\/bank\/[a-z0-9-]+\/[a-z0-9-]+)\/?(?:[?#].*)?$/i
    )
  return match ? match[1].toLowerCase() : null
}

/** The page is only data: a parsed document runs no scripts and loads nothing.
 * Null means that the page looks different from what is expected. */
export function parseCardPage(html: string): TCardPage | null {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const rows = readRows(page, 'cashback-category')
  const excluded = readRows(page, 'mcc-exceptions')
  if (!rows || !excluded) return null
  const categories = new Map<string, TCardPage['categories'][number]>()
  for (const { name, mcc } of rows) {
    if (!name) continue
    const key = core.bonuses.normalizeName(name)
    const known = categories.get(key)
    categories.set(key, {
      name: known?.name ?? name,
      mcc: core.bonuses.cleanMccRanges([...(known?.mcc ?? []), ...mcc]),
    })
  }
  const named = [...categories.values()].filter(({ mcc }) => mcc.length)
  if (!named.length) return null
  const exceptions = excluded.flatMap(row => row.mcc)
  return {
    title: textOf(page.querySelector('h1')),
    updated: page
      .querySelector('time[itemprop="dateModified"]')
      ?.getAttribute('datetime')
      ?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] as TISODate | undefined,
    categories: named,
    ...(exceptions.length && {
      exceptions: core.bonuses.cleanMccRanges(exceptions),
    }),
    notes: readNotes(page),
  }
}

const textOf = (node: Element | null | undefined) =>
  (node?.textContent ?? '').replace(/\s+/g, ' ').trim()

/** Rows of the table under a heading. Rows without codes are skipped. Null
 * means unreadable codes: a half-read page would offer to delete good ones. */
function readRows(page: Document, headingId: string) {
  const table = page
    .getElementById(headingId)
    ?.closest('.container')
    ?.querySelector('table')
  const result: { name: string; mcc: TMccRange[] }[] = []
  for (const row of table?.querySelectorAll('tbody tr') ?? []) {
    const codes =
      row.querySelector('.full-mcc') ?? row.querySelector('.short-mcc')
    if (!codes) continue
    const mcc = core.bonuses.parseMccRanges(textOf(codes))
    if (!mcc) return null
    result.push({ name: textOf(row.querySelector('.font-medium')), mcc })
  }
  return result
}

const noteNames =
  /^(кэшбэк на все|лимит к[еэ]шб[еэ]ка|количество к[еэ]шб[еэ]к)/i

function readNotes(page: Document): TCardPage['notes'] {
  return [...page.querySelectorAll('[itemprop="additionalProperty"]')].flatMap(
    property => {
      const name =
        property
          .querySelector('meta[itemprop="name"]')
          ?.getAttribute('content') ?? ''
      const value = property.querySelector('[itemprop="value"]')
      value?.querySelectorAll('br, p, li').forEach(node => node.after(' '))
      const text = textOf(value)
      return noteNames.test(name) && text ? [{ name, text }] : []
    }
  )
}

const linkKey = (programId: string) => `bonusCardPage:${programId}`

/** Cards of well-known programs, to save the search for a link. */
const knownCards: [RegExp, string][] = [
  [/^wb\b|wildberries|вайлд/i, '/bank/wildberries-bank/wb-bank-karta'],
  [/псб|промсвязь/i, '/bank/psb/psb-tvoi-plus'],
  [/яндекс|yandex/i, '/bank/yandex-bank/yandex-pay-karta'],
  [/сбер|sber/i, '/bank/sberbank/sberkarta'],
  [/втб|vtb/i, '/bank/vtb/multicard-vtb'],
  [/альфа|alfa/i, '/bank/alfabank/alfa-karta'],
  [/ozon|озон/i, '/bank/ozon-bank/ozon-karta'],
  [/т-банк|тинькофф|t-bank/i, '/bank/tbank/tbank-black'],
]

/** The link used last in this browser, or a guess by the program name. */
export function getCardLink(programId: string, programName: string): string {
  const path =
    safeLocalStorage.getItem(linkKey(programId)) ??
    knownCards.find(([name]) => name.test(programName))?.[1]
  return path ? CARD_SITE + path : ''
}

export const saveCardPath = (programId: string, path: string) =>
  safeLocalStorage.setItem(linkKey(programId), path)
