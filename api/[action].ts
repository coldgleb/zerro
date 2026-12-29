import { createApp } from '../server/app.ts'
import { blobStore } from '../server/blobStore.ts'

const { VERCEL_ENV = 'development', SETUP_CODE } = process.env

/** The sign-in service as a Vercel Function. */
export default {
  fetch: createApp({
    // Previews must not touch the account of the real site.
    store: blobStore(`${VERCEL_ENV}/account.json`),
    // Vercel overwrites this header, a visitor cannot choose it.
    clientHeader: 'x-forwarded-for',
    setupCode: SETUP_CODE,
  }),
}
