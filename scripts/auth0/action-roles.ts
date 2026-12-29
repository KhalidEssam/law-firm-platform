import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { provisioningManifest } from '../../src/authorization/catalog/validate';

const path = join(__dirname, 'api-identity-claims.js');
const source = readFileSync(path, 'utf8');
const marker = /^  const allowed = new Set\(\[.*\]\);$/gm;
if (source.match(marker)?.length !== 1)
  throw new Error('Expected exactly one role set');
const human = provisioningManifest().roles.map((role) => role.name);
const updated = source.replace(
  marker,
  '  const allowed = new Set(' + JSON.stringify(human) + ');',
);
if (updated !== source) writeFileSync(path, updated);
