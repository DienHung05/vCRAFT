'use client';

import type { JournalStage } from '@vcraft/domain';
import { cn } from '@vcraft/ui';
import { useEffect, useState } from 'react';
import { FilmSources } from '@/experience/hero-vase/hero-film';
import type { GlazeKind, PieceKind } from './piece-shapes';

/**
 * The film of one stage. Only the opened kiln depends on the glaze: until the fire has been through it, every
 * piece is the same clay, the same grey-black brushwork and the same chalky coat.
 */
export function stageFilm(kind: PieceKind, glaze: GlazeKind, stage: JournalStage): string {
  return stage === 'finish' ? `pieces/${kind}-finish-${glaze}` : `pieces/${kind}-${stage}`;
}

/**
 * The piece taking shape (GH#300), as short path-traced films (`tooling/pottery-film`). The server renders a still
 * of the finished piece. While the story runs, `stage` names the stage in focus: its film plays once over the one
 * before it and holds its last frame, so there is no motion left on screen after a few seconds. A film that cannot
 * play leaves whatever is under it. Decorative: the stage is named in the text beside it.
 */
export function PieceFigure({
  kind,
  glaze,
  stage,
  className,
}: {
  kind: PieceKind;
  glaze: GlazeKind;
  /** The stage in focus; without it only the still shows. */
  stage?: JournalStage | undefined;
  className?: string;
}) {
  const film = stage && stageFilm(kind, glaze, stage);
  // The film in focus and the one it dissolves from.
  const [reel, setReel] = useState<readonly { id: number; film: string }[]>([]);
  const [ready, setReady] = useState(-1);

  useEffect(() => {
    if (!film) {
      setReel([]);
      return;
    }
    setReel((shown) => {
      const last = shown.at(-1);
      return last?.film === film ? shown : [...shown.slice(-1), { id: (last?.id ?? 0) + 1, film }];
    });
  }, [film]);

  return (
    <div className={cn('piece', className)} aria-hidden="true">
      {/* biome-ignore lint/performance/noImgElement: a small still, already encoded at the size it is shown */}
      <img
        src={`/films/${stageFilm(kind, glaze, 'finish')}.webp`}
        alt=""
        width={480}
        height={600}
        decoding="async"
      />
      {reel.map(({ id, film: name }) => (
        <video
          key={id}
          data-film={name}
          data-ready={id <= ready || undefined}
          muted
          autoPlay
          playsInline
          preload="auto"
          tabIndex={-1}
          onLoadedData={() => setReady((seen) => Math.max(seen, id))}
        >
          <FilmSources name={name} />
        </video>
      ))}
    </div>
  );
}
