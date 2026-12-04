import { describe, expect, it } from 'vitest';
import {
  checkDabVersion,
  type DabVersionState,
} from '../../src/core/version-contract.ts';

function codes(state: DabVersionState): string[] {
  return checkDabVersion(state).map((diagnostic) => diagnostic.code);
}

describe('checkDabVersion', () => {
  it('passes when the running and generated versions match', () => {
    expect(codes({ current: '0.2.1', generated: '0.2.1' })).toEqual([]);
  });

  it('warns when the running DAB is older than the generated artifacts', () => {
    expect(checkDabVersion({ current: '0.2.0', generated: '0.2.1' })).toEqual([
      expect.objectContaining({
        code: 'dab.version-older',
        severity: 'warning',
        file: 'dab.yaml',
      }),
    ]);
  });

  it('warns when the running DAB is newer than the generated artifacts', () => {
    expect(checkDabVersion({ current: '0.2.2', generated: '0.2.1' })).toEqual([
      expect.objectContaining({
        code: 'dab.version-newer',
        severity: 'warning',
        hint: expect.stringContaining('dab normalize'),
      }),
    ]);
  });

  it('warns when the manifest has no generated version', () => {
    expect(codes({ current: '0.2.1' })).toEqual(['config.dab-version-missing']);
  });

  it('fails on an unparseable generated version', () => {
    expect(checkDabVersion({
      current: '0.2.1',
      generated: 'not-a-version',
    })).toEqual([
      expect.objectContaining({
        code: 'config.dab-version-invalid',
        severity: 'error',
      }),
    ]);
  });

  it('reports a conflict when manifest and snapshot versions disagree', () => {
    expect(checkDabVersion({
      current: '0.2.1',
      generated: '0.2.1',
      snapshot: '0.2.2',
    })).toEqual([
      expect.objectContaining({
        code: 'config.dab-version-conflict',
        severity: 'error',
        file: 'dab.yaml',
      }),
    ]);
  });

  it('compares against the snapshot when the manifest version is missing', () => {
    expect(codes({
      current: '0.2.0',
      snapshot: '0.2.1',
    })).toEqual([
      'config.dab-version-missing',
      'dab.version-older',
    ]);
  });
});
