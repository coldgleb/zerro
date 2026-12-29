import { timingSafeEqual } from 'node:crypto'
import { isIPv6 } from 'node:net'
import {
  addSession,
  checkPassword,
  createState,
  extendSession,
  findSession,
  MIN_PASSWORD,
  readToken,
  removeSession,
  saveToken,
  SESSION_SECONDS,
  sha256,
} from './accounts.ts'
import type { TEndpoint, TSavedToken, TState } from './accounts.ts'
import { isCardPath, loadCardPage } from './cardPage.ts'
import { ConflictError } from './store.ts'
import type { TStore } from './store.ts'

const COOKIE = '__Host-zerro_session'
const MAX_BODY = 4096
const MAX_FAILURES = 5
const FAILURE_WINDOW = 15 * 60 * 1000
const MAX_WAITING_LOGINS = 5
const MAX_CARD_PAGES = 20
const CARD_PAGES_WINDOW = 60 * 60 * 1000
const MIN_SETUP_CODE = 12
const MAX_WRITES = 4

class HttpError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

type TReply = { body: object; cookie?: string }

type TOptions = {
  store: TStore
  /** The header with the visitor's address, set by the proxy in front. */
  clientHeader: string
  /** Lets the owner set the first login and password from the sign-in page. */
  setupCode?: string
  now?: () => number
  fetchPage?: typeof fetch
}

/** Never log request bodies or cookies: they carry the password and token. */
export function createApp({
  store,
  clientHeader,
  setupCode = '',
  now = Date.now,
  fetchPage = fetch,
}: TOptions) {
  // Limits are kept in memory: saving each failure would let a stranger use up
  // the writes of hosted storage. Several instances count separately, so the
  // hosting adds its own limit in front.
  let cardPages: number[] = []
  const failures = new Map<string, number[]>()
  let waiting = 0
  let queue: Promise<unknown> = Promise.resolve()

  /** One hash at a time bounds memory, whatever the number of requests. */
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (waiting >= MAX_WAITING_LOGINS) throw new HttpError(429, 'throttled')
    waiting++
    const result = queue.then(run).finally(() => waiting--)
    queue = result.catch(() => {})
    return result
  }

  function recentFailures(client: string) {
    for (const [key, times] of failures) {
      const recent = times.filter(time => now() - time < FAILURE_WINDOW)
      if (recent.length) failures.set(key, recent)
      else failures.delete(key)
    }
    return failures.get(client) ?? []
  }

  /** Runs one guess at a secret; null from it means a wrong guess. */
  function guarded<T>(request: Request, guess: () => Promise<T | null>) {
    const client = clientOf(request, clientHeader)
    return inTurn(async () => {
      const recent = recentFailures(client)
      if (recent.length >= MAX_FAILURES) throw new HttpError(429, 'throttled')
      const result = await guess()
      if (result === null) {
        failures.set(client, [...recent, now()])
        throw new HttpError(401, 'denied')
      }
      failures.delete(client)
      return result
    })
  }

  async function requireSnapshot() {
    const snapshot = await store.read()
    if (!snapshot) throw new HttpError(503, 'not_configured')
    return snapshot
  }

  /** Applies a change to the latest state, again if another request won. */
  async function update<T extends { state: TState }>(
    change: (state: TState) => T
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const { state, version } = await requireSnapshot()
      const changed = change(state)
      if (changed.state === state) return changed
      try {
        await store.write(changed.state, version)
        return changed
      } catch (error) {
        if (!(error instanceof ConflictError) || attempt >= MAX_WRITES)
          throw error
      }
    }
  }

  function requireSession(state: TState, cookie: string) {
    const session = findSession(state, cookie, now())
    if (!session) throw new HttpError(401, 'denied')
    return session
  }

  async function logIn(request: Request): Promise<TReply> {
    const { login, password } = await readBody(request)
    if (typeof login !== 'string' || typeof password !== 'string')
      throw new HttpError(400, 'bad_request')
    return guarded(request, async () => {
      const checked = (await requireSnapshot()).state
      const dataKey = await checkPassword(checked, login, password)
      if (!dataKey) return null
      const { cookie, state } = await update(state => {
        // Hashing took a while: the password may have been changed.
        if (state.salt !== checked.salt) throw new HttpError(401, 'denied')
        return addSession(state, dataKey, now())
      })
      return signedIn(cookie, readToken(state, dataKey))
    })
  }

  /** The first login and password. Later the account must be removed first. */
  async function setUp(request: Request): Promise<TReply> {
    const { code, login, password } = await readBody(request)
    if (
      typeof code !== 'string' ||
      typeof login !== 'string' ||
      typeof password !== 'string' ||
      !login.trim()
    )
      throw new HttpError(400, 'bad_request')
    if (setupCode.length < MIN_SETUP_CODE)
      throw new HttpError(503, 'not_configured')
    return guarded(request, async () => {
      if (!timingSafeEqual(sha256(code), sha256(setupCode))) return null
      if (password.length < MIN_PASSWORD)
        throw new HttpError(400, 'short_password')
      if (await store.read()) throw new HttpError(409, 'configured')
      const created = await createState(login.trim(), password)
      const dataKey = await checkPassword(created, login.trim(), password)
      if (!dataKey) throw new Error('A new password does not open the account')
      const { cookie, state } = addSession(created, dataKey, now())
      await store.write(state, null)
      return signedIn(cookie, readToken(state, dataKey))
    })
  }

  /** Pages are opened one by one on request. The limit keeps it that way. */
  async function getCardPage(path: string | null) {
    if (!isCardPath(path)) throw new HttpError(400, 'bad_request')
    cardPages = cardPages.filter(time => now() - time < CARD_PAGES_WINDOW)
    if (cardPages.length >= MAX_CARD_PAGES)
      throw new HttpError(429, 'throttled')
    cardPages.push(now())
    const result = await loadCardPage(path, fetchPage)
    if ('html' in result) return result
    throw new HttpError(
      result.failure === 'not_found' ? 404 : 502,
      result.failure
    )
  }

  async function route(request: Request): Promise<TReply> {
    const url = new URL(request.url)
    const action = `${request.method} ${url.pathname}`
    if (action === 'GET /api/health') return { body: {} }
    if (request.method !== 'GET') requireSameOrigin(request)

    switch (action) {
      case 'POST /api/login':
        return logIn(request)
      case 'POST /api/setup':
        return setUp(request)
      case 'GET /api/session': {
        const cookie = requireCookie(request)
        const { state, dataKey } = await update(state => {
          const { id, dataKey } = requireSession(state, cookie)
          return { state: extendSession(state, id, now()), dataKey }
        })
        return signedIn(cookie, readToken(state, dataKey))
      }
      case 'GET /api/card-page': {
        const cookie = requireCookie(request)
        requireSession((await requireSnapshot()).state, cookie)
        return { body: await getCardPage(url.searchParams.get('path')) }
      }
      case 'PUT /api/token': {
        const { token, endpoint } = await readBody(request)
        if (typeof token !== 'string' || !token || !isEndpoint(endpoint))
          throw new HttpError(400, 'bad_request')
        const cookie = requireCookie(request)
        await update(state => {
          const { dataKey } = requireSession(state, cookie)
          return { state: saveToken(state, dataKey, token, endpoint) }
        })
        return { body: {} }
      }
      case 'POST /api/logout': {
        const cookie = readCookie(request)
        if (cookie && (await store.read()))
          await update(state => {
            const session = findSession(state, cookie, now())
            return { state: session ? removeSession(state, session.id) : state }
          })
        return { body: {}, cookie: sessionCookie('', 0) }
      }
      default:
        throw new HttpError(404, 'not_found')
    }
  }

  return async function handle(request: Request): Promise<Response> {
    let status = 200
    let reply: TReply
    try {
      reply = await route(request)
    } catch (error) {
      const known = error instanceof HttpError
      if (!known) console.error(error)
      status = known ? error.status : 500
      reply = { body: { error: known ? error.message : 'internal' } }
    }
    return Response.json(reply.body, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...(reply.cookie ? { 'Set-Cookie': reply.cookie } : {}),
      },
    })
  }
}

