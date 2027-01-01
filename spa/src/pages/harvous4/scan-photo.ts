/** The photo of a scanned page: kept with the page it was read into, and waiting until that page exists. */
import { useSyncExternalStore } from 'react';
import { api } from '../../lib/api';

/** In the page's corner, beside the words read from it. The alt text is what marks it. */
export const CORNER = 'Photo of this page';
/** In the page itself, when nothing could be read from it. */
export const WHOLE = 'A page you photographed';

export type WaitingPhoto = { file: File; url: string; alt: typeof CORNER | typeof WHOLE; takenAt: number };

let waiting: WaitingPhoto | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function keepPhoto(file: File, alt: WaitingPhoto['alt']): void {
  if (waiting) URL.revokeObjectURL(waiting.url);
  waiting = { file, url: URL.createObjectURL(file), alt, takenAt: Date.now() };
  tell();
}

export function dropPhoto(): void {
  if (!waiting) return;
  URL.revokeObjectURL(waiting.url);
  waiting = null;
  tell();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useWaitingPhoto = () => useSyncExternalStore(subscribe, () => waiting, () => null);

/** Whether a page is the one the photo was taken for: it began after the photo, give or take a slow clock. */
export function belongsTo(photo: Pick<WaitingPhoto, 'takenAt'>, createdAt: string | Date | null | undefined): boolean {
  const began = createdAt ? new Date(createdAt).getTime() : NaN;
  return began >= photo.takenAt - 60_000;
}

export async function savePhoto(noteId: string, file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  form.append('size', 'page');
  return (await api.post<{ url: string }>(`/api/notes/${encodeURIComponent(noteId)}/inline-image`, form)).url;
}

/** The address of the photo in a page's corner. */
export function cornerPhoto(html: string | null | undefined): string | null {
  const tag = html?.match(/<img\b[^>]*>/gi)?.find((img) => img.includes(`alt="${CORNER}"`));
  return tag?.match(/\bsrc="([^"]+)"/i)?.[1]?.replace(/&amp;/g, '&') ?? null;
}

/** Below this much certainty, what was read is mostly guesses: handwriting, or a photo in the dark. */
const SURE = 55;
export const isHardToRead = (words: number, confidence: number) => words < 3 || confidence < SURE;

/** A short first line is the page's title, and a passage printed with it starts the page. */
export function splitTitle<S extends { kind: string; text: string }>(paragraphs: S[][]): { title: string; rest: S[][] } {
  const [first = [], ...rest] = paragraphs;
  const at = first.findIndex((part) => part.kind !== 'text');
  const name = at < 0 ? first : first.slice(0, at);
  const after = at < 0 ? [] : first.slice(at);
  const title = name.map((part) => part.text).join('').trim();
  const plain =
    title !== '' && title.length <= 60 && title.split(/\s+/).length <= 9 && !/[.,;:]$/.test(title) && !/^\d/.test(title) &&
    after.every((part) => part.kind !== 'text' || !part.text.trim());
  if (!plain || (rest.length === 0 && after.length === 0)) return { title: '', rest: paragraphs };
  return { title, rest: after.length ? [after, ...rest] : rest };
}
