import type { Diagnostic } from '../core/diagnostics.ts';
import { verifyActiveNotes } from '../model/agent-notes.ts';
import { verifyArchivedNotes } from '../model/agent-notes-archive.ts';

/**
 * DAB's own documentation gate uses the shared active-note and archive
 * verifiers. Project detection calls the same shared implementation.
 */
export async function verifyAgentNotes(root: string): Promise<Diagnostic[]> {
  return [
    ...await verifyActiveNotes(root),
    ...await verifyArchivedNotes(root),
  ];
}
