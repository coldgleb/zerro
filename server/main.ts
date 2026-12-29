import { createServer } from 'node:http'
import { createApp } from './app.ts'
import { fileStore } from './fileStore.ts'

/** Runs the service next to the static files of the Docker setup. */
const handle = createApp({
  store: fileStore(process.env.STATE_FILE ?? '/data/account.json'),
  // The site's Caddy sets this header itself, a visitor cannot choose it.
  clientHeader: 'x-client-ip',
})

const server = createServer(async (incoming, outgoing) => {
  const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD'
  let response: Response
  try {
    response = await handle(
      new Request(new URL(incoming.url ?? '/', 'http://localhost'), {
        method: incoming.method,
        headers: Object.entries(incoming.headersDistinct).flatMap(
          ([name, values]) =>
            (values ?? []).map((value): [string, string] => [name, value])
        ),
        ...(hasBody ? { body: incoming, duplex: 'half' } : {}),
      } as RequestInit)
    )
  } catch {
    // The request itself is malformed, such as an unknown method.
    response = Response.json({ error: 'bad_request' }, { status: 400 })
  }
  outgoing.writeHead(response.status, {
    ...Object.fromEntries(response.headers),
    // The rest of an oversized body is not worth reading.
    ...(incoming.complete ? {} : { Connection: 'close' }),
  })
  outgoing.end(await response.text())
}).listen(Number(process.env.PORT ?? 8081))

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    server.close(() => process.exit(0))
    server.closeIdleConnections()
  })
