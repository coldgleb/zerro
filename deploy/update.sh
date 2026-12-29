#!/bin/bash
# Keeps the site in step with the master branch of this checkout.
#
#   deploy/update.sh                  build and start origin/master if it is new
#   deploy/update.sh rollback [sha]   start the previous or the given version
#   deploy/update.sh install          run the update every two minutes (systemd)
#
# The server pulls: GitHub needs no access to it. The checkout must stay a clean
# master, work belongs in worktrees. See docs/agents/deployment.md.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
root=$PWD
state=$root/.git/zerro-deploy
images=(zerro-bonuses zerro-auth)
keep=5
max_build_attempts=3

log() { echo "$(date '+%F %T') $*"; }
fail() {
  log "$*" >&2
  exit 1
}
read_state() { cat "$state/$1" 2>/dev/null || true; }

# Shown next to the commit on GitHub. A failure to report must not stop a deploy.
report() {
  local repo
  repo=$(git remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#\.git$##')
  timeout 30 gh api "repos/$repo/statuses/$1" -f context=Site \
    -f state="$2" -f description="$3" >/dev/null 2>&1 ||
    log "Could not report the result to GitHub"
}

start() { docker compose up -d --no-build --wait --wait-timeout 120; }

# Starts the images kept for a commit.
start_version() {
  for image in "${images[@]}"; do
    docker tag "$image:$1" "$image:latest"
  done
  start
}

site_shows() {
  local page
  page=$(docker compose exec -T zerro wget -qO- http://127.0.0.1:8080/) &&
    [[ $page == *"+${1:0:7}\""* ]]
}

# Older versions of ours only: tags with other names were made by hand.
forget_old_versions() {
  local image tag
  for image in "${images[@]}"; do
    docker image ls "$image" --format '{{.Tag}}' | grep -E '^[0-9a-f]{40}$' |
      while read -r tag; do
        grep -qx "$tag" "$state/versions" || docker rmi "$image:$tag" >/dev/null || true
      done
  done
}

update() {
  [ "$(git branch --show-current)" = master ] || fail "The checkout is not on master"
  timeout 60 git fetch --quiet origin master || fail "GitHub did not answer, the next run will retry"

  local target previous attempts
  target=$(git rev-parse FETCH_HEAD)
  [ "$target" != "$(read_state settled)" ] || return 0
  if [ -n "$(git status --porcelain)" ]; then
    if [ "$target" != "$(read_state blocked)" ]; then
      echo "$target" >"$state/blocked"
      report "$target" failure "The server checkout has local changes"
    fi
    fail "The checkout has local changes, nothing was updated"
  fi
  git merge --quiet --ff-only "$target" || fail "master cannot be fast-forwarded"

  previous=$(read_state current)
  if [ -z "$previous" ]; then
    # The first update: keep whatever runs now as the version to return to.
    previous=before-updates
    for image in "${images[@]}"; do
      docker tag "$image:latest" "$image:$previous"
    done
  fi

  log "Building ${target:0:7}"
  if ! COMMIT=$target docker compose build --quiet; then
    attempts=$(read_state "attempts-$target")
    attempts=$((${attempts:-0} + 1))
    echo "$attempts" >"$state/attempts-$target"
    [ "$attempts" -ge "$max_build_attempts" ] || fail "Build failed, attempt $attempts"
    echo "$target" >"$state/settled"
    report "$target" failure "The build failed, the site was not changed"
    fail "Build failed $attempts times, waiting for a new commit"
  fi
  rm -f "$state"/attempts-*
  for image in "${images[@]}"; do
    docker tag "$image:latest" "$image:$target"
  done

  if start && site_shows "$target"; then
    echo "$target" >"$state/current"
    echo "$target" >"$state/settled"
    { echo "$target"; grep -vx "$target" "$state/versions" 2>/dev/null || true; } |
      head -n "$keep" >"$state/versions.new"
    mv "$state/versions.new" "$state/versions"
    forget_old_versions
    report "$target" success "On the site"
    log "The site runs ${target:0:7}"
    return 0
  fi

  echo "$target" >"$state/settled"
  log "${target:0:7} did not start" >&2
  if start_version "$previous"; then
    report "$target" failure "Did not start, the previous version was restored"
    fail "Restored $previous"
  fi
  report "$target" failure "Did not start and nothing was restored"
  fail "The previous version could not be restored"
}

rollback() {
  local current=$(read_state current) target
  target=$(grep -m1 "^${1:-}" <(grep -vx "$current" "$state/versions" || true)) ||
    fail "No kept version to return to"
  start_version "$target" || fail "${target:0:7} did not start"
  echo "$target" >"$state/current"
  report "$current" failure "Rolled back to ${target:0:7}"
  log "The site runs ${target:0:7} until a new commit reaches master"
}

install() {
  local units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
  mkdir -p "$units"
  cat >"$units/zerro-update.service" <<UNIT
[Unit]
Description=Update the Zerro site from master

[Service]
Type=oneshot
ExecStart="$root/deploy/update.sh"
TimeoutStartSec=30min
UNIT
  cat >"$units/zerro-update.timer" <<UNIT
[Unit]
Description=Check master for a new Zerro version

[Timer]
OnActiveSec=1min
OnUnitInactiveSec=2min

[Install]
WantedBy=timers.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now zerro-update.timer
}

# A function, because an update replaces this file while it runs.
main() {
  mkdir -p "$state"
  exec 9>"$state/lock"
  case ${1:-update} in
  update)
    flock -n 9 || return 0
    update
    ;;
  rollback)
    flock 9
    rollback "${2:-}"
    ;;
  install) install ;;
  *) fail "Unknown command: $1" ;;
  esac
}
main "$@"
exit
