// Usage: node scripts/set-version.mjs v1.2.3  — syncs version everywhere.
import { readFileSync, writeFileSync } from 'node:fs';
const v = (process.argv[2] || '').replace(/^v/, '');
if (!/^\d+\.\d+\.\d+$/.test(v)) { console.error('bad version', v); process.exit(1); }
const pkg = JSON.parse(readFileSync('package.json', 'utf8')); pkg.version = v;
writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
for (const f of ['src-tauri/Cargo.toml', 'installer/src-tauri/Cargo.toml', 'engine/Cargo.toml']) {
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^version = ".*"/m, `version = "${v}"`));
}
console.log('version ->', v);
