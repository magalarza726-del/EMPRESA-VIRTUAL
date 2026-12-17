#!/usr/bin/env bash
set -euo pipefail
name="$1";dest="$2"
mkdir -p "$dest"
# Same-run checkpoint only. A new source commit never reuses old results.
gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts?per_page=100" --jq '.artifacts[] | select(.expired == false) | [.name,.id] | @tsv' > checkpoint-list.tsv
id=$(awk -F '\t' -v n="$name" '$1==n {print $2}' checkpoint-list.tsv)
if [[ -z "$id" ]]; then exit 0; fi
[[ "$id" =~ ^[0-9]+$ ]] || { echo "Ambiguous checkpoint $name"; exit 1; }
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > checkpoint.zip
unzip -q checkpoint.zip -d "$dest"
rm checkpoint.zip
echo "Restored checkpoint $name ($id)"
