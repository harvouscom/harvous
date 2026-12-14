import { Component, type ReactNode } from 'react';

/**
 * For lazy pieces the page can do without: a feature callout, a corner hint.
 *
 * If such a chunk fails to download (a dropped connection, or a request that lands mid-deploy),
 * React rethrows the failed import to the nearest error boundary, which for a layout is the
 * route's. On Dec 14 that took Home down with "Failed to fetch dynamically imported module …
 * PrototypeFeatureCallout" for a file that was being served fine: one fetch failed, and the
 * browser keeps that failure until the page reloads. Something optional should just not show.
 */
export default class OptionalChunkBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    // Not swallowed silently: it is still a failure worth seeing in the console.
    console.warn('[optional chunk] hidden after a load failure', error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
