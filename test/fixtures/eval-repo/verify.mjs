import { readFileSync } from 'node:fs';

const task = process.argv[2];
const file = `src/${task}.txt`;
const value = readFileSync(file, 'utf8').trim();
if (value !== task) {
  console.error(`unexpected ${file}: ${value}`);
  process.exit(1);
}
