// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request as send } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { createState, SESSION_SECONDS, writeState } from './accounts.ts'
import { createApp } from './app.ts'

const PASSWORD = 'correct horse battery'
let folder: string
let file: string
let server: Server
let time: number
let fetchPage: Mock<typeof fetch>

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'zerro-auth-'))
  file = join(folder, 'account.json')
  time = 1_000_000
  fetchPage = vi.fn<typeof fetch>(async () => new Response('<h1>Card</h1>'))
  writeState(file, await createState('owner', PASSWORD))
  await start()
})
afterEach(async () => {
  await stop()
  rmSync(folder, { recursive: true })
})

async function start() {
  server = createApp(file, () => time, fetchPage)
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
}
const stop = () => new Promise(done => server.close(done))

type TCall = { body?: unknown; cookie?: string; ip?: string; origin?: string }
type TReply = { status: number; body: any; cookie: string; setCookie: string }

function call(action: string, options: TCall = {}): Promise<TReply> {
  const [method, path] = action.split(' ')
  return new Promise((resolve, reject) => {
    const request = send(
      {
        method,
        path,
        port: (server.address() as AddressInfo).port,
        agent: false,
        headers: {
          host: 'zerro.test',
          origin: options.origin ?? 'https://zerro.test',
          'x-client-ip': options.ip ?? '203.0.113.1',
          ...(options.cookie ? { cookie: options.cookie } : {}),
        },
      },
      response => {
        let text = ''
        response.on('data', chunk => (text += chunk))
        response.on('end', () => {
          const setCookie = response.headers['set-cookie']?.[0] ?? ''
          resolve({
            status: response.statusCode ?? 0,
            body: JSON.parse(text),
            setCookie,
            cookie: setCookie.split(';')[0],
          })
        })
      }
    )
    request.on('error', reject)
    request.end(options.body ? JSON.stringify(options.body) : undefined)
  })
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
  await stop()
  await start()
  const session = await call('GET /api/session', { cookie: first.cookie })
  expect(session.body).toEqual({ token: 'zen-secret', endpoint: 'app' })
})

it('stores neither the token, the password nor the session secret', async () => {
  const { cookie } = await logIn()
  await call('PUT /api/token', {
    cookie,
    body: { token: 'zen-secret', endpoint: 'ru' },
  })
  const stored = readFileSync(file, 'utf8')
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
  rmSync(file)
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
