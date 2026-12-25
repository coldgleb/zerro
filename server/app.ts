import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIPv6 } from 'node:net'
import {
  addSession,
  checkPassword,
  extendSession,
  findSession,
  readState,
  readToken,
  removeSession,
  saveToken,
  SESSION_SECONDS,
  writeState,
} from './accounts.ts'
import type { TEndpoint } from './accounts.ts'
import { isCardPath, loadCardPage } from './cardPage.ts'

const COOKIE = '__Host-zerro_session'
const MAX_BODY = 4096
const MAX_FAILURES = 5
const FAILURE_WINDOW = 15 * 60 * 1000
const MAX_WAITING_LOGINS = 5
const MAX_CARD_PAGES = 20
const CARD_PAGES_WINDOW = 60 * 60 * 1000

class HttpError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

/** Never log request bodies or cookies: they carry the password and token. */
export function createApp(
  file: string,
  now: () => number = Date.now,
  fetchPage: typeof fetch = fetch
) {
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

  function requireState() {
    const state = readState(file)
    if (!state) throw new HttpError(503, 'not_configured')
    return state
  }

  function requireSession(request: IncomingMessage) {
    const state = requireState()
    const cookie = readCookie(request)
    const session = cookie && findSession(state, cookie, now())
    if (!session) throw new HttpError(401, 'denied')
    return { state, cookie, ...session }
  }

  async function logIn(request: IncomingMessage, response: ServerResponse) {
    const { login, password } = await readBody(request)
    if (typeof login !== 'string' || typeof password !== 'string')
      throw new HttpError(400, 'bad_request')
    const client = clientOf(request)

    return inTurn(async () => {
      const recent = recentFailures(client)
      if (recent.length >= MAX_FAILURES) throw new HttpError(429, 'throttled')
      const checked = requireState()
      const dataKey = await checkPassword(checked, login, password)
      if (!dataKey) {
        failures.set(client, [...recent, now()])
        throw new HttpError(401, 'denied')
      }
      failures.delete(client)
      // Hashing took a while: another request may have changed the file.
      const state = requireState()
      if (state.salt !== checked.salt) throw new HttpError(401, 'denied')
      const session = addSession(state, dataKey, now())
      writeState(file, session.state)
      setCookie(response, session.cookie, SESSION_SECONDS)
      return readToken(state, dataKey)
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

  async function route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const action = `${request.method} ${url.pathname}`
    if (action === 'GET /api/health') return {}
    if (request.method !== 'GET') requireSameOrigin(request)

    switch (action) {
      case 'POST /api/login':
        return logIn(request, response)
      case 'GET /api/session': {
        const { state, cookie, id, dataKey } = requireSession(request)
        writeState(file, extendSession(state, id, now()))
        setCookie(response, cookie, SESSION_SECONDS)
        return readToken(state, dataKey)
      }
      case 'GET /api/card-page':
        requireSession(request)
        return getCardPage(url.searchParams.get('path'))
      case 'PUT /api/token': {
        const { token, endpoint } = await readBody(request)
        if (typeof token !== 'string' || !token || !isEndpoint(endpoint))
          throw new HttpError(400, 'bad_request')
        const { state, dataKey } = requireSession(request)
        writeState(file, saveToken(state, dataKey, token, endpoint))
        return {}
      }
      case 'POST /api/logout': {
        const state = readState(file)
        const cookie = readCookie(request)
        const session = state && cookie && findSession(state, cookie, now())
        if (session) writeState(file, removeSession(state, session.id))
        setCookie(response, '', 0)
        return {}
      }
      default:
        throw new HttpError(404, 'not_found')
    }
  }

  return createServer(async (request, response) => {
    let status = 200
    let body: object
    try {
      body = await route(request, response)
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error)
      status = error instanceof HttpError ? error.status : 500
      body = { error: error instanceof HttpError ? error.message : 'internal' }
    }
    response.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      // The rest of an oversized body is not worth reading.
      ...(status === 413 ? { Connection: 'close' } : {}),
    })
    response.end(JSON.stringify(body))
  })
}

/** Sibling subdomains count as the same site for cookies, so check exactly. */
function requireSameOrigin(request: IncomingMessage) {
  const { origin, host } = request.headers
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host)
    throw new HttpError(403, 'forbidden')
}

/** The site's Caddy sets this header itself, a visitor cannot choose it. */
function clientOf(request: IncomingMessage) {
  const ip = String(request.headers['x-client-ip'] ?? 'unknown')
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

function readCookie(request: IncomingMessage) {
  const pairs = request.headers.cookie?.split('; ') ?? []
  return pairs
    .find(pair => pair.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
}

function setCookie(response: ServerResponse, value: string, seconds: number) {
  response.setHeader(
    'Set-Cookie',
    `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`
  )
}

async function readBody(
  request: IncomingMessage
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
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
