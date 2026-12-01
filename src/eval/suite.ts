import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { ConfigError } from '../core/errors.ts';
import { lstatOrNull, readTextFile } from '../core/fs-atomic.ts';
import { assertRelativePath } from '../core/paths.ts';

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DEFAULT_TIMEOUT_MS = 1_800_000;

const SetupCommandSchema = z.object({
  name: z.string().min(1),
  command: z.string().refine((value) => value.trim().length > 0, {
    message: 'must not be blank',
  }),
}).strict();

const VerifyCommandSchema = z.object({
  name: z.string().min(1),
  command: z.string().refine((value) => value.trim().length > 0, {
    message: 'must not be blank',
  }),
  depth: z.enum(['automated', 'manual', 'review']),
}).strict();

export const FEATURE_EVIDENCE_TYPES = [
  'tests', 'runtime', 'docs', 'notes', 'review', 'property', 'formal',
] as const;

const FeatureMapSchema = z.object({
  feature: z.string().min(1),
  userPath: z.string().refine((value) => value.trim().length > 0, {
    message: 'must not be blank',
  }),
  paths: z.array(z.string().min(1)).min(1),
  verify: z.array(z.string().min(1)).min(1),
  evidence: z.array(z.enum([...FEATURE_EVIDENCE_TYPES])).min(1),
}).strict();

const TaskSchema = z.object({
  id: z.string().regex(KEBAB_CASE),
  title: z.string().min(1),
  prompt: z.string().min(1),
  base: z.string().min(1),
  setup: z.array(SetupCommandSchema).optional().default([]),
  featureMap: z.array(FeatureMapSchema).min(1),
  scope: z.object({
    allowed: z.array(z.string().min(1)),
    protected: z.array(z.string().min(1)),
  }).strict(),
  verify: z.array(VerifyCommandSchema).min(1),
  timeoutMs: z.number().int().positive().optional().default(DEFAULT_TIMEOUT_MS),
}).strict().superRefine((task, ctx) => {
  const verifyNames = new Set<string>();
  for (const verify of task.verify) {
    if (verifyNames.has(verify.name)) {
      ctx.addIssue({
        code: 'custom',
        path: ['verify'],
        message: `duplicate verify name: ${verify.name}`,
      });
    }
    verifyNames.add(verify.name);
  }
  const featureNames = new Set<string>();
  for (const [index, feature] of task.featureMap.entries()) {
    if (featureNames.has(feature.feature)) {
      ctx.addIssue({
        code: 'custom',
        path: ['featureMap', index, 'feature'],
        message: `duplicate feature name: ${feature.feature}`,
      });
    }
    featureNames.add(feature.feature);
    for (const name of feature.verify) {
      if (!verifyNames.has(name)) {
        ctx.addIssue({
          code: 'custom',
          path: ['featureMap', index, 'verify'],
          message: `unknown verify reference: ${name}`,
        });
      }
    }
  }
  try {
    assertRelativePath(task.prompt, 'task prompt');
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      path: ['prompt'],
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

const HarnessSchema = z.object({
  command: z.string().refine((value) => value.trim().length > 0, {
    message: 'must not be blank',
  }),
  entrypoint: z.string().min(1).optional(),
}).strict();

const SuiteSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(KEBAB_CASE),
  harness: HarnessSchema,
  tasks: z.array(TaskSchema).min(1),
}).strict().superRefine((suite, ctx) => {
  if (suite.harness.entrypoint !== undefined) {
    try {
      assertRelativePath(suite.harness.entrypoint, 'harness entrypoint');
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        path: ['harness', 'entrypoint'],
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const ids = new Set<string>();
  for (const task of suite.tasks) {
    if (ids.has(task.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['tasks'],
        message: `duplicate task id: ${task.id}`,
      });
    }
    ids.add(task.id);
  }
});

export type SetupCommand = z.infer<typeof SetupCommandSchema>;
export type VerifyCommand = z.infer<typeof VerifyCommandSchema>;
export type FeatureMapEntry = z.infer<typeof FeatureMapSchema>;
export type TaskSpec = z.infer<typeof TaskSchema>;
export type TaskSuite = z.infer<typeof SuiteSchema>;

export interface FeatureReport {
  feature: string;
  userPath: string;
  paths: string[];
  verify: string[];
  evidence: FeatureMapEntry['evidence'];
  coverage: 'covered' | 'partial' | 'missing' | 'unknown';
}

function invalidSuite(file: string, message: string, details?: unknown): ConfigError {
  return new ConfigError(`invalid eval suite: ${message}`, 'eval.suite-invalid', {
    ...(details === undefined ? {} : { details }),
    hint: 'Fix evals/suites/<id>.yaml before running dab run or dab eval.',
  });
}

export function taskSuiteRelativePath(id: string): string {
  if (!KEBAB_CASE.test(id)) {
    throw new ConfigError(
      `invalid eval suite id: ${id}`,
      'eval.suite-path',
      { hint: 'Use a kebab-case suite id without path separators.' },
    );
  }
  return `evals/suites/${id}.yaml`;
}

export function parseTaskSuite(text: string, id: string, source: string): TaskSuite {
  if (!KEBAB_CASE.test(id)) {
    throw new ConfigError(
      `invalid eval suite id: ${id}`,
      'eval.suite-path',
      { hint: 'Use a kebab-case suite id without path separators.' },
    );
  }
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    throw invalidSuite(
      source,
      error instanceof Error ? error.message : String(error),
    );
  }
  if (raw === null || typeof raw !== 'object') {
    throw invalidSuite(source, 'suite must be an object');
  }
  const validated = SuiteSchema.safeParse(raw);
  if (!validated.success) {
    throw invalidSuite(source, validated.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; '), validated.error.issues);
  }
  if (validated.data.id !== id) {
    throw invalidSuite(source, `suite id ${validated.data.id} does not match ${id}`);
  }
  return validated.data;
}

/**
 * Load one authored eval suite from evals/suites/<id>.yaml. The suite is
 * read-only here; execution later requires the suite and prompt at the task
 * base, which run-record verifies separately.
 */
export async function loadTaskSuite(root: string, id: string): Promise<TaskSuite> {
  const relative = taskSuiteRelativePath(id);
  const file = join(root, relative);
  if ((await lstatOrNull(file)) === null) {
    throw new ConfigError(
      `eval suite not found: ${relative}`,
      'eval.suite-missing',
      { hint: 'Create an authored eval suite before running dab run or dab eval.' },
    );
  }
  return parseTaskSuite(await readTextFile(file), id, file);
}
