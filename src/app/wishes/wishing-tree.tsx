"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * Self-contained wishing tree SVG component.
 *
 * The static tree (trunk, branches, foliage) is generated once at module
 * load from a seeded LCG — identical on every render. Wish cards hang at
 * fixed positions; entering wishes play the hanging animation, departing
 * wishes play the unhanging animation and are removed from the DOM only
 * after the animation completes. Positions are stable per wish ID.
 */

// ── Geometry ─────────────────────────────────────────────────────────────

/** [x, y, rotateDeg] — 10 card hang positions in the 560×465 viewBox */
export const WISH_POSITIONS: [number, number, number][] = [
  [117, 166, -7],
  [201, 105, 5],
  [294, 76, -6],
  [392, 126, 7],
  [441, 207, 8],
  [227, 230, -5],
  [338, 203, -5],
  [143, 258, 4],
  [300, 275, 3],
  [91, 115, -5],
];

// ── Foliage (computed once at module load) ────────────────────────────────

const DENSITY = 33;

const GREENS = ["#a3b993", "#bac9a1", "#c9d6ad", "#91ad8b", "#b3c5ad", "#d4dcb7", "#789a7f", "#e0dfb5"] as const;

const CLUSTERS: [number, number, number, number][] = [
  [116, 169, 65, 54],
  [166, 110, 62, 57],
  [238, 81, 62, 54],
  [307, 78, 65, 49],
  [379, 108, 66, 56],
  [435, 164, 61, 62],
  [379, 225, 70, 48],
  [190, 208, 69, 55],
  [275, 153, 91, 72],
  [270, 230, 67, 41],
];

// LCG matching the reference (seed 181)
let _s = 181;
function rand(): number {
  _s = (_s * 16807) % 2147483647;
  return (_s - 1) / 2147483646;
}

type Leaf = { d: string; t: string; fill: string; opacity: number };
type ClusterBg = { cx: number; cy: number; rx: number; ry: number; fill: string };

const _clusterBg: ClusterBg[] = [];
const _backLeaves: Leaf[] = [];
const _frontLeaves: Leaf[] = [];

for (let ci = 0; ci < CLUSTERS.length; ci++) {
  const [cx, cy, rx, ry] = CLUSTERS[ci];
  _clusterBg.push({ cx, cy, rx: rx * 0.89, ry: ry * 0.89, fill: GREENS[ci % GREENS.length] });

  // Loop 100 iterations to advance RNG identically to reference; only place first DENSITY leaves
  for (let j = 0; j < 100; j++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const x = cx + Math.cos(a) * r * rx;
    const y = cy + Math.sin(a) * r * ry;
    const l = 8 + rand() * 13;
    const w = 4 + rand() * 6;
    const rot = rand() * 180;
    const fill = GREENS[Math.floor(rand() * GREENS.length)];
    const opacity = 0.52 + rand() * 0.43;

    if (j >= DENSITY) continue;

    const hl = l / 2;
    const d = `M${(-hl).toFixed(2)} 0 Q0 ${(-w).toFixed(2)} ${hl.toFixed(2)} 0 Q0 ${w.toFixed(2)} ${(-hl).toFixed(2)} 0`;
    const t = `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rot.toFixed(2)})`;
    (j < DENSITY * 0.56 ? _backLeaves : _frontLeaves).push({ d, t, fill, opacity });
  }
}

// Grass (must come after clusters to advance RNG to the same state as reference)
const _grass: string[] = [];
for (let i = 0; i < 19; i++) {
  const x = 192 + rand() * 178;
  const y = 398 + rand() * 8;
  _grass.push(
    `M${x.toFixed(2)} ${y.toFixed(2)} q-1 -6 ${(rand() * 10 - 5).toFixed(2)} ${(-4 - rand() * 8).toFixed(2)}`,
  );
}

// ── Branch paths ──────────────────────────────────────────────────────────

