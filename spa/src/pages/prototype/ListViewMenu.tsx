/**
 * List view popover — Notes, Folders, Highlights, Scripture (native SidebarPanelView parity).
 * Icon-only trigger lives in the sidebar toolbar cluster (desktop column + mobile drawer header).
 */
import { isHarvous4Preview } from '../../lib/harvous4-preview';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '@/components/react/Icon';
import {
  sidebarSelectionKindForListMode,
  useProtoShell,
  type SidebarListMode,
  type SidebarSelectionKind,
} from '../../layouts/proto-shell-context';
import {
  PROTO_TOOLBAR_ICON_SIZE,
  PROTO_SEG_GLYPH_SIZE,
  PROTO_TOOLBAR_ORB_ICON_SIZE,
  PROTO_TOOLBAR_POPOVER_OFFSET,
} from './proto-toolbar-tokens';
import { computeRightAnchoredPopoverPosition } from './proto-popover-position';
import ProtoPopoverShell from './ProtoPopoverShell';
import PrototypeToolbarShortcutItem from './PrototypeToolbarShortcutItem';
import { usePrototypeShiftHints } from '../../hooks/usePrototypeShiftHints';
import { SIDEBAR_LIST_MODES } from './proto-sidebar-list-modes';

/** Menu label for each selection kind. "Threads" keeps its capital — it is a product noun. */
const SELECT_NOUN_BY_KIND: Record<SidebarSelectionKind, string> = {
  note: 'notes',
  highlight: 'highlights',
  folder: 'folders',
  thread: 'Threads',
  sharedThread: 'Threads',
  resource: 'resources',
  /* The sidebar has no mixed list, so this is unreachable here — but the table has to be
     total, and "items" is the word the panel's own bar uses for an unlike pile. */
  mixed: 'items',
};

const MENU_Z_INDEX = 6000;
const LIST_VIEW_POPOVER_WIDTH = 260;
const LIST_VIEW_POPOVER_FALLBACK_HEIGHT = 220;

function listModeShortLabel(mode: SidebarListMode): string {
  switch (mode) {
    case 'notes':      return 'Notes';
    case 'folders':    return isHarvous4Preview() ? 'Topics' : 'Folders';
    case 'highlights': return 'Highlights';
    case 'scripture':  return 'Scripture';
    case 'threads':    return 'Threads';
    case 'resources':  return 'Resources';
    default:           return 'List view';
  }
}

function listModeTitle(mode: SidebarListMode): string {
  switch (mode) {
    case 'notes':      return 'Notes list';
    case 'folders':    return 'Folders list';
    case 'highlights': return 'Highlights list';
    case 'scripture':  return 'Scripture index';
    case 'threads':    return 'Threads';
    case 'resources':  return 'Resource library';
    default:           return 'List view';
  }
}

function ListModeTriggerIcon({ mode, size }: { mode: SidebarListMode; size: number }) {
  switch (mode) {
    case 'notes':      return <Icon name="note-sticky" size={size} />;
    case 'folders':    return <Icon name="folder" size={size} />;
    case 'highlights': return <Icon name="highlighter" size={size} />;
    case 'scripture':  return <Icon name="scroll" size={size} />;
    case 'threads':    return <Icon name="arrow-right-arrow-left" size={size} />;
    case 'resources':  return <Icon name="newspaper" size={size} />;
    default:           return <Icon name="note-sticky" size={size} />;
  }
}

