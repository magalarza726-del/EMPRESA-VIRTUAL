# Complete annual report

320000 executed episodes; 3200000 exact year rows. 640 compressed partitions.

All annual records are distributed across the listed artifacts to avoid runner disk exhaustion. Download partitions by name from this run; they include CSV.gz and JSONL.gz and checksums are in the manifest.

GitHub Actions: https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48072540413

To download: gh run download 48072540413 --repo magalarza726-del/EMPRESA-VIRTUAL --pattern "v32-full-*" --dir annual-parts
