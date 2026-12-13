/**
 * What Wefty can move to the Trash, shared by the main process (which does it) and the renderer
 * (which offers it and counts it), so the two can't disagree. No Node imports: the renderer bundles
 * this file.
 */
import type { LibraryItem } from "./types.js";

/** Database-backed memories use virtual paths like `codex-memory:<id>` (a drive letter like `C:` doesn't match). */
export function isVirtualPath(target: string): boolean {
  return /^[a-z][a-z-]+:/i.test(target);
}

/** Whether Wefty can move an item to the Trash (the library says why not, for sessions). */
export function canTrash(item: LibraryItem): boolean {
  if (item.kind === "memory") return item.editable && !isVirtualPath(item.path);
  return !item.trashBlocked;
}