const BRANCH_PATHS: [number, string][] = [
  [10, "M280 393 Q288 339 278 286 Q272 231 283 151"],
  [6, "M279 310 Q244 276 206 254 Q160 222 134 160"],
  [5, "M280 285 Q328 253 359 212 Q381 177 422 150"],
  [4.5, "M279 240 Q238 210 216 159 Q200 125 166 104"],
  [4, "M282 209 Q323 178 334 133 Q346 104 371 83"],
  [3, "M283 166 Q269 128 281 84 Q287 58 298 38"],
  [
    2.3,
    "M204 253 Q154 255 111 222 Q91 204 74 177 M171 220 Q190 184 175 160 M217 160 Q176 149 149 130 M235 195 Q254 161 244 129 M359 212 Q400 224 449 195 M329 246 Q351 266 387 262 M379 182 Q370 146 390 122 M334 133 Q307 115 315 87 M278 127 Q252 111 238 76",
  ],
];

// ── Card paper colors ─────────────────────────────────────────────────────

const PAPERS = ["#f1e4c6", "#e5dcee", "#f1d9d2", "#dce8ec", "#e9edce", "#f0e2cf"] as const;

// ── Types ─────────────────────────────────────────────────────────────────

export type WishTreeItem = { id: string; title: string };

type SlotPhase = "entering" | "stable" | "exiting";

interface Slot {
  wish: WishTreeItem;
  posIndex: number;
  phase: SlotPhase;
}

// ── Component ─────────────────────────────────────────────────────────────

