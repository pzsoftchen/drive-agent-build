import type { Diagnostic } from '../core/diagnostics.ts';
import { verifyActiveNotes } from '../model/agent-notes.ts';
import { verifyArchivedNotes } from '../model/agent-notes-archive.ts';

/**
 * Validate project Agent Notes through the shared model and archive verifier.
 * Archived files are frozen and verified against archived/manifest.json rather
 * than silently skipped.
 */
export async function verifyProjectNotes(root: string): Promise<Diagnostic[]> {
  return [
    ...await verifyActiveNotes(root),
    ...await verifyArchivedNotes(root),
  ];
}
