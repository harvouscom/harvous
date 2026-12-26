import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db', () => ({ db: {}, desc: vi.fn(), eq: vi.fn(), inArray: vi.fn(), sql: vi.fn(), ChurchAdminNotes: {}, ChurchInvoices: {} }));

import { cleanInvoiceInput, cleanNoteInput, needsYouReasons, NOTE_QUIETS_FOR_DAYS } from '../church-admin-records';

const NOW = new Date('2026-12-14T12:00:00Z');
const daysBefore = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe('needsYouReasons', () => {
  it('keeps every reason when there is no recent note', () => {
    expect(needsYouReasons(['quiet', 'no_service_times'], null, NOW)).toEqual(['quiet', 'no_service_times']);
    expect(needsYouReasons(['quiet'], daysBefore(NOTE_QUIETS_FOR_DAYS + 1), NOW)).toEqual(['quiet']);
  });

  it('a recent note clears the check-in reasons but never the plan ones', () => {
    expect(needsYouReasons(['pilot_ending', 'quiet', 'never_posted'], daysBefore(3), NOW)).toEqual(['pilot_ending']);
    expect(needsYouReasons(['lapsed'], daysBefore(1), NOW)).toEqual(['lapsed']);
  });
});

describe('cleanNoteInput', () => {
  it('trims and refuses empty or too long', () => {
    expect(cleanNoteInput('  Called Pastor Lee  ')).toEqual({ ok: true, body: 'Called Pastor Lee' });
    expect(cleanNoteInput('   ').ok).toBe(false);
    expect(cleanNoteInput('x'.repeat(2001)).ok).toBe(false);
    expect(cleanNoteInput(42).ok).toBe(false);
  });
});

describe('cleanInvoiceInput', () => {
  it('reads dollars, cents and day dates', () => {
    const result = cleanInvoiceInput({ amount: '$1,200.50', reference: ' INV-7 ', sentAt: '2026-12-01', coversUntil: '2027-11-30' }, NOW);
    expect(result).toEqual({
      ok: true,
      value: {
        amountCents: 120050,
        reference: 'INV-7',
        sentAt: new Date('2026-12-01T12:00:00Z'),
        paidAt: null,
        coversUntil: new Date('2027-11-30T12:00:00Z'),
      },
    });
    const cents = cleanInvoiceInput({ amountCents: 48000 }, NOW);
    expect(cents.ok && cents.value.sentAt).toEqual(NOW);
  });

  it('refuses a missing or silly amount and a bad date', () => {
    expect(cleanInvoiceInput({ amount: '' }, NOW).ok).toBe(false);
    expect(cleanInvoiceInput({ amount: '-5' }, NOW).ok).toBe(false);
    expect(cleanInvoiceInput({ amount: '480', sentAt: 'soon' }, NOW).ok).toBe(false);
  });
});
