#!/usr/bin/env node
/**
 * Local syntax verification for Apps Script (.gs), HTML inline <script>, and JSON config files.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
let errors = 0;

function checkFileSyntax(filePath, code, label) {
  try {
    new vm.Script(code, { filename: label || filePath });
    console.log(`OK   ${path.relative(root, filePath)}`);
  } catch (err) {
    errors++;
    console.error(`FAIL ${path.relative(root, filePath)}: ${err.message}`);
  }
}

function walkDir(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkDir(full, ext));
    else if (entry.name.endsWith(ext)) results.push(full);
  }
  return results;
}

for (const gsFile of walkDir(path.join(root, 'app'), '.gs')) {
  checkFileSyntax(gsFile, fs.readFileSync(gsFile, 'utf8'));
}

for (const bridgeFile of walkDir(path.join(root, 'apps-script'), '.gs')) {
  checkFileSyntax(bridgeFile, fs.readFileSync(bridgeFile, 'utf8'));
}

for (const htmlFile of walkDir(path.join(root, 'apps-script'), '.html')) {
  const html = fs.readFileSync(htmlFile, 'utf8');
  const scriptRegex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let idx = 0;
  while ((match = scriptRegex.exec(html)) !== null) {
    idx++;
    checkFileSyntax(htmlFile, match[1], `${path.relative(root, htmlFile)}#<script:${idx}>`);
  }
  if (idx === 0) {
    console.log(`OK   ${path.relative(root, htmlFile)} (no inline script)`);
  }
}

const jsonFiles = [
  path.join(root, 'appsscript.json'),
  path.join(root, 'package.json'),
  path.join(root, '.clasp.example.json'),
  ...walkDir(path.join(root, 'config'), '.json')
];

for (const jf of jsonFiles) {
  if (!fs.existsSync(jf)) continue;
  try {
    JSON.parse(fs.readFileSync(jf, 'utf8'));
    console.log(`OK   ${path.relative(root, jf)}`);
  } catch (err) {
    errors++;
    console.error(`FAIL ${path.relative(root, jf)}: ${err.message}`);
  }
}

if (errors > 0) {
  console.error(`\nSyntax validation failed with ${errors} error(s).`);
  process.exit(1);
}
console.log('\nAll syntax checks passed.');
