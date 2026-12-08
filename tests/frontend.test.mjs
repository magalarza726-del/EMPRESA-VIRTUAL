import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html=readFileSync(new URL("../legacy.html",import.meta.url),"utf8");
const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../assets/style.css",import.meta.url),"utf8");
test("every static DOM id referenced by app is present in the document",()=>{
 const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]));
 const refs=[...app.matchAll(/(?<!\$)\$\("([^"]+)"\)/g)].map(x=>x[1]);
 const missing=[...new Set(refs.filter(x=>!ids.has(x)&&!app.includes('id="'+x+'"')))];
 assert.deepEqual(missing,[],"Missing IDs: "+missing.join(", "));
});
test("all eight navigation sections and responsive styles are defined",()=>{
 const views=["dashboard","companies","technologies","simulator","research","formula","validation","reports"];
 for(const v of views){
   assert.ok(html.includes('id="view-'+v+'"'),v);
   assert.ok(html.includes('data-view="'+v+'"'),v);
 }
 assert.ok(css.includes("@media(max-width:760px)"));
});
test("static deployment points to valid module paths",()=>{
 assert.match(html,/src="\.\/src\/app\.js\?irl=2\.0\.0"/);
 assert.match(html,/href="\.\/assets\/style\.css"/);
 assert.ok(app.includes('new Worker(new URL("./worker.js?irl=2.0.0",import.meta.url)'));
 assert.ok(app.includes("watchWorkerStartup()"));
 assert.ok(app.includes("workerAcknowledged"));
 assert.ok(app.includes("Ctrl+F5"));
});

test("v3 static IDs and module paths are present",()=>{
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../src/v3/ui.js",import.meta.url),"utf8");
 const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]));
 const refs=[...ui.matchAll(/\$\('([^']+)'\)/g)].map(x=>x[1]);
 assert.deepEqual([...new Set(refs.filter(x=>!ids.has(x)))],[]);
 assert.match(html,/src="\.\/src\/v3\/ui\.js"/);
 assert.match(html,/href="\.\/assets\/v3\.css"/);
 assert.match(html,/href="\.\/legacy\.html"/);
 assert.ok(ui.includes("new Worker(new URL('./worker.js',import.meta.url)"));
});
