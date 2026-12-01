import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { families, matches } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const family = value => value.split(',')[0].replaceAll('\\', '').trim();
const fontconfig = (command, args) => execFileSync(command, args, { encoding: 'utf8', timeout: 60_000 });
const installed = [...new Set(fontconfig('fc-list', [':', 'family']).split(/\r?\n/).map(family).filter(Boolean))].sort();
assert.deepEqual(installed, families.slice().sort());
for (const [name, expected] of Object.entries(matches)) {
  assert.equal(family(fontconfig('fc-match', [name, 'family'])), expected, name);
}
console.log(`Font parity passed for ${families.length} families and ${Object.keys(matches).length} matches`);
