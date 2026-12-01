import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';

const at = new Date().toISOString();
const base = {
  schemaVersion: 1,
  runId: process.env.DAB_RUN_ID,
  taskId: process.env.DAB_TASK_ID,
  at,
};
const events = process.env.DAB_EVENTS_FILE;
appendFileSync(events, `${JSON.stringify({
  ...base,
  event: 'attempt_start',
  attemptId: 'attempt-1',
  index: 0,
  model: 'reference',
  harness: 'reference',
})}\n`);
appendFileSync(events, `${JSON.stringify({
  ...base,
  event: 'budget',
  attemptId: 'attempt-1',
  phase: 'generation',
  durationMs: 100,
})}\n`);
appendFileSync(events, `${JSON.stringify({
  ...base,
  event: 'attempt_end',
  attemptId: 'attempt-1',
  status: 'passed',
})}\n`);
mkdirSync('src', { recursive: true });
writeFileSync(`src/${process.env.DAB_TASK_ID}.txt`, `${process.env.DAB_TASK_ID}\n`);
