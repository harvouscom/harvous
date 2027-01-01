/** The first thing anyone writes here: one line under today's passage (canvas page 25, A and B). */
import { useState } from 'react';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { useCreateSimpleNote } from '../../hooks/mutations/useCreateSimpleNote';
import { toastError } from '../../lib/error-copy';
import { buildVotdScripturePillHtml } from '../../lib/votd-scripture-pill-html';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Each line as it was typed, as words and never as code. */
export const typedHtml = (text: string) =>
  text.trim().split(/\n+/).filter(Boolean).map((line) => `<p>${escape(line.trim())}</p>`).join('');

/** The passage it answers, then each line as it was typed. */
export function firstPageHtml(text: string, reference: string | null, translation: string): string {
  return `${reference ? buildVotdScripturePillHtml(reference, translation) : ''}${typedHtml(text)}`;
}

export default function FirstLine({ homeSpaceId, reference }: { homeSpaceId: string | null; reference: string | null }) {
  const [text, setText] = useState('');
  const { mutate, isPending } = useCreateSimpleNote();
  const keep = () => {
    if (!text.trim() || !homeSpaceId || isPending) return;
    mutate(
      { spaceId: homeSpaceId, content: firstPageHtml(text, reference, getEffectiveDefaultTranslation()) },
      { onError: (error) => toastError(error, 'Could not keep that yet. Your words are still here.') },
    );
  };
  return (
    <form className="h4-first" onSubmit={(event) => { event.preventDefault(); keep(); }}>
      <textarea
        value={text}
        rows={3}
        placeholder="What stands out to you?"
        aria-label="What stands out to you?"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) keep();
        }}
      />
      <button type="submit" className="h4-go" disabled={!text.trim() || isPending}>Keep this</button>
    </form>
  );
}
