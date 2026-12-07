import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const stress=readFileSync(new URL("../scripts/mega-stress.mjs",import.meta.url),"utf8");
test("mega-stress uses frozen policy, paired random seed and explicit stress scenarios",()=>{
 assert.ok(stress.includes("pickBatchStrategy"));
 assert.ok(stress.includes("simulate({...params,technologyIds:[]})"));
 assert.ok(stress.includes("scenario:scenario.id"));
 assert.ok(stress.includes("errorMultiplier:.15"));
 assert.ok(stress.includes("laborMultiplier:12"));
 assert.ok(stress.includes('maxMinutes'));
 assert.ok(stress.includes('writeFile(metaPath'));
});