export function WishingTree({
  wishes,
  onWishClick,
  className = "",
  bare = false,
}: {
  wishes: WishTreeItem[];
  onWishClick: (wish: WishTreeItem) => void;
  className?: string;
  bare?: boolean;
}) {
  const rawId = useId();
  // useId returns e.g. ":r0:" — strip non-alphanumeric for valid SVG id tokens
  const uid = `wt${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;

  const [slots, setSlots] = useState<Slot[]>(() =>
    wishes.slice(0, WISH_POSITIONS.length).map((w, i) => ({
      wish: w,
      posIndex: i,
      phase: "stable" as SlotPhase,
    })),
  );

  // Keep a ref to the latest wishes so exit-completion callbacks can fill freed positions.
  const wishesRef = useRef(wishes);
  useEffect(() => {
    wishesRef.current = wishes;
  });

  useEffect(() => {
    setSlots((prev) => {
      const newById = new Map(wishes.slice(0, WISH_POSITIONS.length).map((w) => [w.id, w]));
      const prevIds = new Set(prev.map((s) => s.wish.id));

      let changed = false;

      const updated: Slot[] = prev.map((slot) => {
        // Let exiting slots finish their animation untouched.
        if (slot.phase === "exiting") return slot;
        const newWish = newById.get(slot.wish.id);
        if (!newWish) {
          changed = true;
          return { ...slot, phase: "exiting" as SlotPhase };
        }
        if (newWish.title !== slot.wish.title) {
          changed = true;
          return { ...slot, wish: newWish };
        }
        return slot;
      });

      const occupied = new Set(updated.map((s) => s.posIndex));

      for (const wish of wishes.slice(0, WISH_POSITIONS.length)) {
        if (prevIds.has(wish.id)) continue;
        let pos = 0;
        while (occupied.has(pos) && pos < WISH_POSITIONS.length) pos++;
        if (pos >= WISH_POSITIONS.length) break;
        changed = true;
        updated.push({ wish, posIndex: pos, phase: "entering" });
        occupied.add(pos);
      }

      // Bail out if nothing changed so we don't trigger a spurious re-render.
      return changed ? updated : prev;
    });
  }, [wishes]);

  const svgNode = (
    // A group, not an img: an img's children are presentational, which would
    // hide the wish buttons from assistive tech.
    // biome-ignore lint/a11y/useSemanticElements: an <svg> cannot be a <fieldset>
    <svg viewBox="0 0 560 465" aria-label="Wishing Tree" role="group" style={{ display: "block", width: "100%" }}>
      <defs>
        <radialGradient id={`${uid}-halo`}>
          <stop stopColor="#d9e5b7" stopOpacity={0.22} />
          <stop offset="1" stopColor="#d9e5b7" stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${uid}-trunk`}>
          <stop stopColor="#81927a" />
          <stop offset="1" stopColor="#a8b49a" />
        </linearGradient>
        <linearGradient id={`${uid}-paper`} x2="0.8" y2="1">
          <stop stopColor="#fff" stopOpacity={0.34} />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
      </defs>

      {/* Background halo */}
      <ellipse cx={280} cy={205} rx={250} ry={204} fill={`url(#${uid}-halo)`} />

      {/* Canopy — back layer */}
      <g className="wt-canopy">
        {_clusterBg.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static decorative foliage, never reorders
          <ellipse key={i} cx={c.cx} cy={c.cy} rx={c.rx} ry={c.ry} fill={c.fill} opacity={0.18} />
        ))}
        {_backLeaves.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static decorative foliage, never reorders
          <path key={i} d={l.d} transform={l.t} fill={l.fill} opacity={l.opacity} />
        ))}
      </g>

      {/* Branches */}
      <g fill="none" stroke="#8f9c82" strokeLinecap="round">
        {BRANCH_PATHS.map(([w, d], i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static branch paths, never reorders
          <path key={i} d={d} strokeWidth={w} />
        ))}
      </g>

      {/* Canopy — front layer */}
      <g className="wt-canopy">
        {_frontLeaves.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static decorative foliage, never reorders
          <path key={i} d={l.d} transform={l.t} fill={l.fill} opacity={l.opacity} />
        ))}
      </g>

      {/* Trunk (filled shape) */}
      <path
        fill={`url(#${uid}-trunk)`}
        d="M264 385 Q277 347 274 316 Q288 347 294 385 Q300 395 318 398 Q286 399 278 395 Q259 400 241 398 Q258 393 264 385"
      />

      {/* Ground shadow */}
      <ellipse cx={280} cy={405} rx={107} ry={8} fill="#829477" opacity={0.1} />

      {/* Grass */}
      <g stroke="#92a38a" strokeLinecap="round" opacity={0.55}>
        {_grass.map((d, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static decorative foliage, never reorders
          <path key={i} d={d} fill="none" strokeWidth={0.8} />
        ))}
      </g>

      {/* Wish cards */}
      <g>
        {slots.map((slot) => {
          const [x, y, r] = WISH_POSITIONS[slot.posIndex];
          return (
            <WishCard
              key={slot.wish.id}
              wish={slot.wish}
              x={x}
              y={y}
              r={r}
              index={slot.posIndex}
              uid={uid}
              onWishClick={onWishClick}
              phase={slot.phase}
              onAnimationDone={() => {
                if (slot.phase === "entering") {
                  setSlots((p) =>
                    p.map((s) =>
                      s.wish.id === slot.wish.id && s.phase === "entering" ? { ...s, phase: "stable" } : s,
                    ),
                  );
                } else if (slot.phase === "exiting") {
                  setSlots((p) => {
                    const remaining = p.filter((s) => s.wish.id !== slot.wish.id);
                    // Fill any wishes that were waiting because all positions were occupied.
                    const prevIds = new Set(remaining.map((s) => s.wish.id));
                    const occupied = new Set(remaining.map((s) => s.posIndex));
                    for (const w of wishesRef.current.slice(0, WISH_POSITIONS.length)) {
                      if (prevIds.has(w.id)) continue;
                      let pos = 0;
                      while (occupied.has(pos) && pos < WISH_POSITIONS.length) pos++;
                      if (pos >= WISH_POSITIONS.length) break;
                      remaining.push({ wish: w, posIndex: pos, phase: "entering" });
                      occupied.add(pos);
                    }
                    return remaining;
                  });
                }
              }}
            />
          );
        })}
      </g>

      {/* Golden sparkles */}
      <g fill="#c9aa6c" opacity={0.8}>
        <circle cx={91} cy={83} r={2} />
        <circle cx={458} cy={101} r={2} />
        <circle cx={480} cy={249} r={1.6} />
        <circle cx={59} cy={255} r={1.5} />
        <path
          stroke="#c9aa6c"
          strokeWidth={0.8}
          fill="none"
          d="M186 43v10m-5-5h10 M416 56v8m-4-4h8 M471 162v8m-4-4h8"
        />
      </g>
    </svg>
  );

  return bare ? (
    <div className={`mx-auto w-full max-w-[730px] ${className}`}>{svgNode}</div>
  ) : (
    <div className={`wt-container ${className}`}>{svgNode}</div>
  );
}

