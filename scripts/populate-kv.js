#!/usr/bin/env node
/**
 * Script to populate Cloudflare KV with quotes from TSV file
 * Run with: npm run populate-kv
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { execFileSync } from 'child_process';

const tsvPath = resolve('./bash_irc_quotes/3.tsv');
const tsvData = readFileSync(tsvPath, 'utf-8');
const rows = tsvData.trim().split('\n').slice(1);
const quoteCount = rows.length;

console.log('Uploading quotes to Cloudflare KV...');
console.log(`TSV path: ${tsvPath}`);
console.log(`TSV size: ${Buffer.byteLength(tsvData, 'utf-8')} bytes`);
console.log(`Detected ${quoteCount} quote rows in the TSV file.`);

const tempDir = resolve('./scripts/.kvtmp');
mkdirSync(tempDir, { recursive: true });
const valuePath = resolve(tempDir, 'quote-value.txt');
const idsPath = resolve(tempDir, 'quote-ids.txt');

const binding = 'QUOTES';
const ids = [];
const wranglerBin = resolve(process.platform === 'win32'
  ? './node_modules/.bin/wrangler.cmd'
  : './node_modules/.bin/wrangler');

function runWranglerCommand(args) {
  const quoted = args.map(a => a.includes(' ') ? `"${a}"` : a);
  execFileSync(`"${wranglerBin}"`, quoted, { stdio: 'inherit', shell: true });
}

for (let index = 0; index < rows.length; index++) {
  const line = rows[index];
  const parts = line.split('\t');
  if (parts.length < 3) {
    console.warn(`Skipping malformed TSV row ${index + 1}`);
    continue;
  }

  const id = parts[0].trim();
  const score = parts[1].trim();
  const rawText = parts[2].replace(/\\n/g, '\n').trim();
  const formattedValue = `Quote #${id} (score ${score})\n\n${rawText}`;

  writeFileSync(valuePath, formattedValue, 'utf8');

  const commandArgs = ['kv', 'key', 'put', id, '--binding', binding, '--path', valuePath, '--remote'];
  try {
    runWranglerCommand(commandArgs);
  } catch (error) {
    console.error(`Failed to upload quote ${id} at row ${index + 1}`);
    console.error(error.message || error);
    process.exit(1);
  }

  ids.push(id);

  if ((index + 1) % 500 === 0 || index + 1 === rows.length) {
    console.log(`Uploaded ${index + 1}/${rows.length} quotes...`);
  }
}

console.log('Writing quote IDs index to quote_ids...');
writeFileSync(idsPath, ids.join('\n'), 'utf8');
const quoteIdsArgs = ['kv', 'key', 'put', 'quote_ids', '--binding', binding, '--path', idsPath, '--remote'];
try {
  runWranglerCommand(quoteIdsArgs);
} catch (error) {
  console.error('Failed to write quote_ids key');
  console.error(error.message || error);
  process.exit(1);
}

rmSync(tempDir, { recursive: true, force: true });
console.log(`✓ Successfully populated KV namespace with ${ids.length} quotes.`);
