/**
 * The ⋯ menu a Home row (or the Today's passage card) opens: portaled to the body, anchored to
 * its trigger's right edge, re-measured on scroll and resize, closed on an outside press.
 *
 * Three callers carried the same forty lines (`PrototypeReviewRow`, `PrototypeRecallCarousel`,
 * `PrototypeDailyPassageCard`), all on the critical path of Home, so it lives here once.
 *
 * Two details each copy had to learn the hard way, kept here so a new caller cannot miss them:
 *
 *  - The dismiss hook watches the *portaled card*, not the trigger. A portaled menu item is not
 *    a DOM descendant of the trigger, so watching the trigger read every item press as
 *    "outside", closed the menu on `pointerdown`, and the item's `click` never landed.
 *  - `ignoreSelector` then exempts the trigger's wrapper, which is now itself "outside":
 *    without it a press would dismiss on pointerdown and the trigger's onClick would toggle it
 *    straight back open, so the control that opened the menu could never close it.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { useDismissOnOutside } from '../../hooks/usePopoverDismiss';
import { computeRightAnchoredPopoverPosition } from './proto-popover-position';
import { PROTO_TOOLBAR_POPOVER_OFFSET } from './proto-toolbar-tokens';

export function useRowOverflowMenu({
  ignoreSelector,
  width,
  fallbackHeight,
}: {
  /** A selector matching the trigger's wrapper. */
  ignoreSelector: string;
  /** Used only until the real popover can be measured. */
  width: number;
  fallbackHeight: number;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number } | null>(null);

  useDismissOnOutside(popoverRef, () => setMenuOpen(false), menuOpen, { ignoreSelector });

  /* Re-measured on scroll with capture: Home is a scroller, so a menu anchored once stays where
     the row was rather than where it is. Flips above the trigger when it does not fit below. */
  useLayoutEffect(() => {
    if (!menuOpen) {
      setAnchorPos(null);
      return undefined;
    }
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const measured = popoverRef.current?.getBoundingClientRect();
      const pos = computeRightAnchoredPopoverPosition(
        rect,
        measured?.width || width,
        measured?.height || fallbackHeight,
        PROTO_TOOLBAR_POPOVER_OFFSET,
      );
      setAnchorPos({ top: pos.top, left: pos.left });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [menuOpen, width, fallbackHeight]);

  /* Closed before the action runs: these actions take the row away, and a menu closing on an
     element that is already gone paints over whichever row moved up into its place. */
  const choose = (act: () => void) => () => {
    setMenuOpen(false);
    act();
  };

  /** Off-screen until measured, so the first paint is never in the wrong place. */
  const popoverStyle = { top: anchorPos?.top ?? -9999, left: anchorPos?.left ?? 0 };

  return {
    menuOpen,
    toggle: () => setMenuOpen((wasOpen) => !wasOpen),
    triggerRef,
    popoverRef,
    popoverStyle,
    choose,
  };
}
