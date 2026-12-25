import './side-ornaments.css';

export interface SideOrnamentsProps {
  /** `sheet` for a page that is itself an opaque sheet as wide as the editorial grid. */
  measure?: 'sheet';
}

/**
 * Hoa lam lotus pond (left) and apricot branch with swallows (right) in the empty gutters of wide screens,
 * or a narrow chrysanthemum scroll when the gutters are slim. Pure decoration behind the content: place it
 * in a `relative` host. The art comes from `scripts/brand/make-side-ornaments.mjs`.
 */
export function SideOrnaments({ measure }: SideOrnamentsProps) {
  return (
    <div className="side-ornaments" data-measure={measure} aria-hidden="true">
      <span className="side-ornament" data-side="left" />
      <span className="side-ornament" data-side="right" />
    </div>
  );
}
