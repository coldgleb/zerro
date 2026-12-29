# Pull requests and deployment

The site follows `master` of this fork. A pull request merges by itself once `Baseline` and `UI` pass, and within a few minutes the server builds the new `master` and starts it.

## A task

1. Fetch and create a branch in a linked worktree from `origin/master`.
2. Run focused checks from the worktree with `tools/check.sh fast`. GitHub runs the full set.
3. Push the branch and open a pull request against this fork. Write the title and text for the public: no user data, amounts or unpublished plans.
4. Turn on auto-merge. When another pull request merges first, update the branch from `master` and resolve conflicts there.
5. Look at the `Site` status of the merge commit. It says whether the version runs on the site.

## The server

`deploy/update.sh install` sets up a systemd user timer that runs `deploy/update.sh` every two minutes. The server pulls, so GitHub has no access to it. Do not add a self-hosted runner: in a public repository a pull request from a stranger could run code on the server.

The script works in the main checkout, which has to stay on a clean `master`. With local changes there it updates nothing and reports a failure. The `auth_data` volume is never touched.

A version that does not become healthy is replaced with the previous one and is not tried again. A failed build is tried three times. The last five versions stay on the server as image tags named by commit.

```sh
journalctl --user -u zerro-update -n 50 # what happened
deploy/update.sh rollback               # return to the previous version
deploy/update.sh rollback <sha>         # or to a kept one
```

A rollback lasts until the next commit reaches `master`, so revert the change in a pull request too. It returns code, not data already sent to Zenmoney.
