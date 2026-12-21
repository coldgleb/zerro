import { useSyncExternalStore } from 'react'
import { safeLocalStorage } from '@/6-shared/api/browserStorage'

/** An on/off preference of this browser. Off until someone turns it on. */
export function createLocalFlag(key: string) {
  const listeners = new Set<() => void>()
  const get = () => safeLocalStorage.getItem(key) === 'on'
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return {
    get,
    set(on: boolean) {
      if (on) safeLocalStorage.setItem(key, 'on')
      else safeLocalStorage.removeItem(key)
      listeners.forEach(listener => listener())
    },
    use: () => useSyncExternalStore(subscribe, get, () => false),
  }
}

export const showBudget = createLocalFlag('showBudget')
/** Rules can be checked for weeks before the first accrual is written. */
export const bonusAccruals = createLocalFlag('bonusAccruals')
/** Set by an accrual until its records are read back from the server. */
export const accrualsToCheck = createLocalFlag('accrualsToCheck')
