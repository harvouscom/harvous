/** One note's folders with one of them under a new name, or null when the note is not in it. */
import { normalizeFolderKey } from '@/utils/note-folder-display';

type Filed = { primaryCollection: string | null; secondaryCollections: string[] };

export function renameFolderIn(note: Filed, from: string, to: string): Filed | null {
  const key = normalizeFolderKey(from);
  const swap = (name: string) => (normalizeFolderKey(name) === key ? to : name);
  const main = note.primaryCollection;
  const held = main !== null && normalizeFolderKey(main) === key;
  if (!held && !note.secondaryCollections.some((name) => normalizeFolderKey(name) === key)) return null;
  return {
    primaryCollection: main === null ? null : swap(main),
    secondaryCollections: note.secondaryCollections.map(swap),
  };
}
