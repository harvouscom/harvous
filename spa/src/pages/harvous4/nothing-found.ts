import { bookFromSlug } from '@/utils/bible-book-chapters';

/** "habakkuk" and "1 john" are books. "hope" is not. */
export function bookSearched(query: string): string | null {
  const slug = query.trim().toLowerCase().replace(/\s+/g, '-');
  return slug ? bookFromSlug(slug) : null;
}
