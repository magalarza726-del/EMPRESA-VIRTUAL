#!/usr/bin/env bash
set -euo pipefail
src="${TOMMY_SOURCE:-_tommy_checkout}"
mkdir -p site
rsync -a --exclude='.git' --exclude='_tommy_checkout' --exclude='site' --exclude='__pycache__' ./ site/
mkdir -p site/tommy/runtime/{scripts,python} site/tommy/models
cp tommy-pages/{index.html,client.js,worker.js} site/tommy/
cp -R "$src/src" site/tommy/runtime/
# Exact preparation code; remove only filesystem imports and CLI entrypoint.
python - "$src" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])/"scripts/v403-prepare.mjs"
s=p.read_text().replace("import fs from 'node:fs';\n","")
s=s.split("if(process.argv[1]?.endsWith('v403-prepare.mjs')){")[0]
assert "export function prepare(" in s and "process.argv" not in s and "node:fs" not in s
Path("site/tommy/runtime/scripts/prepare.mjs").write_text(s)
PY
cp "$src/v403/features.py" "$src/tommy/projection.py" tommy-pages/portable.py site/tommy/runtime/python/
node "$src/scripts/v41-example.mjs" site/tommy/example.json
node --input-type=module -e 'import fs from "node:fs";import {prepare} from "./site/tommy/runtime/scripts/prepare.mjs";const req=prepare(JSON.parse(fs.readFileSync("site/tommy/example.json")));if(req.candidates.length<1)throw Error("Empty candidates");fs.writeFileSync("/tmp/tommy-prepared.json",JSON.stringify(req));console.log("TOMMY_PAGES_PREPARE_OK",req.candidates.length)'
python tommy-pages/test_portable.py
python tommy-pages/export_models.py site/tommy/models /tmp/tommy-prepared.json
test -s site/index.html
test -s site/v32.html
test -s site/v33.html
test -s site/legacy.html
test -s site/tommy/index.html
grep -q './tommy/' site/index.html
grep -q 'src/v3/ui.js' site/index.html
grep -q 'src/app.js' site/legacy.html
grep -q 'v33-worker.js' site/v33.html
node --check site/tommy/client.js
node --check site/tommy/worker.js
test -s site/historial/index.html
test -s site/historial/datos/ejecuciones.json
grep -q './historial/' site/index.html
grep -q '../historial/' site/tommy/index.html
node --check site/historial/app.js
du -sh site
