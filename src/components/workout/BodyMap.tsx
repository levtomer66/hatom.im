'use client';

// Body map for the My Body tab, drawn from the owner's anatomy diagram
// (public/workout/body/body-map.webp: female and male, front / side / back).
//
// body-map-labels.png is the same picture as a label map: each pixel's grey
// value / 16 is the muscle group under it (1–11 in MUSCLE_GROUPS order,
// 12 = skin/hair, 0 = background). It was cut from the diagram's own colours.
// The page repaints every group's pixels in its status colour, keeping the
// diagram's shading, and reads the label map to know what was tapped.
//
// Turning: drag sideways or use the buttons. Front → side → back → the side
// mirrored, with a quick squash so the swap reads as a turn.

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MUSCLE_GROUPS, type MuscleGroupId } from '@/lib/workout-body';
import type { BodySex } from '@/types/workout';

export type { BodySex };
type ViewKind = 'front' | 'side' | 'back';

interface Props {
  sex: BodySex;
  colors: Record<MuscleGroupId, string>;
  counts: Record<MuscleGroupId, number>;
  // When given, each chip is a recovery ring (fills clockwise to 100 %, the
  // % inside) instead of the set count; the set count stays in the colour.
  rings?: Record<MuscleGroupId, { pct: number; color: string }> | null;
  ringLabel?: string;
  labels: Record<MuscleGroupId, string>;
  selected: MuscleGroupId | null;
  onSelect: (g: MuscleGroupId) => void;
  frontLabel: string;
  sideLabel: string;
  backLabel: string;
  hint: string;
}

const SRC = '/workout/body/body-map.webp';
const LABELS = '/workout/body/body-map-labels.png';
const NEUTRAL = 12;
// Column of each figure in the diagram (both files are 1536 × 875; keep
// x + w inside 1536).
const VIEWS: Record<BodySex, Record<ViewKind, { x: number; w: number }>> = {
  female: { front: { x: 28, w: 278 }, side: { x: 342, w: 141 }, back: { x: 500, w: 267 } },
  male: { front: { x: 796, w: 291 }, side: { x: 1102, w: 150 }, back: { x: 1262, w: 274 } },
};
// The four steps of a turn: the side view is shown mirrored on the way back.
const TURN: { view: ViewKind; mirror: boolean }[] = [
  { view: 'front', mirror: false },
  { view: 'side', mirror: false },
  { view: 'back', mirror: false },
  { view: 'side', mirror: true },
];
// Limbs come in pairs: their count chip sits on the figure's right-hand one.
const PAIRED = new Set<MuscleGroupId>(['shoulders', 'biceps', 'triceps', 'forearms', 'quads', 'hamstrings', 'calves']);
const MIN_PIXELS = 250;   // smaller slivers of a group get no chip
// Which counts each view shows, so a group seen edge-on doesn't put its chip
// on top of another's (the back's lats show at the edges of the front view).
const CHIPS: Record<ViewKind, MuscleGroupId[]> = {
  front: ['shoulders', 'chest', 'biceps', 'forearms', 'abs', 'glutes', 'quads', 'calves'],
  side: ['shoulders', 'chest', 'triceps', 'forearms', 'abs', 'glutes', 'quads', 'hamstrings', 'calves'],
  back: ['shoulders', 'back', 'triceps', 'forearms', 'glutes', 'hamstrings', 'calves'],
};

interface Sheet { w: number; h: number; photo: Uint8ClampedArray; labels: Uint8Array }

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function pixels(img: HTMLImageElement): ImageData {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

// The two images are fetched and decoded once per page load and kept here,
// so a remount (switching tabs, a refresh of the week) paints at once. The
// page calls preloadBodyMap() when its module loads, before the user and the
// week's data are in.
const SHEET_W = 1536;
const SHEET_H = 875;
let sheetPromise: Promise<Sheet> | null = null;
let sheetReady: Sheet | null = null;

export function preloadBodyMap(): Promise<Sheet> {
  if (!sheetPromise) {
    sheetPromise = Promise.all([loadImage(SRC), loadImage(LABELS)]).then(([photo, lab]) => {
      const p = pixels(photo);
      const l = pixels(lab);
      const labels = new Uint8Array(l.width * l.height);
      for (let i = 0; i < labels.length; i++) labels[i] = Math.round(l.data[i * 4] / 16);
      sheetReady = { w: p.width, h: p.height, photo: p.data, labels };
      return sheetReady;
    });
    sheetPromise.catch(() => { sheetPromise = null; });
  }
  return sheetPromise;
}

// A chip as a ring: empty = just trained, full = fresh, the % inside.
function RecoveryRing({ pct, color }: { pct: number; color: string }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 36 36" className="body-ring-chip" aria-hidden>
      <circle cx="18" cy="18" r="17.5" fill="rgba(10,10,10,0.86)" />
      <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="3.5" />
      <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round"
        strokeDasharray={`${(c * Math.max(0, Math.min(100, pct))) / 100} ${c}`} transform="rotate(-90 18 18)" />
      <text x="18" y="18" textAnchor="middle" dominantBaseline="central" fontSize={pct >= 100 ? 10 : 11} fontWeight="700" fill="#fff">
        {pct}
      </text>
    </svg>
  );
}

