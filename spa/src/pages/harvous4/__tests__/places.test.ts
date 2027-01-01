import { describe, expect, it } from 'vitest';
import { PLACES, placeAt } from '../settings/places';

describe('the places in Settings', () => {
  it('puts every page in one place only', () => {
    const pages = PLACES.flatMap((place) => place.pages);
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('knows a place’s first page from one further in', () => {
    expect(placeAt('/settings/account', undefined)).toMatchObject({ place: { id: 'you' }, inside: false });
    expect(placeAt('/settings/addons/', undefined)).toMatchObject({ place: { id: 'you' }, inside: true });
    expect(placeAt('/prototype/settings/lock-pin', undefined)).toMatchObject({ place: { id: 'notes' }, inside: true });
  });

  it('opens a place that has no first page by name, and ignores anything else', () => {
    expect(placeAt('/settings', 'people')).toMatchObject({ place: { id: 'people' }, inside: false });
    expect(placeAt('/settings', 'you')).toBeNull();
    expect(placeAt('/settings', 'nowhere')).toBeNull();
    expect(placeAt('/settings', undefined)).toBeNull();
  });
});
