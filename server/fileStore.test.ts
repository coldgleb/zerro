// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createState } from './accounts.ts'
import { fileStore } from './fileStore.ts'
import { ConflictError } from './store.ts'

it('writes only over the version it has read', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'zerro-auth-'))
  try {
    const store = fileStore(join(folder, 'account.json'))
    expect(await store.read()).toBeNull()
    const state = await createState('owner', 'correct horse battery')
    await store.write(state, null)
    await expect(store.write(state, null)).rejects.toThrow(ConflictError)

    const { version } = (await store.read())!
    await store.write({ ...state, endpoint: 'app' }, version)
    expect((await store.read())!.state.endpoint).toBe('app')
    await expect(store.write(state, version)).rejects.toThrow(ConflictError)
  } finally {
    rmSync(folder, { recursive: true })
  }
})
