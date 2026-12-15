#!/usr/bin/env bash
# Wait for a workflow run on a commit and exit with its result.
#
#   scripts/gh-run-wait.sh <workflow.yml> <ref> <sha> [key=value ...]
#   RUN_EVENT=pull_request scripts/gh-run-wait.sh <workflow.yml> <ref> <sha>
#
# Default (workflow_dispatch): dispatch the workflow on <ref> first. Branches, merges and tags made
# with GITHUB_TOKEN never start other workflows, but workflow_dispatch does.
#
# RUN_EVENT=pull_request: wait for the run the pull request itself started. A PR opened with
# GITHUB_TOKEN gets its runs parked as "action_required" (awaiting approval); they are approved
# here. Only these runs count for required status checks: checks from a dispatched run on the same
# commit are shown on the commit and ignored by branch protection.
#
# Either way the whole pipeline stays inside one run, with one place to see it fail. Failed jobs
# are retried once (no runner available, flaky test). A run already attached to <sha> is reused,
# so a pipeline that died halfway resumes instead of redoing.
set -euo pipefail

workflow=$1
ref=$2
sha=$3
shift 3
event=${RUN_EVENT:-workflow_dispatch}

fields=()
for kv in "$@"; do fields+=(-f "$kv"); done

find_run() {
  gh run list --workflow "$workflow" --commit "$sha" --event "$event" --limit 1 \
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
  [ "$event" = workflow_dispatch ] && gh workflow run "$workflow" --ref "$ref" "${fields[@]}"
  for _ in $(seq 1 36); do
    sleep 5
    id=$(find_run)
    [ -n "$id" ] && break
  done
fi
if [ -z "$id" ]; then
  echo "::error::no $event run of $workflow showed up on $ref for $sha"
  exit 1
fi

if [ "$(gh run view "$id" --json conclusion --jq '.conclusion // ""')" = action_required ]; then
  # Every parked run of this commit, not only ours: CodeQL waits for the same approval.
  for parked in $(gh run list --commit "$sha" --json databaseId,conclusion \
    --jq '.[] | select(.conclusion == "action_required") | .databaseId'); do
    gh api -X POST "repos/$GITHUB_REPOSITORY/actions/runs/$parked/approve" --silent
  done
  echo "approved the runs waiting on $sha"
  sleep 15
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
