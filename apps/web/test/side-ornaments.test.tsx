import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SideOrnaments } from '../src/components/shell/side-ornaments';

const css = readFileSync(join(process.cwd(), 'src/components/shell/side-ornaments.css'), 'utf8');

describe('SideOrnaments', () => {
  it('is decoration only: hidden from assistive technology, with nothing to focus', () => {
    const { container } = render(<SideOrnaments />);
    const layer = container.firstElementChild;
    expect(layer?.getAttribute('aria-hidden')).toBe('true');
    expect(layer?.querySelectorAll('[data-side]')).toHaveLength(2);
    expect(layer?.querySelector('a, button, [tabindex]')).toBeNull();
    expect(layer?.textContent).toBe('');
  });

  it('never catches the pointer and stays behind the content', () => {
    expect(css).toMatch(/\.side-ornaments \{[^}]*z-index: -1;[^}]*pointer-events: none;/);
  });

  it('uses only light files that exist', () => {
    const files = new Set([...css.matchAll(/url\("(\/ornaments\/[^"]+)"\)/g)].map((m) => m[1]));
    expect(files.size).toBe(3);
    for (const file of files)
      expect(statSync(join(process.cwd(), 'public', file as string)).size).toBeLessThan(100_000);
  });
});
