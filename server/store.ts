import type { TState } from './accounts.ts'

export type TSnapshot = { state: TState; version: string }

/** One saved state. A write succeeds only over the version it was based on. */
export type TStore = {
  read(): Promise<TSnapshot | null>
  /** Without a version the state must not exist yet. */
  write(state: TState, version: string | null): Promise<void>
}

/** Another request saved the state first. */
export class ConflictError extends Error {}
