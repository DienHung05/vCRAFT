import type { ProductFigureKind } from '@vcraft/ui';
import { plain, presetKindOf } from '@/features/catalog/preset-figure';

/** The shapes the journey films exist for (`tooling/pottery-film`). `other` is the squat pot fallback. */
export const PIECE_KINDS = ['bowl', 'vase', 'cup', 'plate', 'jar', 'other'] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

/** Which silhouette stands in for a placeholder figure kind: an incense burner is a jar, a tea set is not one shape. */
export function pieceKindOfFigure(kind: ProductFigureKind): PieceKind {
  switch (kind) {
    case 'bowl':
    case 'vase':
    case 'cup':
    case 'plate':
    case 'jar':
      return kind;
    case 'incense':
      return 'jar';
    default:
      return 'other';
  }
}

/** The silhouette for a product, chosen from its category and name exactly as the placeholder figure is. */
export function pieceKindOf(category: string | undefined, name: string): PieceKind {
  return pieceKindOfFigure(presetKindOf(category, name));
}

/** The glazes the films show on the finished piece; every earlier stage looks the same whatever the glaze will be. */
export const GLAZE_KINDS = ['lam', 'trang', 'ngoc', 'nau', 'hoanau', 'ran'] as const;
export type GlazeKind = (typeof GLAZE_KINDS)[number];

/** First matching rule wins: "men hoa nâu" is brown brushwork on cream, "men nâu" a brown glaze. */
const GLAZE_RULES: readonly [RegExp, GlazeKind][] = [
  [/\bhoa nau\b/, 'hoanau'],
  [/\bnau\b/, 'nau'],
  [/\bran\b/, 'ran'],
  [/\bngoc\b/, 'ngoc'],
  [/\btrang\b/, 'trang'],
  [/\b(lam|sen|hoa lam)\b/, 'lam'],
];

/** The glaze named in the product's own name; plain ivory white when it names none. */
export function glazeKindOf(name: string): GlazeKind {
  const text = plain(name);
  return GLAZE_RULES.find(([rule]) => rule.test(text))?.[1] ?? 'trang';
}
