import { expect, it } from 'vitest';
import { renameFolderIn } from '../rename-folder';

it('changes the name wherever a note carries it, and leaves other notes alone', () => {
  const note = { primaryCollection: 'Ruth', secondaryCollections: ['Prayer', 'Hope'] };
  expect(renameFolderIn(note, 'ruth', 'Evenings')).toEqual({ primaryCollection: 'Evenings', secondaryCollections: ['Prayer', 'Hope'] });
  expect(renameFolderIn(note, 'Hope', 'Hoping')).toEqual({ primaryCollection: 'Ruth', secondaryCollections: ['Prayer', 'Hoping'] });
  expect(renameFolderIn(note, 'Romans', 'x')).toBeNull();
  expect(renameFolderIn({ primaryCollection: null, secondaryCollections: [] }, 'Ruth', 'x')).toBeNull();
});
