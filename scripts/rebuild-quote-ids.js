#!/usr/bin/env node
import { execSync } from 'child_process';
import { existsSync, writeFileSync, rmSync } from 'fs';
import { resolve } from 'path';

const wranglerPath = resolve(process.platform === 'win32'
  ? './node_modules/.bin/wrangler.cmd'
  : './node_modules/.bin/wrangler');

function quoteArg(arg) {
  return arg.includes(' ') ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function runWrangler(args) {
  const command = `"${wranglerPath}" ${args.map(quoteArg).join(' ')}`;
  return execSync(command, { encoding: 'utf8', shell: true });
}

try {
  console.log('Listing QUOTES KV keys...');
  const output = runWrangler(['kv', 'key', 'list', '--binding', 'QUOTES', '--remote']);
  const keys = JSON.parse(output);
  const ids = keys
    .map(entry => entry.name)
    .filter(key => key !== 'quote_ids');

  if (ids.length === 0) {
    console.error('No quote keys found in the QUOTES namespace.');
    process.exit(1);
  }

  console.log(`Found ${ids.length} quote keys.`);
  const idsValue = ids.join('\n');

  const tmpPath = resolve('./scripts/.quote-ids.tmp');
  writeFileSync(tmpPath, idsValue, 'utf8');
  runWrangler(['kv', 'key', 'put', 'quote_ids', '--binding', 'QUOTES', '--path', tmpPath, '--remote']);
  rmSync(tmpPath, { force: true });

  console.log('quote_ids rebuilt successfully.');
} catch (error) {
  console.error('Failed to rebuild quote_ids:', error instanceof Error ? error.message : error);
  process.exit(1);
}
