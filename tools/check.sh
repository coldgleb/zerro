#!/bin/sh
# Runs the project checks in Docker, for hosts without Node.
#
#   tools/check.sh fast [file...]   types, lint, format and the tests in the
#                                   folders of the given files
#   tools/check.sh full [story...]  the `pnpm verify` steps, then the given stories
#   tools/check.sh stories <path..> browser stories only, in both themes
#
# In a linked worktree the dependencies of the main checkout are used, so both
# need the same pnpm-lock.yaml.
#
# Needs the local `finances-ai-dev` image (Node, git) and, for stories, the
# `finances-ai-browser-modules` volume with glibc builds of node_modules.
set -u
cd "$(dirname "$0")/.." || exit 2
root=$PWD

# The main checkout, which a linked worktree needs for git data and packages.
main=$(cd "$(git rev-parse --git-common-dir)/.." && pwd) || exit 2
if [ "$main" = "$root" ]; then
  packages=$root/node_modules
else
  cmp -s pnpm-lock.yaml "$main/pnpm-lock.yaml" || {
    echo "pnpm-lock.yaml differs from $main, its packages do not fit" >&2
    exit 2
  }
  mkdir -p node_modules
  packages=$main/node_modules
fi

usage() {
  sed -n '4,8s/^# *//p' tools/check.sh >&2
  exit 2
}

checks() {
  docker run --rm -i -e HOME=/tmp -v "$root:$root" \
    -v "$main/.git:$main/.git:ro" -v "$packages:$root/node_modules" -w "$root" \
    finances-ai-dev sh -s -- "$@" <<'IN'
export PATH=$PWD/node_modules/.bin:$PATH
git config --global --add safe.directory '*'
mode=$1
shift
logs=$(mktemp -d)

run() {
  name=$1
  shift
  start=$(date +%s)
  "$@" >"$logs/$name" 2>&1 </dev/null
  code=$?
  echo "$name: exit $code, $(($(date +%s) - start))s"
  [ $code -eq 0 ] || { tail -n 60 "$logs/$name"; touch "$logs/failed"; }
}
untracked_format() {
  git ls-files -z --others --exclude-standard >"$logs/untracked"
  [ ! -s "$logs/untracked" ] ||
    xargs -0 prettier --check --ignore-unknown <"$logs/untracked"
}

run whitespace git diff --check HEAD &
run format node tools/format-tracked.mjs --check &
run format-new untracked_format &
run eslint eslint src server tools stories .storybook --max-warnings 0 --cache &
run types tsc -p tsconfig.json &
if [ "$mode" = full ]; then
  run css stylelint 'src/**/*.css' --max-warnings 0 &
  run types-node tsc -p tsconfig.node.json &
fi
wait

# Tests run alone, and with a longer limit: app start-up tests exceed the
# default 5 s when the machine is busy.
test_flags='--reporter=agent --silent=passed-only --passWithNoTests --testTimeout=30000'
if [ "$mode" = full ]; then
  run tests vitest run $test_flags
elif [ $# -gt 0 ]; then
  for file in "$@"; do
    dirname "$file"
  done | sort -u >"$logs/folders"
  run tests xargs -a "$logs/folders" vitest run $test_flags
fi
[ ! -e "$logs/failed" ]
IN
}

stories() {
  echo "stories: $*"
  docker run --rm --ipc=host -e HOME=/tmp \
    -e STORYBOOK_ANDROID -e STORYBOOK_REDUCED_MOTION \
    -v "$root:$root" -v "finances-ai-browser-modules:$root/node_modules" \
    -w "$root" mcr.microsoft.com/playwright:v1.62.1-noble \
    node_modules/.bin/vitest --config vitest.storybook.config.ts run \
    --reporter=agent --silent=passed-only "$@"
}

[ $# -gt 0 ] || usage
mode=$1
shift
case $mode in
fast) checks fast "$@" ;;
full)
  code=0
  checks full || code=1
  [ $# -eq 0 ] || stories "$@" || code=1
  exit $code
  ;;
stories)
  [ $# -gt 0 ] || usage
  stories "$@"
  ;;
*) usage ;;
esac
