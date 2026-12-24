import type { AppThunk } from '@/store'
import { getCanUndoClientCommand, revertClientCommands } from '@/store/data'
import { returnToCurrent } from '@/store/history'
import { planOutboxRevert, type TCommand } from '@/zerro-core/replica'

/** The command with every later one that has to go with it, oldest first. */
export const planRevert =
  (command: TCommand): AppThunk<TCommand[]> =>
  (_, getState) => {
    const { base, outbox } = getState().data
    const index = outbox.indexOf(command)
    if (index === -1) return []
    return planOutboxRevert(base, outbox, index).map(i => outbox[i])
  }

/** Reverts all given commands or none: a sync may have started or sent some
 * of them while the user was deciding. */
export const revertCommands =
  (commands: readonly TCommand[]): AppThunk<boolean> =>
  (dispatch, getState) => {
    const state = getState()
    const indexes = commands.map(command => state.data.outbox.indexOf(command))
    if (
      !indexes.length ||
      indexes.includes(-1) ||
      !getCanUndoClientCommand(state)
    )
      return false
    dispatch(returnToCurrent())
    dispatch(revertClientCommands(indexes))
    return true
  }
