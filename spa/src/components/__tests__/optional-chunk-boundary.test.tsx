import { describe, expect, it, vi } from 'vitest';
import { lazy, Suspense } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import OptionalChunkBoundary from '../OptionalChunkBoundary';

describe('an optional lazy chunk that fails to load', () => {
  it('renders nothing instead of taking the page down', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = lazy(() =>
      Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/X.js')),
    );
    render(
      <div>
        <p>page</p>
        <OptionalChunkBoundary>
          <Suspense fallback={null}>
            <Broken />
          </Suspense>
        </OptionalChunkBoundary>
      </div>,
    );
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.getByText('page')).toBeTruthy();
    warn.mockRestore();
    error.mockRestore();
  });
});
