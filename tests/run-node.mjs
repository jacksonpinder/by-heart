// node tests/run-node.mjs
import { runAll } from './tests.js';
import { runStoreTests } from './store-tests.mjs';

const results = await runAll();
await runStoreTests(); // adds to the same results
let group = '';
let fails = 0;

for (const r of results) {
  if (r.group !== group) { group = r.group; console.log(`\n  ${group}`); }
  if (r.pass) console.log(`    ok   ${r.name}`);
  else { fails++; console.log(`    FAIL ${r.name}: ${r.detail}`); }
}

console.log(`\n${results.length - fails} / ${results.length} passed\n`);
process.exit(fails ? 1 : 0);
