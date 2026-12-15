#!/usr/bin/env bash
# Keep one `security` issue in step with a daily check (audit.yml).
#
#   env: FAILED (true|false), TITLE, HINT, FINGERPRINT_PATTERN (grep -E), RUN_URL, GH_TOKEN
#   reads ./output.txt (the check's output)
#
# failed, no issue      → open it
# failed, same findings → rewrite the body (new date, new run), no comment
# failed, new findings  → rewrite the body and comment
# clean, issue open     → comment and close
set -euo pipefail

label=security
number=$(gh issue list --state open --label "$label" --json number,title \
  --jq "[.[] | select(.title == \"$TITLE\")][0].number // empty")

if [ "$FAILED" != "true" ]; then
  [ -z "$number" ] || gh issue close "$number" --comment "Clean again ([run]($RUN_URL))."
  exit 0
fi

fingerprint=$(grep -oE "$FINGERPRINT_PATTERN" output.txt | sort -u | sha256sum | cut -c1-16)
{
  echo "Failing as of $(date -u +%F). Run: $RUN_URL"
  echo
  echo "$HINT"
  echo
  echo '<details><summary>Output</summary>'
  echo
  echo '```'
  # Issue bodies are capped at 65 536 chars; the summary is at the end.
  tail -c 50000 output.txt
  echo '```'
  echo
  echo '</details>'
  echo
  echo "<!-- fingerprint:$fingerprint -->"
} > body.md

if [ -z "$number" ]; then
  gh label create "$label" --color d73a4a --description "Security vulnerability" --force
  gh issue create --title "$TITLE" --label "$label" --body-file body.md
  exit 0
fi

previous=$(gh issue view "$number" --json body --jq .body | grep -oE 'fingerprint:[0-9a-f]+' || true)
gh issue edit "$number" --body-file body.md
if [ "$previous" != "fingerprint:$fingerprint" ]; then
  gh issue comment "$number" --body "The findings changed ([run]($RUN_URL)); the description above is up to date."
fi
