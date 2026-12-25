import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeroFilm } from '@/experience/hero-vase/hero-film';

const hero = <HeroFilm alt="Bình men lam" playLabel="Phát phim" pauseLabel="Dừng phim" />;

let reduced = false;
vi.mock('@vcraft/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vcraft/ui')>()),
  useReducedMotion: () => reduced,
}));

const play = vi.fn(() => Promise.resolve());
const pause = vi.fn();
const saveData = (value: boolean | undefined) =>
  Object.defineProperty(navigator, 'connection', {
    value: value === undefined ? undefined : { saveData: value },
    configurable: true,
  });

beforeEach(() => {
  reduced = false;
  play.mockClear();
  pause.mockClear();
  HTMLMediaElement.prototype.play = play;
  HTMLMediaElement.prototype.pause = pause;
});
afterEach(() => saveData(undefined));

const film = () => screen.getByTestId('hero-film');
const videos = () => [...film().querySelectorAll('video')];

describe('HeroFilm', () => {
  it('starts by itself after load, then hands over to the turning vase', async () => {
    render(hero);
    await act(async () => {});
    const [turn, story] = videos();
    expect(play.mock.contexts).toEqual([story]);
    fireEvent.playing(story as HTMLVideoElement);
    expect(film().dataset.scene).toBe('story');
    fireEvent.ended(story as HTMLVideoElement);
    expect(film().dataset.scene).toBe('turn');
    expect(play.mock.contexts.at(-1)).toBe(turn);
    expect((turn as HTMLVideoElement).loop).toBe(true);
  });

  it('loads the turning clip only when the film is about to end', async () => {
    render(hero);
    await act(async () => {});
    const [turn, story] = videos() as [HTMLVideoElement, HTMLVideoElement];
    Object.defineProperty(story, 'duration', { value: 18, configurable: true });
    fireEvent.playing(story);
    story.currentTime = 5;
    fireEvent.timeUpdate(story);
    expect(turn.preload).toBe('none');
    story.currentTime = 12.5;
    fireEvent.timeUpdate(story);
    expect(turn.preload).toBe('auto');
  });

  it('can be paused and played again (WCAG 2.2.2)', async () => {
    render(hero);
    await act(async () => {});
    pause.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Dừng phim' }));
    expect(pause).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Phát phim' }));
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('loads no film under reduced motion, but plays when asked', async () => {
    reduced = true;
    const { container } = render(hero);
    await act(async () => {});
    expect(videos()).toHaveLength(0);
    expect(container.querySelector('source')?.media).toBe('(prefers-reduced-motion: reduce)');
    fireEvent.click(screen.getByRole('button', { name: 'Phát phim' }));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('shows the finished vase and loads no film with data saver', async () => {
    saveData(true);
    render(hero);
    await act(async () => {});
    expect(videos()).toHaveLength(0);
    expect(screen.getByAltText('Bình men lam').getAttribute('src')).toBe('/films/hero-end.webp');
  });

  it('falls back to the finished vase when no encoding plays', async () => {
    render(hero);
    await act(async () => {});
    const last = videos()[1]?.querySelector('source:last-of-type') as HTMLSourceElement;
    act(() => {
      last.dispatchEvent(new Event('error'));
    });
    expect(videos()).toHaveLength(0);
    expect(screen.getByAltText('Bình men lam').getAttribute('src')).toBe('/films/hero-end.webp');
  });

  it('leaves the still and a play button when autoplay is refused', async () => {
    play.mockReturnValueOnce(Promise.reject(new DOMException('no', 'NotAllowedError')));
    render(hero);
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Phát phim' })).toBeTruthy();
  });
});