export default function ListViewMenu({
  disabled,
  variant = 'icon-only',
}: {
  disabled?: boolean;
  /**
   * `icon-only` is the standalone orb, `segment` its half of the sidebar's layer switch —
   * both are the list half of the layer toggle and portal the same popover. `full` is the
   * plain in-list dropdown, which toggles no layer.
   */
  variant?: 'icon-only' | 'segment' | 'full';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number } | null>(null);
  const {
    sidebarLayer,
    setSidebarLayer,
    sidebarListMode,
    setSidebarListMode,
    setSidebarFolderDrilldown,
    ensureSidebarExpanded,
    sidebarSelectMode,
    setSidebarSelectMode,
    sidebarSelectedIds,
    setSidebarSelection,
  } = useProtoShell();
  const showShiftHints = usePrototypeShiftHints();
  /* Selecting is a state now, not only a flag — a set built by clicking row
     checkboxes must read as "selecting" to this item too. */
  const selectingNow = sidebarSelectMode || sidebarSelectedIds.length > 0;

  const pick = (mode: SidebarListMode) => {
    setSidebarFolderDrilldown(undefined);
    setSidebarListMode(mode);
    ensureSidebarExpanded();
    setOpen(false);
  };

  const title = listModeTitle(sidebarListMode);
  const isSegment = variant === 'segment';
  /* A bare glyph, so it sits two below the block the tile fills — see PROTO_SEG_GLYPH_SIZE. */
  const iconSize =
    variant === 'full' ? 14 : variant === 'segment' ? PROTO_SEG_GLYPH_SIZE : PROTO_TOOLBAR_ORB_ICON_SIZE;
  const isPortaled = variant !== 'full';
  /** Orb and segment both double as the list half of the layer toggle; `full` stays a plain dropdown. */
  const isLayerToggle = variant !== 'full';
  /** Also the visible readout — `data-active` below marks the current layer. */
  const isActiveLayer = sidebarLayer === 'list';

  // Mirrors SpaceSwitcherMenu: inactive orb is a fast view toggle (one click
  // straight to this layer), active orb opens the menu. Keeping the two orbs
  // symmetrical is the point — an asymmetry here is what would make the
  // toolbar feel arbitrary.
  const onTriggerClick = () => {
    if (disabled) return;
    if (isLayerToggle && !isActiveLayer) {
      setSidebarLayer('list');
      ensureSidebarExpanded();
      return;
    }
    setOpen((x) => !x);
  };

  useLayoutEffect(() => {
    if (!open || !isPortaled) {
      setAnchorPos(null);
      return undefined;
    }

    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const measured = popoverRef.current?.getBoundingClientRect();
      const width = measured?.width || LIST_VIEW_POPOVER_WIDTH;
      const height = measured?.height || LIST_VIEW_POPOVER_FALLBACK_HEIGHT;
      const pos = computeRightAnchoredPopoverPosition(
        rect,
        width,
        height,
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
  }, [open, isPortaled]);

  useEffect(() => {
    if (!open) return undefined;

    if (isPortaled) {
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as Node;
        if (triggerRef.current?.contains(target)) return;
        if (popoverRef.current?.contains(target)) return;
        setOpen(false);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setOpen(false);
      };
      document.addEventListener('mousedown', onPointerDown);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('mousedown', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }

    const onPointerDown = (e: MouseEvent) => {
      const el = rootRef.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, isPortaled]);

  const menuSection = (
    <div className="proto-menu-section" role="group">
      {SIDEBAR_LIST_MODES.map(({ mode, icon, label }) => (
        <button
          key={mode}
          type="button"
          role="menuitemradio"
          aria-checked={sidebarListMode === mode}
          className="proto-menu-item"
          onClick={() => pick(mode)}
        >
          <span className="proto-menu-item__icon" aria-hidden>
            <Icon name={icon} size={PROTO_TOOLBAR_ICON_SIZE} />
          </span>
          <span className="proto-menu-item__label">{label}</span>
        </button>
      ))}
    </div>
  );

  /**
   * Select lives in its own group under the view modes — it is a different kind of thing
   * (a mode you enter, not a view you pick), and putting it in the radio group would make
   * it look like a seventh way to list notes.
   *
   * Only the note-bearing lists can be selected. Folders and Threads show cards, and
   * Resources is a different entity entirely.
   */
  /* The only way into selecting — there is no hover reveal any more, so this
     entry tracks every selectable mode rather than staying at notes. Scripture is not one
     of them: its rows carry no select affordance, so the entry was a visible no-op there. */
  const selectionKind = sidebarSelectionKindForListMode(sidebarListMode);
  const canSelect = selectionKind !== null;
  const selectNoun = selectionKind ? SELECT_NOUN_BY_KIND[selectionKind] : 'notes';
  const selectSection = canSelect ? (
    <div className="proto-menu-section" role="group">
      <button
        type="button"
        role="menuitem"
        className="proto-menu-item"
        onClick={() => {
          const on = selectingNow;
          setSidebarSelectMode(!on);
          /* Leaving has to drop the set as well as the flag, or the checkboxes
             stay lit and the action bar keeps standing with no way back. Entering has to
             set the *kind*, or the list you are looking at never sees itself as selecting —
             this used to always say 'note', so folders and Threads could never start. */
          setSidebarSelection(on ? 'note' : (selectionKind ?? 'note'), []);
          ensureSidebarExpanded();
          setOpen(false);
        }}
      >
        <span className="proto-menu-item__icon" aria-hidden>
          <Icon name={selectingNow ? 'xmark' : 'check'} size={PROTO_TOOLBAR_ICON_SIZE} />
        </span>
        <span className="proto-menu-item__label">
          {selectingNow ? 'Done selecting' : `Select ${selectNoun}`}
        </span>
      </button>
    </div>
  ) : null;

  const popoverClassName = [
    'proto-menu__popover',
    'proto-menu__popover--list-view',
    isPortaled
      ? 'proto-menu__popover--sidebar-toolbar proto-menu__popover--sidebar-toolbar-portal'
      : 'proto-menu__popover--sidebar-list-view',
  ]
    .filter(Boolean)
    .join(' ');

  const portaledPopover =
    open && isPortaled && typeof document !== 'undefined'
      ? createPortal(
          <ProtoPopoverShell
            ref={popoverRef}
            className={popoverClassName}
            role="menu"
            aria-label="List view"
            style={{
              top: anchorPos?.top ?? -9999,
              left: anchorPos?.left ?? 0,
            }}
          >
            {menuSection}
            {selectSection}
          </ProtoPopoverShell>,
          document.body,
        )
      : null;

  return (
    <div
      className={[
        'proto-menu',
        isPortaled ? 'proto-sidebar-toolbar__mode-menu' : 'proto-sidebar-list-view__menu',
        isSegment ? 'proto-sidebar-seg__slot' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      ref={rootRef}
    >
      {isPortaled ? (
        <PrototypeToolbarShortcutItem shortcut="L" showShortcut={showShiftHints}>
          <button
            ref={triggerRef}
            type="button"
            className={isSegment ? 'proto-sidebar-seg__btn' : 'proto-toolbar-icon-btn'}
            data-active={isActiveLayer}
            aria-expanded={open}
            aria-haspopup="menu"
            title={title}
            aria-label={title}
            disabled={disabled}
            onClick={onTriggerClick}
          >
            {isSegment ? (
              <>
                <span className="proto-sidebar-seg__icon" aria-hidden>
                  <ListModeTriggerIcon mode={sidebarListMode} size={iconSize} />
                </span>
                {/* The active half names the list you are actually looking at — "Folders"
                    rather than a static word for the layer, which the icon already says. */}
                <span className="proto-sidebar-seg__label">
                  {listModeShortLabel(sidebarListMode)}
                </span>
                {isActiveLayer ? (
                  <span className="proto-sidebar-seg__chevron" aria-hidden>
                    <Icon name="caret-down" size={11} />
                  </span>
                ) : null}
              </>
            ) : (
              <ListModeTriggerIcon mode={sidebarListMode} size={iconSize} />
            )}
          </button>
        </PrototypeToolbarShortcutItem>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className="proto-sidebar-list-view__trigger"
          aria-expanded={open}
          aria-haspopup="menu"
          title={title}
          disabled={disabled}
          onClick={onTriggerClick}
        >
          <span className="proto-toolbar-folder-chip__icon" aria-hidden>
            <ListModeTriggerIcon mode={sidebarListMode} size={iconSize} />
          </span>
          <span className="proto-sidebar-list-view__label">{listModeShortLabel(sidebarListMode)}</span>
          <span className="proto-sidebar-list-view__chevron" aria-hidden>
            <Icon name="caret-down" size={11} />
          </span>
        </button>
      )}

      {open && !isPortaled ? (
        <ProtoPopoverShell className={popoverClassName} role="menu" aria-label="List view">
          {menuSection}
          {selectSection}
        </ProtoPopoverShell>
      ) : null}
      {portaledPopover}
    </div>
  );
}
