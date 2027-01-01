/**
 * The Harvous 4 numeral. With `from3`, the 3 people were welcomed with undraws itself as the 4 is
 * traced and filled, on the same timing and in the same two blues as `Harvous3Numeral`.
 *
 * Ids come from `useId` because two can be on screen at once. Motion is in paper-sign-in.css.
 */
import { useId } from 'react';
import { HARVOUS_3_GLYPH } from './harvous-3-glyph';

const OUTSIDE =
  'M685 1423Q732 1470 797 1470Q862 1470 909 1423Q956 1376 956 1310V1194H985Q1042 1194 1082 1154Q1123 1113 1123 1057Q1123 1001 1082 961Q1042 921 985 921H956V214Q956 125 896 62Q836 0 749 0Q693 0 646 29Q598 58 571 100L32 916Q16 942 8 968Q0 993 0 1022Q0 1097 54 1146Q107 1194 188 1194H638V1310Q638 1376 685 1423Z';
const INSIDE = 'M666 931H305L660 384H666V931Z';

export default function Harvous4Numeral({ from3, small }: { from3?: boolean; small?: boolean }) {
  const grad = `${useId().replace(/:/g, '')}-four`;
  const blue = `url(#${grad})`;
  return (
    <svg
      className={['numeral-four', from3 ? 'numeral-four--drawn' : '', small ? 'numeral-four--small' : '']
        .filter(Boolean)
        .join(' ')}
      viewBox="-24 -24 1171 1518"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="0.16" y2="1">
          <stop offset="7%" stopColor="#2bb5ff" />
          <stop offset="93%" stopColor="#006eff" />
        </linearGradient>
      </defs>
      {from3 ? (
        <>
          <g transform="translate(70 0)">
            <path className="numeral-four__three" d={HARVOUS_3_GLYPH} fill={blue} fillOpacity="0" />
            <path
              className="numeral-four__line numeral-four__line--three"
              d={HARVOUS_3_GLYPH}
              pathLength="1"
              stroke={blue}
            />
          </g>
          <path className="numeral-four__line numeral-four__line--out" d={OUTSIDE} pathLength="1" stroke={blue} />
          <path className="numeral-four__line numeral-four__line--in" d={INSIDE} pathLength="1" stroke={blue} />
        </>
      ) : null}
      <path className="numeral-four__whole" d={OUTSIDE + INSIDE} fill={blue} fillRule="evenodd" />
    </svg>
  );
}
