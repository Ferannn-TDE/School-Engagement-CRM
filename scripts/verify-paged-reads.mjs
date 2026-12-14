// Every database read that can return many rows is paged (audit A11). PostgREST returns
// at most 1,000 rows per request, so an unpaged read silently drops the rest once a table
// grows past that. A read passes when its query is ranged (.range, inside collectPages or
// fetchAllRows), asks for one row (.single, .maybeSingle, .limit(1)) or only a count
// (head: true). Writes (.insert/.update/.upsert with .select) are not reads.
//
// Run:  npm run verify:paged-reads
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

const OK = [/\.range\(/, /\.single\(\)/, /\.maybeSingle\(\)/, /\.limit\(1\)/, /head:\s*true/, /\.(insert|update|upsert)\(/];
const bad = [];
for (const f of files('src')) {
  const text = readFileSync(f, 'utf8');
  const re = /\.from\(\s*[^()]+\)/g;
  let m;
  while ((m = re.exec(text))) {
    const end = text.indexOf(';', m.index);
    const chain = text.slice(m.index, end < 0 ? undefined : end);
    if (!/\.select\(/.test(chain)) continue;
    if (OK.some((r) => r.test(chain))) continue;
    const line = text.slice(0, m.index).split('\n').length;
    bad.push(`${f}:${line}: ${chain.replace(/\s+/g, ' ').slice(0, 110)}`);
  }
}
if (bad.length) {
  console.error(`Unpaged reads (page them with collectPages or fetchAllRows, ordered by a unique key):\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log('verify:paged-reads: every multi-row read is paged');
