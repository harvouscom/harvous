/**
 * The Harvous 3 numeral: traced, then filled, then lit by a slowly swinging light.
 *
 * Shared by the Welcome 3 sheet and the What's new callout, so both draw the same "3" the
 * `/3/` page on harvous.com does (`src/pages/3.astro` is the other copy; see the sheet's header
 * for why that one is copied rather than shared). Styling and timing live on
 * `.proto-welcome3__numeral*` in prototype-components.css.
 *
 * Gradient and glyph ids come from `useId`: the callout and the sheet can be on screen at once,
 * and two SVGs defining the same id resolve every `url(#…)` to the first — which, if that copy is
 * hidden, paints nothing at all.
 */
import { useId } from 'react';
import { HARVOUS_3_GLYPH } from './harvous-3-glyph';

export default function Harvous3Numeral({ className }: { className?: string }) {
  const base = useId().replace(/:/g, '');
  const grad = `${base}-grad`;
  const drift = `${base}-drift`;
  const glyph = `${base}-glyph`;
  return (
    <svg
      className={['proto-welcome3__numeral', className].filter(Boolean).join(' ')}
      viewBox="-24 -24 1054 1522"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {/* The site's --accent-btn-bg, linear-gradient(171deg, #2bb5ff 7%, #006eff 93%),
            restated in objectBoundingBox space. Hardcoded because an SVG gradient
            cannot read a CSS one. */}
        <linearGradient id={grad} x1="0" y1="0" x2="0.16" y2="1">
          <stop offset="7%" stopColor="#2bb5ff" />
          <stop offset="93%" stopColor="#006eff" />
        </linearGradient>

        {/* The same two blues on a different axis. Cross-fading to this and back is what
            makes the light look like it is moving: SVG gradient geometry is not a CSS
            property, so it cannot be animated directly — but the opacity of a second
            copy of the glyph wearing it can be, and the blend of two smooth gradients is
            just another smooth gradient. */}
        <linearGradient id={drift} x1="0.42" y1="0.06" x2="0" y2="1">
          <stop offset="7%" stopColor="#2bb5ff" />
          <stop offset="93%" stopColor="#006eff" />
        </linearGradient>

        {/* The glyph itself, defined once and worn twice. Carries no fill of its own so each
            `use` can set one; a presentation attribute here would win over anything inherited
            and both copies would look identical. `pathLength` has to live on the geometry, and
            normalises the opening draw's dash maths. */}
        <path id={glyph} pathLength="1" d={HARVOUS_3_GLYPH} />
      </defs>

      {/* Inline styles, because the ids are per instance and a stylesheet cannot know them. */}
      <use
        className="proto-welcome3__numeral-path"
        href={`#${glyph}`}
        style={{ fill: `url(#${grad})`, stroke: `url(#${grad})` }}
      />
      {/* The same glyph again, lit from elsewhere, fading in and out over the one below. */}
      <use className="proto-welcome3__numeral-drift" href={`#${glyph}`} style={{ fill: `url(#${drift})` }} />
    </svg>
  );
}
