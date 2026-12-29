import { BlobPreconditionFailedError, get, put } from '@vercel/blob'
import type { TState } from './accounts.ts'
import { ConflictError } from './store.ts'
import type { TStore } from './store.ts'

/** Compression in transit marks a tag as weak, and a write takes only strong. */
const strong = (etag: string) => etag.replace(/^W\//, '')

/** Private Vercel Blob storage. The credentials come from the environment. */
export function blobStore(pathname: string): TStore {
  return {
    async read() {
      // A cached copy can miss a login or a logout made a moment ago.
      const found = await get(pathname, { access: 'private', useCache: false })
      if (!found?.stream) return null
      const state = (await new Response(found.stream).json()) as TState
      return { state, version: strong(found.blob.etag) }
    },
    async write(state, version) {
      try {
        await put(pathname, JSON.stringify(state), {
          access: 'private',
          contentType: 'application/json',
          ...(version === null
            ? { allowOverwrite: false }
            : { allowOverwrite: true, ifMatch: version }),
        })
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError)
          throw new ConflictError()
        throw error
      }
    },
  }
}
