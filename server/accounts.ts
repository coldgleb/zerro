import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

/**
 * One owner, one file. The Zenmoney token is encrypted with a random data key.
 * That key is stored only in wrapped form: once by the password and once by
 * the secret of each session, which lives in the browser cookie. The file
 * alone therefore does not reveal the token.
 */
export type TState = {
  version: 1
  login: string
  salt: string
  verifier: string
  keyByPassword: string
  token: string | null
  endpoint: TEndpoint
  sessions: TSession[]
}
type TSession = { id: string; key: string; expires: number }
export type TEndpoint = 'ru' | 'app'
export type TSavedToken = { token: string | null; endpoint: TEndpoint }

export const SESSION_SECONDS = 90 * 24 * 60 * 60
const MAX_SESSIONS = 20

export function readState(file: string): TState | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as TState
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export function writeState(file: string, state: TState) {
  const draft = `${file}.${process.pid}.tmp`
  writeFileSync(draft, JSON.stringify(state), { mode: 0o600, flush: true })
  renameSync(draft, file)
}

/** A new password ends every session and drops the token it protected. */
export async function createState(
  login: string,
  password: string
): Promise<TState> {
  const salt = randomBytes(16)
  const derived = await deriveKeys(password, salt)
  return {
    version: 1,
    login,
    salt: salt.toString('base64'),
    verifier: derived.verifier.toString('base64'),
    keyByPassword: seal(randomBytes(32), derived.key),
    token: null,
    endpoint: 'ru',
    sessions: [],
  }
}

/** Returns the data key, or null when the login or the password is wrong. */
export async function checkPassword(
  state: TState,
  login: string,
  password: string
): Promise<Buffer | null> {
  // Hash first in either case, so timing does not reveal a correct login.
  const derived = await deriveKeys(password, Buffer.from(state.salt, 'base64'))
  const sameLogin = timingSafeEqual(sha256(state.login), sha256(login))
  const samePassword = timingSafeEqual(
    derived.verifier,
    Buffer.from(state.verifier, 'base64')
  )
  return sameLogin && samePassword
    ? open(state.keyByPassword, derived.key)
    : null
}

export function addSession(state: TState, dataKey: Buffer, now: number) {
  const secret = randomBytes(32)
  const session = {
    id: sessionId(secret),
    key: seal(dataKey, sessionKey(secret)),
    expires: now + SESSION_SECONDS * 1000,
  }
  const active = state.sessions.filter(({ expires }) => expires > now)
  return {
    cookie: secret.toString('base64url'),
    state: {
      ...state,
      sessions: [...active, session].slice(-MAX_SESSIONS),
    },
  }
}

export function findSession(state: TState, cookie: string, now: number) {
  const secret = Buffer.from(cookie, 'base64url')
  if (secret.length !== 32) return null
  const id = sessionId(secret)
  const session = state.sessions.find(
    item => item.id === id && item.expires > now
  )
  if (!session) return null
  return { id, dataKey: open(session.key, sessionKey(secret)) }
}

export function extendSession(state: TState, id: string, now: number): TState {
  const expires = now + SESSION_SECONDS * 1000
  return {
    ...state,
    sessions: state.sessions.map(item =>
      item.id === id ? { ...item, expires } : item
    ),
  }
}

export function removeSession(state: TState, id: string): TState {
  return { ...state, sessions: state.sessions.filter(item => item.id !== id) }
}

export function readToken(state: TState, dataKey: Buffer): TSavedToken {
  return {
    token: state.token && open(state.token, dataKey).toString('utf8'),
    endpoint: state.endpoint,
  }
}

export function saveToken(
  state: TState,
  dataKey: Buffer,
  token: string,
  endpoint: TEndpoint
): TState {
  return { ...state, token: seal(Buffer.from(token), dataKey), endpoint }
}

function deriveKeys(password: string, salt: Buffer) {
  return new Promise<{ verifier: Buffer; key: Buffer }>((resolve, reject) => {
    const cost = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }
    scrypt(password.normalize('NFC'), salt, 64, cost, (error, bytes) => {
      if (error) reject(error)
      else resolve({ verifier: bytes.subarray(0, 32), key: bytes.subarray(32) })
    })
  })
}

function sha256(value: string | Buffer) {
  return createHash('sha256').update(value).digest()
}

function sessionId(secret: Buffer) {
  return sha256(secret).toString('base64')
}

function sessionKey(secret: Buffer) {
  return Buffer.from(hkdfSync('sha256', secret, '', 'zerro session key', 32))
}

function seal(value: Buffer, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(value), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}

function open(sealed: string, key: Buffer): Buffer {
  const bytes = Buffer.from(sealed, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), {
    authTagLength: 16,
  })
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()])
}
