import { createApp } from './app.ts'

const file = process.env.STATE_FILE ?? '/data/account.json'
const server = createApp(file).listen(Number(process.env.PORT ?? 8081))

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    server.close(() => process.exit(0))
    server.closeIdleConnections()
  })
