// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { createState, SESSION_SECONDS } from './accounts.ts'
import type { TState } from './accounts.ts'
import { createApp } from './app.ts'
import { ConflictError } from './store.ts'
import type { TStore } from './store.ts'

const PASSWORD = 'correct horse battery'
const SETUP_CODE = 'setup-code-for-tests'
let store: ReturnType<typeof memoryStore>
let app: ReturnType<typeof createApp>
let time: number
let fetchPage: Mock<typeof fetch>

/** Keeps the state as text, as real storage does, and counts operations. */
function memoryStore(initial: TState | null) {
  let text = initial && JSON.stringify(initial)
  let version = 0
  const saved = {
    writes: 0,
    text: () => text ?? '',
    clear: () => (text = null),
    /** Runs once, just before the next write. */
    beforeWrite: undefined as (() => Promise<unknown>) | undefined,
    async read() {
      return text === null
        ? null
        : { state: JSON.parse(text) as TState, version: String(version) }
    },
    async write(state, based) {
      const intervene = saved.beforeWrite
      saved.beforeWrite = undefined
      await intervene?.()
      if (based !== (text === null ? null : String(version)))
        throw new ConflictError()
      text = JSON.stringify(state)
      version++
      saved.writes++
    },
  } satisfies TStore & Record<string, unknown>
  return saved
}

const start = () =>
  createApp({
    store,
    clientHeader: 'x-client-ip',
    setupCode: SETUP_CODE,
    now: () => time,
    fetchPage,
  })

beforeEach(async () => {
  time = 1_000_000
  fetchPage = vi.fn<typeof fetch>(async () => new Response('<h1>Card</h1>'))
  store = memoryStore(await createState('owner', PASSWORD))
  app = start()
})
afterEach(() => vi.restoreAllMocks())

type TCall = { body?: unknown; cookie?: string; ip?: string; origin?: string }
type TReply = { status: number; body: any; cookie: string; setCookie: string }