export default function BodyMap(props: Props) {
  const { sex, colors, counts, rings, ringLabel, labels, selected, onSelect, frontLabel, sideLabel, backLabel, hint } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Starts null on the server and in the first client render (so hydration
  // matches); an already-decoded sheet is picked up before the first paint.
  const [sheet, setSheet] = useState<Sheet | null>(null);
  useLayoutEffect(() => { if (sheetReady) setSheet(sheetReady); }, []);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState(0);        // index into TURN
  const [turning, setTurning] = useState(false);

  useEffect(() => {
    if (sheet) return;
    let cancelled = false;
    preloadBodyMap()
      .then((s) => { if (!cancelled) setSheet(s); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [sheet]);

  const { view, mirror } = TURN[step];
  const rect = VIEWS[sex][view];

  // Per view: each group's mean brightness (to keep the diagram's shading
  // when repainting) and where its count chip goes.
  const stats = useMemo(() => {
    if (!sheet) return null;
    const n = MUSCLE_GROUPS.length;
    const sum = new Float64Array(n + 1);
    const cnt = new Float64Array(n + 1);
    const ax = new Float64Array(n + 1);
    const ay = new Float64Array(n + 1);
    const ac = new Float64Array(n + 1);
    const half = rect.w / 2;
    for (let y = 0; y < sheet.h; y++) {
      for (let x = 0; x < rect.w; x++) {
        const i = y * sheet.w + rect.x + x;
        const g = sheet.labels[i];
        if (!(g >= 1 && g <= n)) continue;
        const p = i * 4;
        sum[g] += luma(sheet.photo[p], sheet.photo[p + 1], sheet.photo[p + 2]);
        cnt[g]++;
        // The figure's right-hand side is the viewer's left from the front.
        const onAnchorSide = view === 'side' || !PAIRED.has(MUSCLE_GROUPS[g - 1].id) || x < half;
        if (onAnchorSide) { ax[g] += x; ay[g] += y; ac[g]++; }
      }
    }
    const mean = Array.from(sum, (s, g) => (cnt[g] ? s / cnt[g] : 1));
    const anchors = MUSCLE_GROUPS.map((grp, k) => {
      const g = k + 1;
      if (ac[g] < MIN_PIXELS || !CHIPS[view].includes(grp.id)) return null;
      const x = ax[g] / ac[g];
      return { id: grp.id, x: mirror ? rect.w - x : x, y: ay[g] / ac[g] };
    }).filter(Boolean) as { id: MuscleGroupId; x: number; y: number }[];
    return { mean, anchors };
  }, [sheet, rect, view, mirror]);

  // Paint the current view.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sheet || !stats) return;
    canvas.width = rect.w;
    canvas.height = sheet.h;
    const ctx = canvas.getContext('2d')!;
    const out = ctx.createImageData(rect.w, sheet.h);
    const rgb = MUSCLE_GROUPS.map((g) => hexRgb(colors[g.id]));
    const sel = selected ? MUSCLE_GROUPS.findIndex((g) => g.id === selected) + 1 : -1;
    for (let y = 0; y < sheet.h; y++) {
      for (let x = 0; x < rect.w; x++) {
        const src = y * sheet.w + rect.x + x;
        const dx = mirror ? rect.w - 1 - x : x;
        const o = (y * rect.w + dx) * 4;
        const p = src * 4;
        const r = sheet.photo[p], gg = sheet.photo[p + 1], b = sheet.photo[p + 2];
        const g = sheet.labels[src];
        if (g >= 1 && g < NEUTRAL) {
          // Status colour × the pixel's brightness relative to its muscle:
          // fibres and shadows survive the repaint.
          let k = luma(r, gg, b) / stats.mean[g];
          k = Math.max(0.45, Math.min(1.35, k)) * (g === sel ? 1.18 : 1);
          const c = rgb[g - 1];
          out.data[o] = Math.min(255, c[0] * k);
          out.data[o + 1] = Math.min(255, c[1] * k);
          out.data[o + 2] = Math.min(255, c[2] * k);
        } else if (g === 0) {
          // Background: black, which also drops the diagram's guide lines.
          out.data[o] = 0; out.data[o + 1] = 0; out.data[o + 2] = 0;
        } else {
          out.data[o] = r; out.data[o + 1] = gg; out.data[o + 2] = b;
        }
        out.data[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, [sheet, stats, rect, mirror, colors, selected]);

  const turn = (to: number) => {
    const next = ((to % 4) + 4) % 4;
    if (next === step) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setStep(next); return; }
    setTurning(true);
    window.setTimeout(() => { setStep(next); setTurning(false); }, 140);
  };

  // Drag sideways to turn; a press that barely moves is a tap.
  const drag = useRef<{ x: number; y: number; moved: number; id: number } | null>(null);
  const pick = (clientX: number, clientY: number): MuscleGroupId | null => {
    const canvas = canvasRef.current;
    if (!canvas || !sheet) return null;
    const r = canvas.getBoundingClientRect();
    let x = Math.floor(((clientX - r.left) / r.width) * rect.w);
    const y = Math.floor(((clientY - r.top) / r.height) * sheet.h);
    if (x < 0 || y < 0 || x >= rect.w || y >= sheet.h) return null;
    if (mirror) x = rect.w - 1 - x;
    const g = sheet.labels[y * sheet.w + rect.x + x];
    return g >= 1 && g < NEUTRAL ? MUSCLE_GROUPS[g - 1].id : null;
  };

  return (
    <div className="body-map">
      <div
        className="body-map-stage"
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d && d.id === e.pointerId) {
            const dx = e.clientX - d.x;
            d.moved = Math.max(d.moved, Math.abs(dx), Math.abs(e.clientY - d.y));
            if (Math.abs(dx) > 45) {
              turn(step + (dx < 0 ? 1 : -1));
              d.x = e.clientX;
            }
          } else if (e.pointerType === 'mouse' && canvasRef.current) {
            canvasRef.current.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : 'grab';
          }
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && d.moved < 6) {
            const g = pick(e.clientX, e.clientY);
            if (g) onSelect(g);
          }
        }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {failed && <p className="body-muted body-map-error">{hint}</p>}
        <div className={`body-figure${turning ? ' is-turning' : ''}`} style={{ aspectRatio: `${rect.w} / ${sheet?.h ?? SHEET_H}` }}>
          {!sheet && (
            // Until the label map is decoded: the diagram itself, greyed out,
            // so the figure never blinks out on a refresh.
            <div
              className="body-map-placeholder"
              aria-hidden
              style={{
                backgroundImage: `url(${SRC})`,
                backgroundSize: `${(SHEET_W / rect.w) * 100}% 100%`,
                backgroundPositionX: `${(rect.x / (SHEET_W - rect.w)) * 100}%`,
                transform: mirror ? 'scaleX(-1)' : undefined,
              }}
            />
          )}
          <canvas ref={canvasRef} className="body-map-canvas" aria-label={hint} style={sheet ? undefined : { visibility: 'hidden' }} />
          {stats?.anchors.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`body-chip${rings ? ' body-chip-ring' : ''}${selected === a.id ? ' is-selected' : ''}`}
              style={{
                left: `${(a.x / rect.w) * 100}%`,
                top: `${(a.y / (sheet?.h ?? SHEET_H)) * 100}%`,
                borderColor: rings ? undefined : colors[a.id],
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={() => onSelect(a.id)}
              aria-label={rings
                ? `${labels[a.id]}: ${counts[a.id]} · ${ringLabel ?? ''} ${rings[a.id].pct}%`
                : `${labels[a.id]}: ${counts[a.id]}`}
            >
              {rings ? <RecoveryRing pct={rings[a.id].pct} color={rings[a.id].color} /> : counts[a.id]}
            </button>
          ))}
        </div>
      </div>
      <div className="body-map-controls" role="group">
        {([[0, frontLabel], [1, sideLabel], [2, backLabel]] as [number, string][]).map(([s, label]) => (
          <button key={s} type="button" className={`body-seg${TURN[step].view === TURN[s].view ? ' active' : ''}`}
            onClick={() => turn(s)}>{label}</button>
        ))}
      </div>
      <p className="body-map-hint">{hint}</p>
    </div>
  );
}
