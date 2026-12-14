// Every action a workflow uses is pinned to a full commit SHA, with its version in a
// comment: `uses: actions/checkout@<40 hex> # v4.2.2`. A tag like @v4 can be moved to
// other code by whoever controls the action's repository; a commit can't.
//
// Run:  npm run verify:workflows
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = '.github/workflows';
const bad = [];
let count = 0;
for (const f of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
  readFileSync(join(dir, f), 'utf8').split('\n').forEach((line, i) => {
    const m = /^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/.exec(line);
    if (!m || m[1].startsWith('./')) return;
    count++;
    if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(m[1]) || !/^\s+#\s*v\d+(\.\d+){0,2}\s*$/.test(m[2])) {
      bad.push(`${f}:${i + 1}: ${line.trim()}`);
    }
  });
}
if (bad.length) {
  console.error('Pin each action to a full commit SHA with its version in a comment:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log(`verify:workflows: ${count} actions, each pinned to a commit`);
