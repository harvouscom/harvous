/**
 * The folders a person made, and the pages in them, for the Harvous 4 shelf.
 *
 * Harvous files every note by itself: one main folder and up to three more, picked from what the note
 * says. Those are topics, and a few dozen notes make a few dozen of them. A folder is a notebook only
 * when someone chose it: they named it, they made it, or they filed a note in it by hand.
 */
import chapterSubjectsData from '@/data/chapter-subjects.json';
import { BIBLE_STUDY_KEYWORDS, DEUTEROCANON_BOOK_KEYWORDS, SCRIPTURE_BOOK_KEYWORDS } from '@/utils/bible-study-keywords';
import { normalizeFolderKey, noteFolderMembershipLabels } from '@/utils/note-folder-display';
import { SUBJECT_VOCABULARY } from '@/utils/subject-vocabulary';
import { isReservedPrototypeFolderLabel } from './prototype-empty-folder-labels';

export type FiledNote = {
  id: string;
  primaryCollection: string | null;
  secondaryCollections: string[];
  /** Someone chose where this note goes, or locked it there. */
  chosen: boolean;
  at: string | null;
};

export type OwnFolder = { name: string; noteIds: string[]; updatedAt: string | null };

let automatic: Set<string> | null = null;
/** Every name Harvous can give a folder by itself. */
export function isAutomaticFolderName(name: string): boolean {
  automatic ??= new Set(
    [
      ...[...BIBLE_STUDY_KEYWORDS, ...SCRIPTURE_BOOK_KEYWORDS, ...DEUTEROCANON_BOOK_KEYWORDS].map((k) => k.name),
      ...SUBJECT_VOCABULARY.map((s) => s.name),
      ...Object.values(chapterSubjectsData as Record<string, Record<string, string[]>>).flatMap((chapters) =>
        Object.values(chapters).flat(),
      ),
    ].map(normalizeFolderKey),
  );
  return automatic.has(normalizeFolderKey(name));
}

/** `made` is the list of folders someone created by name. Newest writing first. */
export function ownFolders(notes: FiledNote[], made: string[]): OwnFolder[] {
  const folders = new Map<string, OwnFolder & { own: boolean }>();
  for (const name of made) {
    if (isReservedPrototypeFolderLabel(name)) continue;
    folders.set(normalizeFolderKey(name), { name: name.trim(), noteIds: [], updatedAt: null, own: true });
  }
  const newestFirst = [...notes].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  for (const note of newestFirst) {
    const main = normalizeFolderKey(note.primaryCollection);
    for (const name of noteFolderMembershipLabels(note)) {
      if (isReservedPrototypeFolderLabel(name)) continue;
      const key = normalizeFolderKey(name);
      const folder = folders.get(key) ?? { name, noteIds: [], updatedAt: null, own: false };
      folders.set(key, folder);
      if (!folder.noteIds.includes(note.id)) folder.noteIds.push(note.id);
      folder.updatedAt ??= note.at;
      folder.own ||= (note.chosen && key === main) || !isAutomaticFolderName(name);
    }
  }
  return [...folders.values()]
    .filter((folder) => folder.own)
    .map(({ own: _own, ...folder }) => folder)
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.name.localeCompare(b.name));
}
