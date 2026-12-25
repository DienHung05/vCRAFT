'use client';

import { cn } from '@vcraft/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRichMotion } from '@/experience/motion/use-motion';

const START = '/films/hero-start.webp';
const END = '/films/hero-end.webp';
/** How long before the film ends the turning clip starts loading, so it does not compete with the film. */
const TURN_LEAD_SECONDS = 6;

/** Both encodings of a film: VP9 where it plays, H.264 for the rest. */
export function FilmSources({ name }: { name: string }) {
  return (
    <>
      <source src={`/films/${name}.webm`} type='video/webm; codecs="vp9"' />
      <source src={`/films/${name}.mp4`} type="video/mp4" />
    </>
  );
}

/**
 * The home hero (BRAND §6.3 #1): a path-traced film of one vase being made, from a lump of clay on the wheel to
 * the blue and white pot out of the kiln (`tooling/pottery-film`). It plays once, then the finished vase keeps
 * turning in a second, seamless clip.
 *
 * The first HTML holds only a still, so the film never competes with the first paint: it is requested after the
 * page has loaded. Reduced motion shows the finished vase, and so does data saver or a film that cannot play; the
 * button still starts it for a visitor who asks. The film stops while it is off screen.
 */
export function HeroFilm({
  alt,
  playLabel,
  pauseLabel,
}: {
  alt: string;
  playLabel: string;
  pauseLabel: string;
}) {
  const motion = useRichMotion();
  const box = useRef<HTMLDivElement>(null);
  const story = useRef<HTMLVideoElement>(null);
  const turn = useRef<HTMLVideoElement>(null);
  const [mounted, setMounted] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [scene, setScene] = useState<'still' | 'story' | 'turn'>('still');
  const [finished, setFinished] = useState(false);
  const [turnSoon, setTurnSoon] = useState(false);

  // Start by itself only where motion is welcome and data is not being saved, once the page has loaded.
  useEffect(() => {
    if (!motion) {
      setWanted(false);
      return;
    }
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (connection?.saveData) {
      setFinished(true);
      return;
    }
    const start = () => {
      setMounted(true);
      setWanted(true);
    };
    if (document.readyState === 'complete') {
      start();
      return;
    }
    window.addEventListener('load', start, { once: true });
    return () => window.removeEventListener('load', start);
  }, [motion]);

  useEffect(() => {
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) =>
      setOnScreen(entry?.isIntersecting ?? true),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const film = scene === 'turn' ? turn.current : story.current;
    if (!mounted || !film) return;
    if (wanted && onScreen) {
      // Refused autoplay (a phone in low power mode) leaves the still and an honest play button.
      film.play()?.catch((error: unknown) => {
        if ((error as Error | undefined)?.name === 'NotAllowedError') setWanted(false);
      });
    } else film.pause();
  }, [mounted, wanted, onScreen, scene]);

  const toggle = useCallback(() => {
    setMounted(true);
    setWanted((value) => !value);
  }, []);
  const giveUp = useCallback(() => {
    setFinished(true);
    setMounted(false);
    setWanted(false);
    setScene('still');
  }, []);

  const layer = 'absolute inset-0 size-full object-cover';
  return (
    <div
      ref={box}
      data-testid="hero-film"
      data-scene={scene}
      className="relative isolate aspect-4/5 overflow-hidden rounded-card bg-[#3a2f27] shadow-warm"
    >
      <picture>
        <source media="(prefers-reduced-motion: reduce)" srcSet={END} />
        <img
          src={finished ? END : START}
          alt={alt}
          width={800}
          height={1000}
          fetchPriority="high"
          decoding="async"
          className={layer}
        />
      </picture>
      {mounted ? (
        <>
          <video
            ref={turn}
            muted
            loop
            playsInline
            preload={turnSoon || scene === 'turn' ? 'auto' : 'none'}
            aria-hidden="true"
            tabIndex={-1}
            className={layer}
          >
            <FilmSources name="hero-turn" />
          </video>
          <video
            ref={story}
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
            tabIndex={-1}
            onPlaying={() => setScene('story')}
            onTimeUpdate={({ currentTarget: { currentTime, duration } }) => {
              if (duration - currentTime <= TURN_LEAD_SECONDS) setTurnSoon(true);
            }}
            onEnded={() => setScene('turn')}
            className={cn(layer, scene !== 'story' && 'invisible')}
          >
            <FilmSources name="hero" />
          </video>
          <FilmError films={[story, turn]} onError={giveUp} />
        </>
      ) : null}
      <button
        type="button"
        onClick={toggle}
        aria-label={wanted ? pauseLabel : playLabel}
        className="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-ink/45 text-paper backdrop-blur-sm transition-colors hover:bg-ink/70 focus-visible:outline-2 focus-visible:outline-paper focus-visible:outline-offset-2"
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden="true">
          <path d={wanted ? 'M4 3h2.6v10H4zM9.4 3H12v10H9.4z' : 'M5 2.8v10.4L13 8z'} />
        </svg>
      </button>
    </div>
  );
}

/** With `<source>` children the error fires on the last source and does not bubble, so it is listened for there. */
function FilmError({
  films,
  onError,
}: {
  films: readonly { current: HTMLVideoElement | null }[];
  onError: () => void;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the refs are stable for the life of the films
  useEffect(() => {
    const last = films.map((film) => film.current?.querySelector('source:last-of-type'));
    for (const source of last) source?.addEventListener('error', onError);
    return () => {
      for (const source of last) source?.removeEventListener('error', onError);
    };
  }, [onError]);
  return null;
}
