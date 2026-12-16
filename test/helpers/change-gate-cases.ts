import type {
  AuthoredGateChangeConfig,
  GateChangeCheck,
  GateMode,
} from '../../src/model/gates.ts';

/**
 * Shared classification matrix consumed by the core change-gate tests and by
 * the generated-runner tests. The runner cannot import DAB, so both sides are
 * checked against the same expected paths and findings to catch drift.
 */
export interface ChangeGateFixtureCase {
  name: string;
  changed: string[];
  change: AuthoredGateChangeConfig;
  expected: {
    code: string[];
    tests: string[];
    docs: string[];
    notes: string[];
    ignored: string[];
    other: string[];
    missing: GateChangeCheck[];
  };
}

const NO_CHANGES: {
  code: string[];
  tests: string[];
  docs: string[];
  notes: string[];
  ignored: string[];
  other: string[];
  missing: GateChangeCheck[];
} = {
  code: [],
  tests: [],
  docs: [],
  notes: [],
  ignored: [],
  other: [],
  missing: [],
};

export const CHANGE_GATE_FIXTURE_CASES: readonly ChangeGateFixtureCase[] = [
  {
    name: 'code only misses tests and docs',
    changed: ['src/app.ts'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      code: ['src/app.ts'],
      missing: ['tests', 'docs'],
    },
  },
  {
    name: 'code with tests still misses docs',
    changed: ['src/app.ts', 'test/app.test.ts'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      code: ['src/app.ts'],
      tests: ['test/app.test.ts'],
      missing: ['docs'],
    },
  },
  {
    name: 'code with tests and docs passes',
    changed: ['src/app.ts', 'test/app.test.ts', 'docs/app.md'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      code: ['src/app.ts'],
      tests: ['test/app.test.ts'],
      docs: ['docs/app.md'],
    },
  },
  {
    name: 'test paths win over code',
    changed: ['src/app.test.ts', 'src/test/helpers.ts'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      tests: ['src/app.test.ts', 'src/test/helpers.ts'],
    },
  },
  {
    name: 'docs only is not a code change',
    changed: ['docs/guide.md', 'README.md', 'CHANGELOG.md', 'AGENTS.md'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      docs: ['docs/guide.md', 'README.md', 'CHANGELOG.md', 'AGENTS.md'],
    },
  },
  {
    name: 'nested dotfiles and gitkeep paths are classified',
    changed: [
      '.agents/notes/implemented/architecture/.gitkeep',
      '.agents/agents/.gitkeep',
      '.agents/rules/.gitkeep',
    ],
    change: {
      mode: 'advisory',
      base: 'main',
      checks: ['notes'],
      paths: { code: ['.agents/**'] },
    },
    expected: {
      ...NO_CHANGES,
      notes: ['.agents/notes/implemented/architecture/.gitkeep'],
      code: ['.agents/agents/.gitkeep', '.agents/rules/.gitkeep'],
    },
  },
  {
    name: 'Agent Notes guides win over generic docs globs',
    changed: [
      'src/app.ts',
      '.agents/notes/README.md',
      '.agents/notes/README.zh.md',
      '.agents/notes/AGENTS.md',
      '.agents/notes/implemented/AGENTS.md',
      '.agents/notes/proposed/AGENTS.md',
      '.agents/notes/archived/AGENTS.md',
      'docs/guide.md',
      'README.md',
    ],
    change: { mode: 'advisory', base: 'main', checks: ['notes'] },
    expected: {
      ...NO_CHANGES,
      code: ['src/app.ts'],
      notes: [
        '.agents/notes/README.md',
        '.agents/notes/README.zh.md',
        '.agents/notes/AGENTS.md',
        '.agents/notes/implemented/AGENTS.md',
        '.agents/notes/proposed/AGENTS.md',
        '.agents/notes/archived/AGENTS.md',
      ],
      docs: ['docs/guide.md', 'README.md'],
    },
  },
  {
    name: 'notes win over code under a broad code glob',
    changed: ['.agents/notes/decision.md', '.agents/rules/testing.md'],
    change: {
      mode: 'advisory',
      base: 'main',
      checks: ['notes'],
      paths: { code: ['.agents/**'] },
    },
    expected: {
      ...NO_CHANGES,
      notes: ['.agents/notes/decision.md'],
      code: ['.agents/rules/testing.md'],
    },
  },
  {
    name: 'explicit ignore replaces default ignores',
    changed: ['backend/app.ts', 'backend/vendor/lib.ts', 'dist/out.js'],
    change: {
      mode: 'advisory',
      base: 'main',
      checks: ['tests'],
      paths: { code: ['backend/**'] },
      ignore: ['backend/vendor/**'],
    },
    expected: {
      ...NO_CHANGES,
      code: ['backend/app.ts'],
      ignored: ['backend/vendor/lib.ts'],
      other: ['dist/out.js'],
      missing: ['tests'],
    },
  },
  {
    name: 'custom tests paths override field by field',
    changed: ['src/app.ts', 'spec/app.spec.ts'],
    change: {
      mode: 'advisory',
      base: 'main',
      checks: ['tests'],
      paths: { tests: ['spec/**'] },
    },
    expected: {
      ...NO_CHANGES,
      code: ['src/app.ts'],
      tests: ['spec/app.spec.ts'],
    },
  },
  {
    name: 'generated-only changes are ignored',
    changed: [
      '.claude/settings.json',
      'dist/app.js',
      'build/out.js',
      'node_modules/pkg/index.js',
      '.agents/skills/dab-feature/SKILL.md',
      'pnpm-lock.yaml',
    ],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      ignored: [
        '.claude/settings.json',
        'dist/app.js',
        'build/out.js',
        'node_modules/pkg/index.js',
        'pnpm-lock.yaml',
      ],
      other: ['.agents/skills/dab-feature/SKILL.md'],
    },
  },
  {
    name: 'nested code only still misses tests and docs',
    changed: ['packages/foo/src/index.ts'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      code: ['packages/foo/src/index.ts'],
      missing: ['tests', 'docs'],
    },
  },
  {
    name: 'nested code with nested tests and docs passes',
    changed: [
      'packages/foo/src/index.ts',
      'packages/foo/test/setup.ts',
      'packages/foo/docs/guide.md',
    ],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      code: ['packages/foo/src/index.ts'],
      tests: ['packages/foo/test/setup.ts'],
      docs: ['packages/foo/docs/guide.md'],
    },
  },
  {
    name: 'nested docs-only is not a code change',
    changed: [
      'packages/foo/README.md',
      'packages/foo/CHANGELOG.md',
      'packages/foo/CONTRIBUTING.md',
      'packages/foo/AGENTS.md',
      'packages/foo/docs/guide.md',
      'src/docs/architecture.md',
    ],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      docs: [
        'packages/foo/README.md',
        'packages/foo/CHANGELOG.md',
        'packages/foo/CONTRIBUTING.md',
        'packages/foo/AGENTS.md',
        'packages/foo/docs/guide.md',
        'src/docs/architecture.md',
      ],
    },
  },
  {
    name: 'nested generated paths are ignored',
    changed: [
      'packages/foo/dist/out.js',
      'packages/foo/build/out.js',
      'apps/api/node_modules/pkg/index.js',
    ],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      ignored: [
        'packages/foo/dist/out.js',
        'packages/foo/build/out.js',
        'apps/api/node_modules/pkg/index.js',
      ],
    },
  },
  {
    name: 'nested test directories win over code globs',
    changed: [
      'app/src/androidTest/kotlin/FooTest.kt',
      'packages/foo/tests/app.ts',
      'packages/foo/__tests__/app.ts',
      'packages/foo/src/app.spec.ts',
    ],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      tests: [
        'app/src/androidTest/kotlin/FooTest.kt',
        'packages/foo/tests/app.ts',
        'packages/foo/__tests__/app.ts',
        'packages/foo/src/app.spec.ts',
      ],
    },
  },
  {
    name: 'custom tests paths keep the default ignore list',
    changed: [
      'spec/app.spec.ts',
      'packages/foo/test/setup.ts',
      'dist/out.js',
      'docs/guide.md',
    ],
    change: {
      mode: 'advisory',
      base: 'main',
      checks: ['tests'],
      paths: { tests: ['spec/**'] },
    },
    expected: {
      ...NO_CHANGES,
      code: ['packages/foo/test/setup.ts'],
      tests: ['spec/app.spec.ts'],
      docs: ['docs/guide.md'],
      ignored: ['dist/out.js'],
    },
  },
  {
    name: 'unicode code paths stay classified',
    changed: ['src/变更.ts'],
    change: { mode: 'advisory', base: 'main' },
    expected: {
      ...NO_CHANGES,
      code: ['src/变更.ts'],
      missing: ['tests', 'docs'],
    },
  },
];

/**
 * Aggregate status the runner reports for a fixture, after applying mode
 * severity. Unclassified paths are a warning/failure even without code
 * changes; a required miss fails.
 */
export function expectedChangeStatus(
  fixture: ChangeGateFixtureCase,
  mode: GateMode = fixture.change.mode,
): 'PASS' | 'WARN' | 'FAIL' {
  const hasProblem = fixture.expected.other.length > 0
    || (fixture.expected.code.length > 0 && fixture.expected.missing.length > 0);
  if (!hasProblem) {
    return 'PASS';
  }
  return mode === 'required' ? 'FAIL' : 'WARN';
}
