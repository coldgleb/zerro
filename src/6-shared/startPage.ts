import { safeLocalStorage } from '@/6-shared/api/browserStorage'

const pages = ['/transactions', '/bonuses', '/budget'] as const
export type StartPage = (typeof pages)[number]

const storageKey = 'startPage'

export function getStartPage(): StartPage {
  const saved = safeLocalStorage.getItem(storageKey)
  return pages.find(page => page === saved) ?? '/transactions'
}

export function nextStartPage(page: StartPage, withBudget: boolean) {
  const available = pages.filter(item => withBudget || item !== '/budget')
  return available[(available.indexOf(page) + 1) % available.length]
}

export function setStartPage(page: StartPage) {
  safeLocalStorage.setItem(storageKey, page)
}
