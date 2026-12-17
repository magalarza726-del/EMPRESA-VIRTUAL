#!/usr/bin/env bash
set -euo pipefail
split="$1";pack="$2"
[[ "$pack" =~ ^[0-9]+$ ]] || exit 2
for i in $(seq "$((pack*5))" "$((pack*5+4))"); do
  d="pack/$i"; mkdir -p "$d"
  if [[ "$split" != test ]]; then
    if [[ ! -s "$d/report.json" ]]; then
      rm -f "$d/report.json.tmp"
      node scripts/tommy-mega525.mjs forecast "$split" "$i" m5/profiles.json "$d/report.json.tmp"
      mv "$d/report.json.tmp" "$d/report.json"
    fi
    python tommy/mega525.py check --file "$d/report.json" --split "$split" --index "$i"
  else
    if [[ ! -s "$d/forecast.json" ]]; then
      rm -f "$d/forecast.json.tmp"
      node scripts/tommy-mega525.mjs forecast test "$i" m5/profiles.json "$d/forecast.json.tmp"
      mv "$d/forecast.json.tmp" "$d/forecast.json"
    fi
    python tommy/mega525.py check --file "$d/forecast.json" --split test --index "$i"
    if [[ ! -s "$d/lock.json" || ! -s "$d/lock.json.sha256" ]]; then
      rm -f "$d/lock.json" "$d/lock.json.sha256"
      python tommy/mega525.py lock --forecast "$d/forecast.json" --frozen frozen --historical historical --out "$d/lock.json"
    fi
    if [[ ! -s "$d/evaluation.json" ]]; then
      rm -f "$d/evaluation.json.tmp"
      node scripts/tommy-mega525.mjs evaluation test "$i" m5/profiles.json "$d/evaluation.json.tmp" "$d/lock.json"
      mv "$d/evaluation.json.tmp" "$d/evaluation.json"
    fi
    # Verify even restored results against original forecast/evaluation/decision lock.
    rm -f "$d/result.json.tmp"
    python tommy/mega525.py assess --forecast "$d/forecast.json" --lock "$d/lock.json" --evaluation "$d/evaluation.json" --out "$d/result.json.tmp"
    mv "$d/result.json.tmp" "$d/result.json"
  fi
  echo "MEGA525_CHECKPOINT $split $i"
done
