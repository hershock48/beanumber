/**
 * This repository is public. No personal email address belongs in it:
 * not in code, not in a test, not in a doc. Lists of real people live
 * in the database.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const FOLDERS = ['src', 'tests', 'docs', 'drizzle', 'scripts', 'public', 'mobile', '.github'];
const SKIP = new Set(['node_modules', '.next', '.expo', 'dist', 'build', 'ios', 'android', '.git']);
const TEXT = /\.(ts|tsx|js|jsx|cjs|mjs|json|md|sql|html|css|txt|yml|yaml|csv)$/;
const PERSONAL =
  /[A-Za-z0-9._%+-]+@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|protonmail|proton|comcast|att|sbcglobal|verizon)\.[a-z]{2,}(\.[a-z]{2,})?/gi;

function walk(dir: string, found: string[]) {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, found);
    } else if (TEXT.test(entry.name) && !/package-lock\.json$/.test(entry.name)) {
      const text = fs.readFileSync(full, 'utf8');
      const hits = text.match(PERSONAL);
      if (hits) found.push(`${path.relative(root, full).replace(/\\/g, '/')} (${hits.length})`);
    }
  }
}

test('no personal email address anywhere in the repository', () => {
  const found: string[] = [];
  for (const folder of FOLDERS) walk(path.join(root, folder), found);
  for (const file of ['CLAUDE.md', 'README.md']) {
    const full = path.join(root, file);
    if (fs.existsSync(full) && PERSONAL.test(fs.readFileSync(full, 'utf8'))) found.push(file);
  }
  assert.deepEqual(found, []);
});
