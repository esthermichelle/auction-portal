#!/usr/bin/env bash
# Creates GitHub issues ONCE. Safe to re-run: skips titles that already exist.
# Usage:  REPO=owner/name bash scripts/create_issues.sh      (add DRY_RUN=1 to preview)
set -euo pipefail

REPO="${REPO:?Set REPO=owner/name}"
DIR="$(cd "$(dirname "$0")" && pwd)"
USERS="$DIR/github_usernames.txt"

# 1) usernames file must be filled in
if grep -v '^[[:space:]]*#' "$USERS" | grep -qE '=[[:space:]]*(REPLACE_ME)?[[:space:]]*$'; then
  echo "ERROR: github_usernames.txt still has an empty or placeholder value." >&2; exit 1
fi

declare -A U
while IFS='=' read -r k v; do
  k="${k%%[[:space:]]*}"; k="${k##[[:space:]]}"
  v="${v//$'\r'/}"; v="${v##[[:space:]]}"; v="${v%%[[:space:]]}"
  [[ -z "$k" || "$k" == \#* ]] && continue
  U["$k"]="$v"
done < "$USERS"

echo "loaded keys: ${!U[*]}"

# 2) every collaborator invitation must be accepted first
pending=$(gh api "repos/$REPO/invitations" --jq 'length')
if [[ "$pending" != "0" ]]; then
  echo "ERROR: $pending invitation(s) not accepted yet. Wait, then re-run." >&2; exit 1
fi

# 3) make sure the labels we use exist (safe if they already do)
for l in setup docs backend frontend testing settlement; do
  gh label create "$l" --repo "$REPO" --force >/dev/null 2>&1 || true
done

# 4) titles that already exist (open or closed)
existing=$(gh issue list --repo "$REPO" --state all --limit 500 --json title --jq '.[].title')

add_issue() {  # add_issue "Title" assignee-key "Body" ["label"]
  local title="$1" key="$2" body="$3" label="${4:-}"
  local user="${U[$key]:-}"
  if [[ -z "$user" ]]; then
    echo "ERROR: unknown assignee key '$key'. Keys in the file: ${!U[*]}" >&2; exit 1
  fi
  if grep -qxF -- "$title" <<<"$existing"; then echo "skip (exists): $title"; return; fi
  if [[ "${DRY_RUN:-0}" == "1" ]]; then echo "would create: $title -> @$user"; return; fi
  local args=(--repo "$REPO" --title "$title" --body "$body" --assignee "$user")
  [[ -n "$label" ]] && args+=(--label "$label")
  gh issue create "${args[@]}"
}

# ---- paste your real issues below, one add_issue call each ----
# the key must match a key in github_usernames.txt (amrshahin, esther, Malak, amrMahmoud)
add_issue "Auth module: register, login, JWT" amrshahin "Implement modules/auth (routes, controller, service, repository)." backend
add_issue "Settlement: close session (Admin, idempotent)" esther "Transaction + SELECT ... FOR UPDATE; statuses open->closing->settled; session_log with real admin_id." settlement
add_issue "Settlement: Process Defaults (Admin)" esther "Per win: defaulted + forfeit deposit WHERE held + own audit_log/win_log; re-list depends on the win update." settlement
