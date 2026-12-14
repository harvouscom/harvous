import { useState } from 'react';
import { useUpdateHighlight } from '../../hooks/mutations/useUpdateHighlight';
import { toast } from '@/utils/toast';
import { isSubmitKey } from './review-dock-keys';
import { REVIEW_CONTEXT_WROTE_LABEL } from './proto-review-copy';

/*
 * Adding to that thought from the result card. Kept here rather than in proto-review-copy so
 * they load with this component, which is split off the entry chunk.
 */
const REVIEW_ADD_LINE_COPY = 'Add to what you wrote';
const REVIEW_ADD_THOUGHT_COPY = 'Write a thought';
const REVIEW_ADD_LINE_PLACEHOLDER = 'What do you see now?';
const REVIEW_ADD_LINE_SAVE_COPY = 'Add';
const REVIEW_ADD_LINE_CANCEL_COPY = 'Cancel';
const REVIEW_ADD_LINE_ERROR_COPY = "Couldn't add that. Try again.";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One paragraph per line the reader typed, appended after what was already there. */
export function appendLineHtml(existing: string, line: string): string {
  const added = line
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part)}</p>`)
    .join('');
  return existing.trim() ? `${existing}${added}` : added;
}

/**
 * "What you wrote" on the result card, and a way to add to it.
 *
 * Answering a question about your own study is often the moment something new comes to mind,
 * and the card used to show the old thought with no way to add the new one. Added, never
 * rewritten: the line goes after what was written, through the ordinary highlight edit, so the
 * highlight in the reader and the note shows it too.
 */
export default function PrototypeReviewAddLine({
  entryId,
  field,
  thought,
  thoughtHtml,
}: {
  entryId: string;
  field: 'miniNoteBody' | 'notesBody';
  thought: string | null;
  thoughtHtml: string;
}) {
  const update = useUpdateHighlight();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  /* What has been added on this card, shown at once; the stored HTML grows with it. */
  const [added, setAdded] = useState<string[]>([]);
  const [html, setHtml] = useState(thoughtHtml);

  const save = () => {
    const line = draft.trim();
    if (!line || update.isPending) return;
    const next = appendLineHtml(html, line);
    update.mutate(
      { id: entryId, spaceId: '', [field]: next },
      {
        onSuccess: () => {
          setHtml(next);
          setAdded((lines) => [...lines, line]);
          setDraft('');
          setOpen(false);
        },
        onError: () => toast.error(REVIEW_ADD_LINE_ERROR_COPY),
      },
    );
  };

  const hasWords = Boolean(thought) || added.length > 0;

  return (
    <div className="proto-review-dock__add-line">
      {hasWords ? (
        <>
          <p className="proto-caption proto-review-dock__context-label">{REVIEW_CONTEXT_WROTE_LABEL}</p>
          {thought ? <p className="proto-review-dock__context-thought">{thought}</p> : null}
          {added.map((line, index) => (
            <p key={index} className="proto-review-dock__context-thought">
              {line}
            </p>
          ))}
        </>
      ) : null}
      {open ? (
        <div className="proto-review-dock__add-line-form">
          <textarea
            className="proto-review-dock__attempt"
            placeholder={REVIEW_ADD_LINE_PLACEHOLDER}
            value={draft}
            autoFocus
            rows={2}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setOpen(false);
                return;
              }
              if (isSubmitKey(event)) {
                event.preventDefault();
                save();
              }
            }}
          />
          <div className="proto-review-dock__add-line-actions">
            <button
              type="button"
              className="proto-settings-btn proto-settings-btn--secondary proto-settings-btn--compact"
              onClick={() => setOpen(false)}
            >
              {REVIEW_ADD_LINE_CANCEL_COPY}
            </button>
            <button
              type="button"
              className="proto-accent-btn-sm"
              disabled={!draft.trim() || update.isPending}
              onClick={save}
            >
              {REVIEW_ADD_LINE_SAVE_COPY}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="proto-review-dock__add-line-open"
          onClick={() => setOpen(true)}
        >
          {hasWords ? REVIEW_ADD_LINE_COPY : REVIEW_ADD_THOUGHT_COPY}
        </button>
      )}
    </div>
  );
}
