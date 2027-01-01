/** Putting a page in a notebook of your own and taking it out. The page itself is never copied or deleted. */
import { computeNoteFolderRemovalPatch, noteInNamedFolderBucket } from '@/utils/folder-bulk-actions';

export type Filed = {
  primaryCollection?: string | null;
  secondaryCollections?: string[];
  collectionUserOverride?: boolean;
};
export type Filing = {
  primaryCollection: string | null;
  secondaryCollections: string[];
  collectionUserOverride: true;
};

/**
 * The first notebook someone picks becomes the page's main folder, ahead of the one Harvous guessed.
 * Adding it behind the guess would say they had chosen the guess as well.
 */
export function putIn(page: Filed, name: string): Filing | null {
  const notebook = name.trim();
  if (!notebook || (page.collectionUserOverride && noteInNamedFolderBucket(page, notebook))) return null;
  const main = page.primaryCollection?.trim() || null;
  const rest = (page.secondaryCollections ?? []).filter((label) => label.toLowerCase() !== notebook.toLowerCase());
  if (main && page.collectionUserOverride) {
    return { primaryCollection: main, secondaryCollections: [...rest, notebook], collectionUserOverride: true };
  }
  const guessed = main && main.toLowerCase() !== notebook.toLowerCase() ? [main] : [];
  return { primaryCollection: notebook, secondaryCollections: [...guessed, ...rest], collectionUserOverride: true };
}

/** It stays chosen even when nothing is left, or the next edit would file it right back. */
export function takeOut(page: Filed, name: string): Filing | null {
  const patch = computeNoteFolderRemovalPatch(
    { ...page, primaryCollection: page.primaryCollection ?? null, secondaryCollections: page.secondaryCollections ?? [] },
    name,
  );
  return patch && {
    primaryCollection: patch.primaryCollection,
    secondaryCollections: patch.secondaryCollections,
    collectionUserOverride: true,
  };
}
