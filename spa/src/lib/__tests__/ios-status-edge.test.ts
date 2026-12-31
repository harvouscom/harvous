import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyBackground,
  clearBackgroundVars,
  IMAGE_PRESETS,
  imagePresetApplyValue,
} from '../prototype-background';

/**
 * The installed iPhone app's flat fill behind the status bar (`#ios-status-edge`). WebKit decides
 * whether to use it from the box's position, size and declared colour, none of which shows on
 * screen, so nothing but these tests would notice one of them going.
 */
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const canvasTop = () => document.documentElement.style.getPropertyValue('--pds-canvas-top');

function contrastWithWhite(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

afterEach(() => {
  clearBackgroundVars();
  localStorage.clear();
});

describe('#ios-status-edge', () => {
  const html = read('spa/index.html');
  const rule = html.match(/html\.harvous-prototype-route #ios-status-edge \{([^}]*)\}/)?.[1] ?? '';

  it('is a real element in the page itself, not something React or a stylesheet adds later', () => {
    expect(html).toMatch(/<body>\s*<div id="ios-status-edge" aria-hidden="true"><\/div>/);
  });

  it('meets what WebKit looks for: fixed, full width, over 10px tall, in front, no blur', () => {
    expect(rule).toContain('position: fixed');
    expect(rule).toMatch(/top: 0;\s*left: 0;\s*right: 0;/);
    expect(Number(rule.match(/height: (\d+)px/)?.[1])).toBeGreaterThan(10);
    expect(rule).toContain('z-index: 2147483647');
    expect(rule).toMatch(/background-color: var\(--pds-canvas-top, var\(--pds-canvas-bg,/);
    expect(rule).not.toContain('backdrop-filter');
    expect(rule).not.toContain('opacity');
  });

  it('never paints or takes a tap, and only applies to an installed app on iOS', () => {
    expect(rule).toContain('pointer-events: none');
    expect(rule).toContain('background-clip: text');
    expect(html).toMatch(
      /@supports \(-webkit-touch-callout: none\) \{\s*@media \(display-mode: standalone\), \(display-mode: minimal-ui\) \{\s*html\.harvous-prototype-route #ios-status-edge/,
    );
  });
});

describe('--pds-canvas-top', () => {
  it('every picture has one, and white status bar text reads on the dark ones', () => {
    for (const preset of IMAGE_PRESETS) {
      expect(preset.top, preset.id).toMatch(/^#[0-9a-f]{6}$/);
      if (preset.mode === 'dark') {
        expect(contrastWithWhite(preset.top!), preset.id).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('follows the picture, and goes away for a plain colour or the default', () => {
    const [picture] = IMAGE_PRESETS;
    applyBackground(imagePresetApplyValue(picture));
    expect(canvasTop()).toBe(picture.top);
    applyBackground({ kind: 'color', value: '#e8f0ea' });
    expect(canvasTop()).toBe('');
    applyBackground(imagePresetApplyValue(picture));
    applyBackground(null);
    expect(canvasTop()).toBe('');
  });

  it('is in the boot catalog too, and the boot script sets it before the picture loads', () => {
    const catalog = read('public/scripts/prototype-image-presets-catalog.js');
    const presets = JSON.parse(catalog.replace(/^[\s\S]*=\s*/, '').replace(/;\s*$/, '')).presets;
    expect(presets.map((p: { top?: string }) => p.top)).toEqual(IMAGE_PRESETS.map((p) => p.top));

    const boot = read('public/scripts/prototype-route-boot.js');
    const set = boot.indexOf("setProperty('--pds-canvas-top'");
    expect(set).toBeGreaterThan(0);
    expect(set).toBeLessThan(boot.indexOf('if (shouldReduceCompositorLoad() && bootBg'));
  });
});
