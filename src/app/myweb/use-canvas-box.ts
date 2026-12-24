import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// The view-mode canvas fills the available rectangle with its aspect clamped to
// [3:4, 4:3], so only an extreme viewport is letterboxed, in its long direction.
export const CANVAS_MAX_ASPECT = 4 / 3;
export const CANVAS_MIN_ASPECT = 3 / 4;
// Edit mode's strip, as a fraction of the view height; the rest leaves room for
// the suggestion feed.
export const EDIT_HEIGHT_FRACTION = 0.6;

type CanvasDims = { width: number; viewH: number; editH: number };

// The largest aspect-clamped box in a `w`×`h` rectangle, plus the edit-mode
// height. Null before anything is measured.
export function fitAspectClamped(w: number, h: number): CanvasDims | null {
  if (w <= 0 || h <= 0) return null;
  const width = Math.min(w, h * CANVAS_MAX_ASPECT);
  const viewH = Math.min(h, w / CANVAS_MIN_ASPECT);
  return { width, viewH, editH: viewH * EDIT_HEIGHT_FRACTION };
}

// Space reserved below the canvas, matching the bottom padding of <Page>
// (components/page.tsx) so view mode never shows a vertical scrollbar.
const PAGE_PAD_REM = 2;

// The app's root font-size is 112.5%, so rem must resolve against the live value.
// The caller caches it, since getComputedStyle forces a style flush.
function rootFontPx(): number {
  if (typeof document === "undefined") return 16;
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

type CanvasBox = {
  // The full-width wrapper to measure.
  wrapRef: (el: HTMLDivElement | null) => void;
  // Null before the first measure.
  dims: CanvasDims | null;
  // False after the initial measure and resizes, so only mode toggles ease.
  animateHeight: boolean;
};

// Measures the wrapper's width and the space from its top to the viewport floor,
// and derives the aspect-clamped canvas dimensions.
export function useCanvasBox(): CanvasBox {
  const [avail, setAvail] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const lastAvailRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const [animateHeight, setAnimateHeight] = useState(false);
  const wrapElRef = useRef<HTMLDivElement | null>(null);
  const resizeObsRef = useRef<ResizeObserver | null>(null);
  const bottomReserveRef = useRef<number | null>(null);

  const measure = useCallback(() => {
    const el = wrapElRef.current;
    if (!el) return;
    if (bottomReserveRef.current === null) bottomReserveRef.current = PAGE_PAD_REM * rootFontPx();
    const w = el.clientWidth;
    const h = Math.max(0, window.innerHeight - el.getBoundingClientRect().top - bottomReserveRef.current);
    const prev = lastAvailRef.current;
    if (Math.abs(w - prev.w) < 0.5 && Math.abs(h - prev.h) < 0.5) return;
    lastAvailRef.current = { w, h };
    setAnimateHeight(false);
    setAvail({ w, h });
  }, []);

  // A callback ref, since the wrapper mounts only after WebGraph's loading
  // guards. The observer catches width changes; the window 'resize' listener
  // catches viewport height.
  const wrapRef = useCallback(
    (el: HTMLDivElement | null) => {
      resizeObsRef.current?.disconnect();
      wrapElRef.current = el;
      if (!el) {
        resizeObsRef.current = null;
        return;
      }
      measure();
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      resizeObsRef.current = ro;
    },
    [measure],
  );

  useEffect(() => {
    window.addEventListener("resize", measure);
    // Web fonts grow the header a few px after first paint, moving the wrapper's
    // top. (document.fonts is absent in jsdom.)
    document.fonts?.ready.then(() => measure());
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const dims = useMemo(() => fitAspectClamped(avail.w, avail.h), [avail]);

  // Re-arm the transition one frame after a measure commits.
  useEffect(() => {
    if (dims && !animateHeight) {
      const id = requestAnimationFrame(() => setAnimateHeight(true));
      return () => cancelAnimationFrame(id);
    }
  }, [dims, animateHeight]);

  return { wrapRef, dims, animateHeight };
}
