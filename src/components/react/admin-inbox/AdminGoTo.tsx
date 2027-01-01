/**
 * Go to (⌘K in the admin): one field that jumps to any admin page, church, request, support
 * ticket or family. Mounted only while open, so its queries run only when it is used.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import Icon from '../Icon';
import { useAdminChurchApplications, useAdminChurches } from '@/hooks/queries/useAdminChurches';
import { useAdminSupportTickets } from '@/hooks/queries/useAdminSupport';
import { useAdminFamilies } from '@/hooks/queries/useAdminFamilies';
import {
  prototypeAdminChurchesRouteTo,
  prototypeAdminFamiliesRouteTo,
  prototypeAdminRouteTo,
} from '@/lib/prototype-path';
import { HQ_PLACES, hqPageName } from '../hq/hq-places';
import { goToResults, type GoToResult } from './inbox-model';
import '@/styles/admin-churches.css';
import '@/styles/admin-inbox.css';

const SECTIONS = HQ_PLACES.flatMap((place) =>
  place.pages.map((page) => ({ ...page, label: hqPageName(place, page), words: `${place.label} ${page.label} ${page.words ?? ''}` })),
);

export default function AdminGoTo({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const ref = useRef<HTMLDialogElement | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const deferred = useDeferredValue(query);

  const churches = useAdminChurches();
  const applications = useAdminChurchApplications();
  const tickets = useAdminSupportTickets('all');
  const families = useAdminFamilies(deferred.trim());

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal?.();
  }, []);

  const results = useMemo(
    () =>
      goToResults(deferred, {
        sections: SECTIONS,
        churches: churches.data?.churches ?? [],
        applications: applications.data?.applications ?? [],
        tickets: tickets.data?.tickets ?? [],
        families: deferred.trim() ? (families.data?.families ?? []) : [],
        churchTo: (id) => `${prototypeAdminChurchesRouteTo()}/${id}`,
        inboxTo: prototypeAdminRouteTo(),
        familyTo: (id) => `${prototypeAdminFamiliesRouteTo()}/${id}`,
      }),
    [deferred, churches.data, applications.data, tickets.data, families.data],
  );

  useEffect(() => setActive(0), [deferred]);

  const go = (result: GoToResult | undefined) => {
    if (!result) return;
    onClose();
    navigate({ to: result.to, search: result.item ? { item: result.item } : {} } as never);
  };

  const searching = churches.isFetching || applications.isFetching || tickets.isFetching || families.isFetching;
  let lastGroup = '';

  return createPortal(
    <dialog
      ref={ref}
      className="admin-dialog admin-goto"
      aria-label="Go to"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="admin-goto__field">
        <Icon name="magnifying-glass" size={15} aria-hidden />
        <input
          autoFocus
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="admin-goto-results"
          aria-activedescendant={results[active] ? `admin-goto-${results[active].key}` : undefined}
          aria-label="Go to"
          placeholder="A church, a person, a ticket, a page…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(results.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              go(results[active]);
            }
          }}
        />
        <kbd className="admin-goto__kbd">esc</kbd>
      </div>
      <ul id="admin-goto-results" className="admin-goto__results" role="listbox" aria-label="Results">
        {results.map((result, index) => {
          const heading = result.group !== lastGroup ? result.group : null;
          lastGroup = result.group;
          return (
            <li key={result.key} role="presentation">
              {heading ? (
                <span className="admin-goto__group" role="presentation">
                  {heading}
                </span>
              ) : null}
              <button
                type="button"
                id={`admin-goto-${result.key}`}
                role="option"
                aria-selected={index === active}
                className="admin-goto__option"
                data-active={index === active ? 'true' : 'false'}
                onMouseMove={() => setActive(index)}
                onClick={() => go(result)}
              >
                <span className="admin-goto__label">{result.label}</span>
                {result.detail ? <span className="admin-goto__detail">{result.detail}</span> : null}
              </button>
            </li>
          );
        })}
        {results.length === 0 ? (
          <li className="admin-goto__empty">{searching ? 'Looking…' : `Nothing matches “${deferred.trim()}”.`}</li>
        ) : null}
      </ul>
    </dialog>,
    document.body,
  );
}
