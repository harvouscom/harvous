/** One notebook drawn three ways: standing (the cover), on its side (the spine) and small (in a list). */
import type { CSSProperties } from 'react';
import dove from '@fortawesome/fontawesome-free/svgs/solid/dove.svg?raw';
import heart from '@fortawesome/fontawesome-free/svgs/solid/heart.svg?raw';
import hourglass from '@fortawesome/fontawesome-free/svgs/solid/hourglass-half.svg?raw';
import church from '@fortawesome/fontawesome-free/svgs/solid/church.svg?raw';
import key from '@fortawesome/fontawesome-free/svgs/solid/key.svg?raw';
import scroll from '@fortawesome/fontawesome-free/svgs/solid/scroll.svg?raw';
import bread from '@fortawesome/fontawesome-free/svgs/solid/bread-slice.svg?raw';
import seedling from '@fortawesome/fontawesome-free/svgs/solid/seedling.svg?raw';
import star from '@fortawesome/fontawesome-free/svgs/solid/star.svg?raw';
import tree from '@fortawesome/fontawesome-free/svgs/solid/tree.svg?raw';
import flame from '@fortawesome/fontawesome-free/svgs/solid/fire.svg?raw';
import sailboat from '@fortawesome/fontawesome-free/svgs/solid/sailboat.svg?raw';
import sun from '@fortawesome/fontawesome-free/svgs/solid/sun.svg?raw';
import mountain from '@fortawesome/fontawesome-free/svgs/solid/mountain.svg?raw';
import crown from '@fortawesome/fontawesome-free/svgs/solid/crown.svg?raw';
import cross from '@fortawesome/fontawesome-free/svgs/solid/cross.svg?raw';
import water from '@fortawesome/fontawesome-free/svgs/solid/water.svg?raw';
import blueCover from './covers/blue.webp';
import greenCover from './covers/green.webp';
import inkCover from './covers/ink.webp';
import ochreCover from './covers/ochre.webp';
import orangeCover from './covers/orange.webp';
import pinkCover from './covers/pink.webp';
import purpleCover from './covers/purple.webp';
import type { Cover, Glyph, Notebook } from './shelf';

const GLYPHS: Record<Glyph, string> = {
  dove, heart, hourglass, church, key, scroll, bread, seedling, star, tree, flame, sailboat, sun, mountain, crown,
  cross, water,
};

const PAINT: Record<Cover, { face: string; spine: string; art: string }> = {
  orange: { face: '#cf4f14', spine: '#9c380b', art: orangeCover },
  blue: { face: '#1679ad', spine: '#0d5a85', art: blueCover },
  green: { face: '#378352', spine: '#225f38', art: greenCover },
  purple: { face: '#7747c4', spine: '#5730a0', art: purpleCover },
  pink: { face: '#c93f63', spine: '#9d2947', art: pinkCover },
  ochre: { face: '#b87a06', spine: '#8a5a00', art: ochreCover },
  ink: { face: '#27364f', spine: '#182338', art: inkCover },
};

/** The cover's own color and brush strokes, for anything that belongs to that notebook. */
export function paint(cover: Cover): CSSProperties {
  const { face, spine, art } = PAINT[cover];
  return { '--h4-face': face, '--h4-spine': spine, '--h4-art': `url("${art}")` } as CSSProperties;
}

export function NotebookGlyph({ glyph }: { glyph: Glyph }) {
  return <span className="h4-glyph" aria-hidden dangerouslySetInnerHTML={{ __html: GLYPHS[glyph] }} />;
}

export function NotebookCover({ notebook, small = false }: { notebook: Notebook; small?: boolean }) {
  return (
    <span className={`h4-cover${small ? ' h4-cover--small' : ''}`} style={paint(notebook.cover)} aria-hidden>
      <span className="h4-cover__face">
        <NotebookGlyph glyph={notebook.glyph} />
      </span>
    </span>
  );
}

export function NotebookSpine({
  notebook,
  width,
  onOpen,
}: {
  notebook: Notebook;
  width: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className="h4-spine"
      style={{ ...paint(notebook.cover), width }}
      onClick={onOpen}
      title={notebook.title}
    >
      <span className="h4-spine__title">{notebook.title}</span>
      <NotebookGlyph glyph={notebook.glyph} />
    </button>
  );
}
