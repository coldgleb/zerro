import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { TState } from './accounts.ts'
import { ConflictError } from './store.ts'
import type { TStore } from './store.ts'

/** For one process that owns the file: the check and the write are one step. */
export function fileStore(file: string): TStore {
  return {
    async read() {
      const text = readText(file)
      return text === null
        ? null
        : { state: JSON.parse(text) as TState, version: hash(text) }
    },
    async write(state, version) {
      const text = readText(file)
      if ((text === null ? null : hash(text)) !== version)
        throw new ConflictError()
      writeFile(file, state)
    },
  }
}

export function writeFile(file: string, state: TState) {
  const draft = `${file}.${process.pid}.tmp`
  writeFileSync(draft, JSON.stringify(state), { mode: 0o600, flush: true })
  renameSync(draft, file)
}

function readText(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
