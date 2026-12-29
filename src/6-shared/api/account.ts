import type { TToken } from '@/6-shared/types'
import type { EndpointPreference } from './zenmoney'
import { safeLocalStorage } from './browserStorage'

/** The Zenmoney token kept for the owner by this site's sign-in service. */
export type TSavedToken = { token: TToken; endpoint: EndpointPreference }

export type TAccountFailure =
  | 'denied'
  | 'throttled'
  | 'not_configured'
  | 'configured'
  | 'short_password'
  | 'unavailable'

export class AccountError extends Error {
  constructor(readonly reason: TAccountFailure) {
    super(`Sign-in service: ${reason}`)
  }
}

export const accountApi = {
  logIn: (login: string, password: string) =>
    request<TSavedToken>('POST', 'login', { login, password }),
  /** The first login and password, allowed by the code from the hosting. */
  setUp: (code: string, login: string, password: string) =>
    request<TSavedToken>('POST', 'setup', { code, login, password }),
  getSession: () => request<TSavedToken>('GET', 'session'),
  saveToken: (token: string, endpoint: EndpointPreference) =>
    request<object>('PUT', 'token', { token, endpoint }),
  logOut: () => request<object>('POST', 'logout'),
}

async function request<T extends object>(
  method: string,
  path: string,
  body?: object
): Promise<T> {
  let answer: unknown
  let ok: boolean
  try {
    const response = await fetch(`/api/${path}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    ok = response.ok
    // Any other server on this address answers with HTML, which fails here.
    answer = await response.json()
  } catch {
    throw new AccountError('unavailable')
  }
  if (ok) return answer as T
  throw new AccountError(readReason((answer as { error?: unknown })?.error))
}

const knownReasons = [
  'denied',
  'throttled',
  'not_configured',
  'configured',
  'short_password',
] as const

function readReason(code: unknown): TAccountFailure {
  return knownReasons.find(reason => reason === code) ?? 'unavailable'
}

const SIGNED_IN_KEY = 'zerro_signed_in'
const SIGN_OUT_KEY = 'zerro_sign_out_pending'

/**
 * The session itself is a cookie that scripts cannot read. This mark only lets
 * the app open offline; the service checks the cookie on every request.
 */
export const signedInStorage = flag(SIGNED_IN_KEY)
/** Set by a logout that could not reach the service to end the session. */
export const pendingSignOut = flag(SIGN_OUT_KEY)

function flag(key: string) {
  return {
    get: () => safeLocalStorage.getItem(key) === 'on',
    set: (on: boolean) =>
      on
        ? safeLocalStorage.setItem(key, 'on')
        : safeLocalStorage.removeItem(key),
  }
}
