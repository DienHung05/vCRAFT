import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeepTheme } from '../src/components/keep-theme';
import { storeTheme, THEME_KEY } from '../src/lib/theme';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('KeepTheme', () => {
  it('leaves <html> alone while the viewer follows the system', () => {
    render(<KeepTheme />);
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('puts the saved choice back on a new <html>, as after a language switch', () => {
    localStorage.setItem(THEME_KEY, 'dark');
    render(<KeepTheme />);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('remembers the choice of this tab when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    storeTheme('light');
    render(<KeepTheme />);
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
