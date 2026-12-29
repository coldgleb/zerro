# Deployment

Vercel builds the site. A merge to `master` publishes it, every other branch gets a preview that only the owner can open. [`vercel.json`](../../vercel.json) holds the build, region and headers. The sign-in service is [one function](../../api/[action].ts), see [the decision](../adr/0004-owner-sign-in-service.md).

## Project settings

These live in the Vercel project, not in the repository:

- A private Blob store in Frankfurt (`fra1`), connected to all environments.
- `SETUP_CODE`: a random code of at least 12 characters, marked sensitive. Without it nobody can set the first password. Remove it once the password is set.
- A firewall rule that limits requests to paths starting with `/api/` per address.
- Deployment Protection for previews.

## Check the function locally

`vercel build` compiles the function the way Vercel does. It reports type errors but does not fail on them, so run `pnpm typecheck` too. Imports keep their `.ts` extension; [`api/tsconfig.json`](../../api/tsconfig.json) rewrites them in the output.

## Roll back

Promote an earlier deployment in the Vercel project (Instant Rollback), then revert the change with a pull request. The saved account is not part of a deployment and stays.

## Docker

[`compose.yaml`](../../compose.yaml) runs the same site without Vercel, for the case the account there is lost.
