type Physics = typeof import('./physics')

let physics: Promise<Physics> | undefined

/** Keeps the optional physics code out of the initial render path. */
export function loadPhysics(): Promise<Physics> {
  physics ??= import('./physics').catch(error => {
    // Let the next collapse try again.
    physics = undefined
    throw error
  })
  return physics
}
