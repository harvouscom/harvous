import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

/**
 * Tell the server the viewer opened a step of a study plan.
 *
 * Fire-and-forget on purpose: nothing on screen waits for it, and a lost tick
 * costs one count rather than a reader staring at a spinner. Only ever writes
 * the caller's own row. The plan is re-read afterwards so a lesson just opened
 * does not still say it was not.
 */
export function useMarkStepOpened() {
  const queryClient = useQueryClient();
  return useCallback(
    (threadId: string, noteId: string) => {
      void api
        .post(`/api/threads/${encodeURIComponent(threadId)}/progress`, { noteId })
        .then(() => queryClient.invalidateQueries({ queryKey: ['thread', threadId, 'notes'] }))
        .catch(() => {});
    },
    [queryClient],
  );
}
