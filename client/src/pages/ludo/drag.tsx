import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { reducedMotion } from '../../prefs';

/*
 * Glisser-déposer au doigt comme à la souris (événements « pointer »), pour les dames et le Scrabble.
 * En dessous de 6 px, ce n'est pas un glissement : le clic normal prend le relais. Les deux gestes finissent
 * dans la même fonction du plateau, ils ne peuvent donc pas donner des résultats différents.
 */
export function useDrag({ start, drop, render }: { start?: (id: number) => void; drop: (id: number, target: HTMLElement | null) => void; render: (id: number) => ReactNode }) {
  const [ghost, setGhost] = useState<{ id: number; x: number; y: number; size: number } | null>(null);
  const live = useRef<{ id: number; x: number; y: number; size: number; moved: boolean; pointer: number } | null>(null);
  const justDragged = useRef(0);
  const cb = useRef({ start, drop });
  cb.current = { start, drop };

  useEffect(() => {
    const move = (e: globalThis.PointerEvent) => {
      const d = live.current;
      if (!d || e.pointerId !== d.pointer) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
        d.moved = true;
        cb.current.start?.(d.id);
      }
      e.preventDefault();
      setGhost({ id: d.id, x: e.clientX, y: e.clientY, size: d.size });
    };
    const end = (e: globalThis.PointerEvent) => {
      const d = live.current;
      if (!d || e.pointerId !== d.pointer) return;
      live.current = null;
      setGhost(null);
      if (!d.moved) return;
      justDragged.current = Date.now();
      const el = e.type === 'pointercancel' ? null : (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null);
      cb.current.drop(d.id, el?.closest<HTMLElement>('[data-cell], [data-rack]') ?? null);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  /** À poser sur chaque pièce déplaçable. */
  const handle = useCallback(
    (id: number) => ({
      style: { touchAction: 'none' as const },
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        const size = e.currentTarget.getBoundingClientRect().width;
        live.current = { id, x: e.clientX, y: e.clientY, size, moved: false, pointer: e.pointerId };
        // Le doigt « capture » l'élément de départ : on le libère pour savoir au-dessus de quoi il se trouve
        if (e.target instanceof Element && e.target.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
      },
    }),
    [],
  );
  return {
    handle,
    dragging: ghost?.id ?? null,
    /** Vrai juste après un glissement : le clic qui suit doit être ignoré. */
    wasDrag: () => Date.now() - justDragged.current < 250,
    ghost: ghost && (
      <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y, width: ghost.size, height: ghost.size }} aria-hidden>
        {render(ghost.id)}
      </div>
    ),
  };
}

/** Flèches du clavier dans une grille de boutons `data-cell` (Entrée ou Espace joue la case). */
export function arrowKeys(cols: number, flip = false) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]');
    if (!step || !cell) return;
    e.preventDefault();
    let i = Number(cell.dataset.cell);
    for (let k = 0; k < cols; k++) {
      const from = i;
      i += flip ? -step : step;
      if (Math.abs(step) === 1 && Math.floor(i / cols) !== Math.floor(from / cols)) return;
      const next = e.currentTarget.querySelector<HTMLButtonElement>(`[data-cell="${i}"]`);
      if (!next) return;
      if (!next.disabled) return next.focus();
    }
  };
}

/** Fait glisser une pièce le long de son trajet, étape par étape. */
export function slide(el: Element | null | undefined, path: [number, number][], ms = 170) {
  if (!el || path.length < 2 || reducedMotion()) return;
  const [ex, ey] = path[path.length - 1];
  el.animate(
    path.map(([x, y]) => ({ transform: `translate(${(x - ex) * 100}%, ${(y - ey) * 100}%)` })),
    { duration: ms * (path.length - 1) + 60, easing: 'ease-in-out' },
  );
}
