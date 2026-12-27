#!/usr/bin/env node
import { execSync } from 'child_process';
import fs from 'fs';

const PATTERNS = [
  { name: 'Telegram Bot Token', rx: /\b\d{8,10}:AA[A-Za-z0-9_-]{25,}\b/ },
  { name: 'Google API Key', rx: /\bAIzaSy[A-Za-z0-9_-]{30,}\b/ },
  { name: 'Apify API Token', rx: /\bapify_api_[A-Za-z0-9]{20,}\b/ }
];

const files = execSync('git ls-files', { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(f => f && /\.(js|mjs|cjs|json|html|css|md|yml|yaml|txt)$/i.test(f));

let leaks = 0;
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  const content = fs.readFileSync(file, 'utf8');
  for (const p of PATTERNS) {
    if (p.rx.test(content)) {
      console.error(`[SECRET LEAK DETECTED] ${p.name} found in ${file}`);
      leaks++;
    }
  }
}

if (leaks > 0) {
  console.error(`\nAborting: ${leaks} secret leak(s) detected in tracked files.`);
  process.exit(1);
}
console.log(`Secret scan passed: 0 leaked tokens across ${files.length} tracked files.`);
