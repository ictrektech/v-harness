import { readFileSync, writeFileSync } from 'node:fs';

const bundle = process.argv[2];
const source = readFileSync(bundle, 'utf8');
// DSH-IM 5.10.0 uses a string key that Cordis treats as an undeclared service.
// The symbol preserves the per-Host scope shared by channel child contexts.
const rootAccess = /\b([A-Za-z_$][\w$]*)(\?\.|\.)root\?\?\1\b/g;
let replaced = 0;
const patched = source.replace(rootAccess, (_match, context, access) => {
  replaced += 1;
  const optional = access === '?.' ? '?.' : '';
  return `${context}${optional}[Symbol.for('cordis.root')]??${context}`;
});
if (replaced !== 5) {
  throw new Error(`DSH-IM: expected 5 Cordis root accesses, found ${replaced}. Recheck the compatibility patch.`);
}
writeFileSync(bundle, patched);