function WishCard({
  wish,
  x,
  y,
  r,
  index,
  uid,
  onWishClick,
  phase,
  onAnimationDone,
}: {
  wish: WishTreeItem;
  x: number;
  y: number;
  r: number;
  index: number;
  uid: string;
  onWishClick: (wish: WishTreeItem) => void;
  phase: SlotPhase;
  onAnimationDone: () => void;
}) {
  // Word-wrap title into lines of ≤12 chars (font-size 12 fills the 86-unit card at ~12–13 chars)
  const lines: string[] = [""];
  for (const word of wish.title.split(" ")) {
    const j = lines.length - 1;
    const candidate = `${lines[j]} ${word}`.trim();
    if (candidate.length > 12 && lines[j]) lines.push(word);
    else lines[j] = candidate;
  }
  const displayLines = lines.slice(0, 2);
  const hasMore = lines.length > 2;

  const motionClass = [
    "wish-motion",
    "wt-wish-tag",
    phase === "entering" ? "hanging" : "",
    phase === "exiting" ? "unhanging" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    // Outer group: static position only — never animated
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      {/* Inner group: animation pivot at (0,0) — the string attachment point */}
      {/* biome-ignore lint/a11y/useSemanticElements: SVG <g> cannot be replaced with <button> */}
      <g
        className={motionClass}
        tabIndex={phase === "exiting" ? -1 : 0}
        role="button"
        aria-label={wish.title}
        onClick={() => onWishClick(wish)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onWishClick(wish);
          }
        }}
        onAnimationEnd={onAnimationDone}
      >
        {/* String */}
        <path d="M0 -8 Q-5 5 0 16" stroke="#8b9c80" strokeWidth={0.9} fill="none" />
        {/* Card shadow */}
        <rect x={-41} y={19} width={86} height={52} rx={3} fill="#42583c" opacity={0.09} />
        {/* Card face */}
        <rect
          x={-43}
          y={16}
          width={86}
          height={51}
          rx={3}
          fill={PAPERS[index % PAPERS.length]}
          stroke="#89987840"
          strokeWidth={0.5}
          className="wt-card"
        />
        {/* Paper sheen */}
        <rect x={-43} y={16} width={86} height={51} rx={3} fill={`url(#${uid}-paper)`} />
        {/* Hole */}
        <circle cx={0} cy={20} r={1.6} fill="#a1a28c" />
        {/* Title text */}
        {displayLines.map((line, j) => (
          <text
            key={j === 0 ? `first-${line}` : `second-${line}`}
            x={0}
            y={38 + j * 14}
            textAnchor="middle"
            fill="#57634d"
            fontSize={12}
            fontFamily="Georgia, serif"
            pointerEvents="none"
          >
            {j === 1 && hasMore ? `${line.slice(0, 12)}…` : line.slice(0, 13)}
          </text>
        ))}
        {/* Bottom curl */}
        <path d="M-7 58 Q0 55 7 58" stroke="#9ba587" strokeWidth={0.6} fill="none" opacity={0.6} />
      </g>
    </g>
  );
}
