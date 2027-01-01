// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { askedHere, rememberAsked, takeEmailLink } from '../email-link';

beforeEach(() => localStorage.clear());

describe('the button in the sign-in email', () => {
  it('is read once and taken out of the address bar', () => {
    window.history.replaceState(null, '', '/sign-in?next=x#code=123456&email=ruth%2Bnotes%40example.com');
    expect(takeEmailLink()).toEqual({ email: 'ruth+notes@example.com', code: '123456' });
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?next=x');
    expect(takeEmailLink()).toBeNull();
  });

  it('is ignored when it is not one of ours', () => {
    for (const url of ['/sign-in#code=12&email=a@b.co', '/sign-in#code=123456', '/n/1#code=123456&email=a@b.co']) {
      window.history.replaceState(null, '', url);
      expect(takeEmailLink()).toBeNull();
    }
  });

  it('only counts as asked for here by this browser, for this email, for ten minutes', () => {
    expect(askedHere('ruth@example.com')).toBe(false);
    rememberAsked(' Ruth@Example.com ');
    expect(askedHere('ruth@example.com')).toBe(true);
    expect(askedHere('naomi@example.com')).toBe(false);
    expect(askedHere('ruth@example.com', Date.now() + 11 * 60_000)).toBe(false);
  });
});
