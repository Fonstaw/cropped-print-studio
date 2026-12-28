import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { ImagePlus, RotateCcw } from 'lucide-react';
import {
  defaultTransformFor,
  printHeightFrac,
  renderToContext,
  type PreparedBase,
  type PrintTransform,
  type Rgb,
  type SideId,
} from './engine';
import type { PrintLayer, SideMap } from './types';

interface Props {
  prep: PreparedBase;
  side: SideId;
  /** Native base size, shown in the stage header. */
  width: number;
  height: number;
  color: Rgb;
  print: PrintLayer | null;
  hasPrint: SideMap<boolean>;
  acrossPlacket: boolean;
  foldWrap: number;
  onSideChange: (side: SideId) => void;
  onTransformChange: (transform: PrintTransform) => void;
  onRequestPrint: () => void;
}

interface Point {
  x: number;
  y: number;
}

type Gesture =
  | { count: 1; px: number; py: number }
  | { count: 2; dist: number; angle: number; mx: number; my: number };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const SIDES: SideId[] = ['front', 'back'];

export default function Stage({
  prep,
  side,
  width,
  height,
  color,
  print,
  hasPrint,
  acrossPlacket,
  foldWrap,
  onSideChange,
  onTransformChange,
  onRequestPrint,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const printRef = useRef<PrintLayer | null>(print);
  const pointersRef = useRef<Map<number, Point>>(new Map());
  const gestureRef = useRef<Gesture | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [pulse, setPulse] = useState(false);

  // Keep the latest print available to the pointer handlers.
  useLayoutEffect(() => {
    printRef.current = print;
  }, [print]);

  // Draw the preview at working resolution.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== prep.width) canvas.width = prep.width;
    if (canvas.height !== prep.height) canvas.height = prep.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    renderToContext(ctx, prep, {
      color,
      print: print ? { asset: print.asset, transform: print.transform } : null,
      acrossPlacket: acrossPlacket && side === 'front',
      foldWrap,
    });
  }, [prep, color, print, side, acrossPlacket, foldWrap]);

  const assetId = print?.asset.id ?? null;
  useEffect(() => {
    if (!assetId) {
      setPulse(false);
      return;
    }
    setPulse(true);
    const t = window.setTimeout(() => setPulse(false), 1300);
    return () => window.clearTimeout(t);
  }, [assetId, side]);

  const hasLayer = !!print;
  useEffect(() => {
    if (!hasLayer) {
      pointersRef.current.clear();
      gestureRef.current = null;
      setInteracting(false);
    }
  }, [hasLayer]);

  const applyTransform = (next: PrintTransform) => {
    const cur = printRef.current;
    if (!cur) return;
    printRef.current = { ...cur, transform: next };
    onTransformChange(next);
  };

  const beginGesture = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 0 || !printRef.current) {
      gestureRef.current = null;
      return;
    }
    if (pts.length === 1) {
      gestureRef.current = { count: 1, px: pts[0].x, py: pts[0].y };
      return;
    }
    const [a, b] = pts;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    gestureRef.current = {
      count: 2,
      dist: Math.max(1, Math.hypot(dx, dy)),
      angle: Math.atan2(dy, dx),
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!printRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      wrapRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture is optional */
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    beginGesture();
    setInteracting(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.preventDefault();
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const cur = printRef.current;
    const g = gestureRef.current;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!cur || !g || !rect) return;
    const pts = Array.from(pointersRef.current.values());

    if (pts.length === 1 && g.count === 1) {
      // One finger: drag the print.
      const dx = pts[0].x - g.px;
      const dy = pts[0].y - g.py;
      g.px = pts[0].x;
      g.py = pts[0].y;
      if (dx !== 0 || dy !== 0) {
        const t = cur.transform;
        applyTransform({
          ...t,
          cx: clamp(t.cx + dx / rect.width, -0.2, 1.2),
          cy: clamp(t.cy + dy / rect.height, -0.2, 1.2),
        });
      }
      return;
    }

    if (pts.length >= 2 && g.count === 2) {
      // Two fingers: pinch to resize, twist to rotate, drag to move.
      const [a, b] = pts;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const scale = dist / g.dist;
      const dRot = wrapAngle(angle - g.angle);
      const t = cur.transform;
      applyTransform({
        ...t,
        widthFrac: clamp(t.widthFrac * scale, 0.03, 3),
        rotation: t.rotation + dRot,
        cx: clamp(t.cx + (mx - g.mx) / rect.width, -0.25, 1.25),
        cy: clamp(t.cy + (my - g.my) / rect.height, -0.25, 1.25),
      });
      g.dist = Math.max(1, dist);
      g.angle = angle;
      g.mx = mx;
      g.my = my;
      return;
    }

    beginGesture();
  };

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);
    try {
      wrapRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      setInteracting(false);
    } else {
      beginGesture();
    }
  };

  const resetPlacement = () => {
    const cur = printRef.current;
    if (!cur) return;
    applyTransform(defaultTransformFor(cur.asset, prep.width, prep.height, side));
  };

  const frameStyle: CSSProperties | undefined = print
    ? {
        left: `${print.transform.cx * 100}%`,
        top: `${print.transform.cy * 100}%`,
        width: `${print.transform.widthFrac * 100}%`,
        height: `${printHeightFrac(print.asset, print.transform.widthFrac, prep.width, prep.height) * 100}%`,
        transform: `translate(-50%, -50%) rotate(${print.transform.rotation}rad)`,
      }
    : undefined;

  const showFrame = !!print && (interacting || pulse);
  const sideLabel = side === 'front' ? 'Front' : 'Back';

  return (
    <section className="stage-card" aria-label="Mockup preview">
      <header className="stage-head">
        <div className="side-tabs" role="tablist" aria-label="Shirt side">
          {SIDES.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={side === s}
              className={`side-tab${side === s ? ' is-active' : ''}`}
              onClick={() => onSideChange(s)}
            >
              {s === 'front' ? 'Front' : 'Back'}
              {hasPrint[s] && <span className="tab-dot" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <span className="res-chip" title="Base photo size">
          {width} × {height} px
        </span>
      </header>

      <div
        ref={wrapRef}
        className={`canvas-wrap${print ? ' has-print' : ''}${interacting ? ' is-dragging' : ''}`}
        style={{ aspectRatio: `${prep.width} / ${prep.height}` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`${sideLabel} mockup preview. ${
            print
              ? 'Drag to move the print. Pinch with two fingers to resize, twist to rotate.'
              : 'No print yet. Add a transparent PNG to place your design.'
          }`}
        />
        {print && (
          <div className={`print-frame${showFrame ? ' is-visible' : ''}`} style={frameStyle} aria-hidden="true">
            <span className="frame-corner tl" />
            <span className="frame-corner tr" />
            <span className="frame-corner bl" />
            <span className="frame-corner br" />
          </div>
        )}

        {!print ? (
          <button type="button" className="stage-empty" onClick={onRequestPrint}>
            <ImagePlus size={16} strokeWidth={2.4} aria-hidden="true" />
            Add a PNG to the {side === 'front' ? 'front' : 'back'}
          </button>
        ) : (
          <div className="gesture-hint" aria-hidden="true">
            Drag · pinch to resize · twist to rotate
          </div>
        )}
      </div>

      <footer className="stage-foot">
        <span>
          {print
            ? 'Drag to move. Use two fingers to resize and rotate.'
            : 'Add a transparent PNG, then move and resize it here.'}
        </span>
        <button type="button" className="reset-btn" onClick={resetPlacement} disabled={!print}>
          <RotateCcw size={13} strokeWidth={2.4} aria-hidden="true" />
          Reset
        </button>
      </footer>
    </section>
  );
}