const signedIn = (cookie: string, saved: TSavedToken): TReply => ({
  body: saved,
  cookie: sessionCookie(cookie, SESSION_SECONDS),
})

/** Sibling subdomains count as the same site for cookies, so check exactly. */
function requireSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host)
    throw new HttpError(403, 'forbidden')
}

function clientOf(request: Request, header: string) {
  const ip = request.headers.get(header) ?? 'unknown'
  // One visitor owns a whole IPv6 /64, so count its addresses together.
  return isIPv6(ip) ? ipv6Network(ip) : ip
}

function ipv6Network(ip: string) {
  const [head, tail] = ip.split('::')
  const start = head ? head.split(':') : []
  const end = tail ? tail.split(':') : []
  const zeros =
    tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length)
  return [...start, ...Array<string>(zeros).fill('0'), ...end]
    .slice(0, 4)
    .map(part => parseInt(part, 16).toString(16))
    .join(':')
}

function isEndpoint(value: unknown): value is TEndpoint {
  return value === 'ru' || value === 'app'
}

function readCookie(request: Request) {
  const pairs = request.headers.get('cookie')?.split('; ') ?? []
  return pairs
    .find(pair => pair.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
}

function requireCookie(request: Request) {
  const cookie = readCookie(request)
  if (!cookie) throw new HttpError(401, 'denied')
  return cookie
}

const sessionCookie = (value: string, seconds: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request.body ?? []) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'too_large')
    chunks.push(chunk)
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && typeof body === 'object') return { ...body }
  } catch {
    // Reported below without quoting the body.
  }
  throw new HttpError(400, 'bad_request')
}
