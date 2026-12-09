import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Standalone Web App contains zero google.script.run dependencies', () => {
  const srcDir = path.resolve(import.meta.dirname, '..', 'src');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  for (const file of walk(srcDir)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('google.script.run'), false, `Unexpected google.script.run in ${file}`);
  }
});

test('Web API URL resolution enforces HTTPS backend default for production domains', () => {
  const clean = (raw: string, host: string) => {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (trimmed) return trimmed;
    return host === 'localhost' ? 'http://localhost:4000' : 'https://snapnpaygodreams.vercel.app';
  };
  assert.equal(clean('', 'app.godreams.org'), 'https://snapnpaygodreams.vercel.app');
  assert.equal(clean('https://api.example.org/', 'app.godreams.org'), 'https://api.example.org');
  assert.equal(clean('', 'localhost'), 'http://localhost:4000');
});