async function call(action: string, options: TCall = {}): Promise<TReply> {
  const [method, path] = action.split(' ')
  const response = await app(
    new Request(`https://zerro.test${path}`, {
      method,
      headers: {
        host: 'zerro.test',
        origin: options.origin ?? 'https://zerro.test',
        'x-client-ip': options.ip ?? '203.0.113.1',
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
  )
  const setCookie = response.headers.get('set-cookie') ?? ''
  return {
    status: response.status,
    body: await response.json(),
    setCookie,
    cookie: setCookie.split(';')[0],
  }
}

const logIn = (password = PASSWORD, options: TCall = {}) =>
  call('POST /api/login', { body: { login: 'owner', password }, ...options })

it('keeps the token for later logins on other devices', async () => {
  const first = await logIn()
  expect(first).toMatchObject({
    status: 200,
    body: { token: null, endpoint: 'ru' },
  })
  expect(first.setCookie).toMatch(/Secure; HttpOnly; SameSite=Strict/)

  const saved = await call('PUT /api/token', {
    cookie: first.cookie,
    body: { token: 'zen-secret', endpoint: 'app' },
  })
  expect(saved.status).toBe(200)

  const second = await logIn()
  expect(second.body).toEqual({ token: 'zen-secret', endpoint: 'app' })

  // A restart keeps the sessions.
  app = start()
  const session = await call('GET /api/session', { cookie: first.cookie })
  expect(session.body).toEqual({ token: 'zen-secret', endpoint: 'app' })
})

it('stores neither the token, the password nor the session secret', async () => {
  const { cookie } = await logIn()
  await call('PUT /api/token', {
    cookie,
    body: { token: 'zen-secret', endpoint: 'ru' },
  })
  const stored = store.text()
  const secret = cookie.split('=')[1]
  for (const value of ['zen-secret', PASSWORD, secret])
    for (const encoding of ['utf8', 'base64'] as const)
      expect(stored).not.toContain(Buffer.from(value).toString(encoding))
  expect(stored).not.toContain(
    Buffer.from(secret, 'base64url').toString('base64')
  )
})

it('refuses requests without a valid session', async () => {
  const body = { token: 'other', endpoint: 'ru' }
  expect((await call('GET /api/session')).status).toBe(401)
  expect((await call('PUT /api/token', { body })).status).toBe(401)

  const { cookie } = await logIn()
  await call('POST /api/logout', { cookie })
  expect((await call('GET /api/session', { cookie })).status).toBe(401)

  const expiring = await logIn()
  time += SESSION_SECONDS * 1000
  expect(
    (await call('GET /api/session', { cookie: expiring.cookie })).status
  ).toBe(401)
})

it('extends a session that is in use', async () => {
  const { cookie } = await logIn()
  time += SESSION_SECONDS * 900
  expect((await call('GET /api/session', { cookie })).status).toBe(200)
  time += SESSION_SECONDS * 900
  expect((await call('GET /api/session', { cookie })).status).toBe(200)
})

it('gives the same answer for a wrong login and a wrong password', async () => {
  const wrongPassword = await logIn('nope')
  const wrongLogin = await call('POST /api/login', {
    body: { login: 'someone', password: PASSWORD },
  })
  expect(wrongPassword).toEqual(wrongLogin)
  expect(wrongLogin).toMatchObject({ status: 401, body: { error: 'denied' } })
})

it('limits guessing by visitor, not for everyone', async () => {
  const guess = (ip: string) => logIn('nope', { ip })
  for (let i = 0; i < 5; i++)
    expect((await guess(`2001:db8:1:2::${i}`)).status).toBe(401)
  expect((await logIn(PASSWORD, { ip: '2001:db8:1:2:3::9' })).status).toBe(429)
  expect((await logIn(PASSWORD, { ip: '2001:db8:1:3::9' })).status).toBe(200)
  time += 15 * 60 * 1000
  expect((await logIn(PASSWORD, { ip: '2001:db8:1:2::9' })).status).toBe(200)
})

it('refuses changes requested by another site', async () => {
  const { cookie } = await logIn()
  const reply = await call('PUT /api/token', {
    cookie,
    origin: 'https://other.test',
    body: { token: 'planted', endpoint: 'ru' },
  })
  expect(reply.status).toBe(403)
})

it('reports a missing password and malformed requests', async () => {
  expect((await call('POST /api/login', { body: { login: 1 } })).status).toBe(
    400
  )
  expect((await logIn('x'.repeat(5000))).status).toBe(413)
  store.clear()
  expect(await logIn()).toMatchObject({
    status: 503,
    body: { error: 'not_configured' },
  })
})

it('opens card pages of one site for the owner only', async () => {
  const get = (path: string, cookie?: string) =>
    call(`GET /api/card-page?path=${encodeURIComponent(path)}`, { cookie })
  expect((await get('/bank/psb/card')).status).toBe(401)

  const { cookie } = await logIn()
  for (const path of [
    '',
    '/terms',
    '//other.test/a/b',
    '/bank/../a/b',
    '/bank/a/b?c',
  ])
    expect((await get(path, cookie)).status).toBe(400)
  expect(fetchPage).not.toHaveBeenCalled()

  expect(await get('/bank/psb/card', cookie)).toMatchObject({
    status: 200,
    body: { html: '<h1>Card</h1>' },
  })
  const [address, options] = fetchPage.mock.calls[0]
  expect(address).toBe('https://procash.app/bank/psb/card')
  expect(options).toMatchObject({ redirect: 'manual' })
  expect(options).not.toHaveProperty('headers')
})

it('reports a card page that did not open and limits their number', async () => {
  const { cookie } = await logIn()
  const get = () => call('GET /api/card-page?path=/bank/psb/card', { cookie })
  fetchPage.mockResolvedValueOnce(new Response('', { status: 404 }))
  expect(await get()).toMatchObject({
    status: 404,
    body: { error: 'not_found' },
  })
  fetchPage.mockResolvedValueOnce(new Response('', { status: 302 }))
  expect((await get()).status).toBe(502)
  fetchPage.mockRejectedValueOnce(new Error('offline'))
  expect((await get()).status).toBe(502)
  fetchPage.mockResolvedValueOnce(new Response('x'.repeat(3 * 1024 * 1024)))
  expect((await get()).status).toBe(502)

  for (let i = 4; i < 20; i++) expect((await get()).status).toBe(200)
  expect((await get()).status).toBe(429)
  time += 60 * 60 * 1000
  expect((await get()).status).toBe(200)
})

it('writes a session in use at most once a day', async () => {
  const { cookie } = await logIn()
  const writes = store.writes
  for (let i = 0; i < 5; i++)
    expect((await call('GET /api/session', { cookie })).status).toBe(200)
  expect(store.writes).toBe(writes)
  time += 25 * 60 * 60 * 1000
  await call('GET /api/session', { cookie })
  await call('GET /api/session', { cookie })
  expect(store.writes).toBe(writes + 1)
})

it('saves nothing for a wrong password', async () => {
  await logIn('nope')
  expect(store.writes).toBe(0)
})

it('keeps both changes when two requests save at once', async () => {
  const first = await logIn()
  let second = ''
  store.beforeWrite = async () => {
    // Another instance signs in between the read and the write.
    const other = start()
    const response = await other(
      new Request('https://zerro.test/api/login', {
        method: 'POST',
        headers: { host: 'zerro.test', origin: 'https://zerro.test' },
        body: JSON.stringify({ login: 'owner', password: PASSWORD }),
      })
    )
    second = response.headers.get('set-cookie')!.split(';')[0]
  }
  await call('PUT /api/token', {
    cookie: first.cookie,
    body: { token: 'zen-secret', endpoint: 'ru' },
  })
  for (const cookie of [first.cookie, second])
    expect((await call('GET /api/session', { cookie })).body.token).toBe(
      'zen-secret'
    )
})

const setUp = (options: { code?: string; password?: string } = {}) =>
  call('POST /api/setup', {
    body: {
      code: SETUP_CODE,
      login: ' owner ',
      password: PASSWORD,
      ...options,
    },
  })

it('sets the first password with the setup code only', async () => {
  expect((await setUp()).status).toBe(409)
  store.clear()
  expect((await setUp({ code: 'wrong' })).status).toBe(401)
  expect(await setUp({ password: 'short' })).toMatchObject({
    status: 400,
    body: { error: 'short_password' },
  })
  const created = await setUp()
  expect(created).toMatchObject({
    status: 200,
    body: { token: null, endpoint: 'ru' },
  })
  const session = await call('GET /api/session', { cookie: created.cookie })
  expect(session.status).toBe(200)
  expect((await logIn()).status).toBe(200)
  expect((await setUp()).status).toBe(409)
})

it('limits guessing of the setup code', async () => {
  store.clear()
  for (let i = 0; i < 5; i++) await setUp({ code: `wrong ${i}` })
  expect((await setUp()).status).toBe(429)
})

it('refuses setup without a long enough code on the site', async () => {
  store.clear()
  for (const setupCode of [undefined, '', 'short']) {
    app = createApp({ store, clientHeader: 'x-client-ip', setupCode })
    expect(await setUp({ code: setupCode ?? '' })).toMatchObject({
      status: 503,
      body: { error: 'not_configured' },
    })
  }
})
