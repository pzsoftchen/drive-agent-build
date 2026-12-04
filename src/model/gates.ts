import { z } from 'zod';

export const GATE_MODES = ['required', 'check', 'advisory', 'off'] as const;
export type GateMode = (typeof GATE_MODES)[number];

export const GATE_COMMAND_NAMES = ['test', 'typecheck', 'lint', 'build'] as const;
export type GateCommandName = (typeof GATE_COMMAND_NAMES)[number];

export const GATE_CHANGE_CHECKS = ['tests', 'docs', 'notes'] as const;
export type GateChangeCheck = (typeof GATE_CHANGE_CHECKS)[number];

export interface AuthoredGateChangeConfig {
  mode: GateMode;
  checks?: GateChangeCheck[];
  base?: string;
  paths?: Partial<Record<GateChangeCheck | 'code', string[]>>;
  ignore?: string[];
}

export interface XcodeBuildConfig {
  project?: string;
  workspace?: string;
  scheme: string;
  destination: string;
  configuration?: string;
}

export interface GateCommandConfig {
  command?: string | string[] | null;
  xcodebuild?: XcodeBuildConfig;
  mode: GateMode;
  needs?: string;
  timeoutMs?: number;
}

export interface GateConfig {
  version: 1;
  gates: {
    source: { mode: 'required' };
    code: { commands: Partial<Record<GateCommandName, GateCommandConfig>> };
    docs: { mode: GateMode; command?: string };
    change?: AuthoredGateChangeConfig;
  };
}

export const GateModeSchema = z.enum(GATE_MODES);

const NonBlankStringSchema = z.string().refine(
  (value) => value.trim().length > 0,
  { message: 'must not be blank' },
);

const RunnableCommandSchema = z.string().min(1).refine(
  (value) => value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .some((line) => !line.startsWith('#')),
  { message: 'command must contain an executable line, not only comments or whitespace' },
);

export const XcodeBuildConfigSchema = z
  .object({
    project: NonBlankStringSchema.optional(),
    workspace: NonBlankStringSchema.optional(),
    scheme: NonBlankStringSchema,
    destination: NonBlankStringSchema,
    configuration: NonBlankStringSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasProject = value.project !== undefined;
    const hasWorkspace = value.workspace !== undefined;
    if (hasProject === hasWorkspace) {
      ctx.addIssue({
        code: 'custom',
        path: ['project'],
        message: 'exactly one of project or workspace is required',
      });
    }
  });

export const GateCommandConfigSchema = z
  .object({
    command: RunnableCommandSchema.or(z.array(RunnableCommandSchema).min(1)).nullable().optional(),
    xcodebuild: XcodeBuildConfigSchema.optional(),
    mode: GateModeSchema,
    needs: z.string().min(1).optional(),
    timeoutMs: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasCommand = value.command !== undefined;
    const hasXcodebuild = value.xcodebuild !== undefined;
    if (hasCommand === hasXcodebuild) {
      ctx.addIssue({
        code: 'custom',
        path: hasCommand ? ['xcodebuild'] : ['command'],
        message: 'exactly one of command or xcodebuild is required',
      });
    }
  });

/**
 * Command names are a closed set, so an object with optional keys rejects
 * unknown names with a strict-object error instead of accepting arbitrary keys.
 */
export const GateCommandsSchema = z
  .object({
    test: GateCommandConfigSchema.optional(),
    typecheck: GateCommandConfigSchema.optional(),
    lint: GateCommandConfigSchema.optional(),
    build: GateCommandConfigSchema.optional(),
  })
  .strict();

const ChangePathListSchema = z.array(NonBlankStringSchema).min(1);

export const GateChangeCheckSchema = z.enum(GATE_CHANGE_CHECKS);

export const GateChangePathsSchema = z
  .object({
    code: ChangePathListSchema.optional(),
    tests: ChangePathListSchema.optional(),
    docs: ChangePathListSchema.optional(),
    notes: ChangePathListSchema.optional(),
  })
  .strict();

/**
 * The optional change gate. Defaults are resolved here so consumers receive a
 * complete config: tests and docs are checked against `origin/main` while
 * notes stay opt-in. Only `mode: off` may disable every check.
 */
export const GateChangeConfigSchema = z
  .object({
    mode: GateModeSchema,
    checks: z.array(GateChangeCheckSchema)
      .default((): GateChangeCheck[] => ['tests', 'docs']),
    base: NonBlankStringSchema.default('origin/main'),
    paths: GateChangePathsSchema.optional(),
    ignore: ChangePathListSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode !== 'off' && value.checks.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['checks'],
        message: 'must contain at least one change check unless mode is off',
      });
    }
  });

export const GateConfigSchema = z
  .object({
    version: z.literal(1),
    gates: z
      .object({
        source: z
          .object({ mode: z.literal('required') })
          .strict(),
        code: z
          .object({ commands: GateCommandsSchema })
          .strict(),
        docs: z
          .object({
            mode: GateModeSchema,
            command: RunnableCommandSchema.optional(),
          })
          .strict(),
        change: GateChangeConfigSchema.optional(),
      })
      .strict(),
  })
  .strict();
