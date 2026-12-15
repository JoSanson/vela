#!/usr/bin/env bash
# Dispatch a workflow on a ref, wait for that run and exit with its result.
#
#   scripts/gh-run-wait.sh <workflow.yml> <ref> <sha> [key=value ...]
#
# Why not rely on events: branches, merges and tags made with GITHUB_TOKEN never start other
# workflows, but workflow_dispatch does. Dispatching and waiting keeps a whole pipeline inside one
# run, with one place to see it fail. Failed jobs are retried once (flaky runner, flaky test).
# Reuses a run already attached to <sha> so a pipeline that died halfway resumes instead of redoing.
set -euo pipefail

workflow=$1
ref=$2
sha=$3
shift 3

fields=()
for kv in "$@"; do fields+=(-f "$kv"); done

find_run() {
  gh run list --workflow "$workflow" --commit "$sha" --event workflow_dispatch --limit 1 \
    --json databaseId --jq '.[0].databaseId // empty'
}

state() {
  gh run view "$1" --json status,conclusion --jq '[.status, (.conclusion // "")] | @tsv'
}

wait_for() {
  local status conclusion
  while :; do
    IFS=$'\t' read -r status conclusion < <(state "$1")
    [ "$status" = completed ] && break
    sleep 30
  done
  echo "$conclusion"
}

id=$(find_run)
if [ -z "$id" ]; then
  gh workflow run "$workflow" --ref "$ref" "${fields[@]}"
  for _ in $(seq 1 36); do
    sleep 5
    id=$(find_run)
    [ -n "$id" ] && break
  done
fi
if [ -z "$id" ]; then
  echo "::error::$workflow was dispatched on $ref but no run showed up for $sha"
  exit 1
fi

url="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-}/actions/runs/$id"
echo "$workflow run: $url"
[ -n "${GITHUB_ENV:-}" ] && echo "LAST_RUN_URL=$url" >> "$GITHUB_ENV"

conclusion=$(wait_for "$id")
if [ "$conclusion" != success ]; then
  echo "::warning::$workflow finished as '$conclusion', retrying the failed jobs once"
  gh run rerun "$id" --failed
  sleep 20
  conclusion=$(wait_for "$id")
fi

echo "$workflow: $conclusion"
[ "$conclusion" = success ]
