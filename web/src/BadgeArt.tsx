/**
 * 배지 그림 (SVG) — 에나멜 핀 느낌.
 * 둥근 육각 금속 테두리 + 금박 점이 박힌 바탕 + 광택 있는 에나멜 도형 + 음각 숫자 + 아래 금속 띠.
 * 색: 에나멜은 강조 1순위(#0C2790)와 그 밝은 톤, 강조 2순위(#F2CC54). 테두리 금속은 등급(동·은·금)별.
 */
import { useId } from "react";
import type { Badge, BadgeKind, Tier } from "./badges";

const METAL: Record<Tier, { dark: string; mid: string; light: string; ink: string }> = {
  bronze: { dark: "#8f5a33", mid: "#d79a6c", light: "#f6d2b3", ink: "#5a361b" },
  silver: { dark: "#6f7789", mid: "#b9c0cd", light: "#f3f5f9", ink: "#3c4352" },
  gold: { dark: "#9c7418", mid: "#e0b94f", light: "#fbeaa6", ink: "#5c440a" },
};
const NAVY = "#0c2790", NAVY_2 = "#3d58c4", NAVY_3 = "#8fa2ea", YELLOW = "#f2cc54";

/** 모서리가 둥근 뾰족-위 육각형 path */
function roundedHex(r: number, round: number, cx = 60, cy = 62) {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  let d = "";
  pts.forEach((p, i) => {
    const prev = pts[(i + 5) % 6], next = pts[(i + 1) % 6];
    const toward = (q: number[], t: number) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const t = round / r;
    const a = toward(prev, t), b = toward(next, t);
    d += `${i ? "L" : "M"}${a[0].toFixed(1)},${a[1].toFixed(1)} Q${p[0].toFixed(1)},${p[1].toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)} `;
  });
  return d + "Z";
}

const arc = (r: number) => `M${60 - r},92 L${60 - r},${66} A${r},${r} 0 0 1 ${60 + r},66 L${60 + r},92`;

/** 종류별 에나멜 도형 */
function Enamel({ kind }: { kind: BadgeKind }) {
  switch (kind) {
    case "kept": // 겹친 아치 세 줄 — "줄여 나가는 길"
      return (
        <g fill="none" strokeLinecap="round">
          <path d={arc(30)} stroke={NAVY} strokeWidth="11" />
          <path d={arc(19)} stroke={YELLOW} strokeWidth="11" />
          <path d={arc(8)} stroke={NAVY_3} strokeWidth="11" />
        </g>
      );
    case "perfect": // 별
      return <polygon points={star(60, 62, 34, 15)} fill={NAVY} stroke={YELLOW} strokeWidth="3" strokeLinejoin="round" />;
    case "streak": // 쌓아 올린 계단
      return (
        <g>
          <rect x="30" y="72" width="20" height="20" rx="4" fill={NAVY_3} />
          <rect x="50" y="56" width="20" height="36" rx="4" fill={NAVY_2} />
          <rect x="70" y="40" width="20" height="52" rx="4" fill={NAVY} />
        </g>
      );
    case "total": // 동전 더미
      return (
        <g transform="translate(-8 -2)">
          <ellipse cx="60" cy="84" rx="26" ry="8.5" fill={NAVY} />
          <ellipse cx="60" cy="76" rx="26" ry="8.5" fill={NAVY_2} />
          <ellipse cx="60" cy="68" rx="26" ry="8.5" fill={NAVY} />
          <ellipse cx="60" cy="60" rx="26" ry="8.5" fill={YELLOW} stroke={NAVY} strokeWidth="2" />
          <ellipse cx="60" cy="60" rx="15" ry="4.5" fill="none" stroke={NAVY} strokeOpacity=".35" strokeWidth="1.5" />
        </g>
      );
    default: // 첫 약속: 둥근 사각 도장
      return <rect x="34" y="36" width="52" height="52" rx="14" fill={NAVY} transform="rotate(45 60 62)" />;
  }
}

function star(cx: number, cy: number, R: number, r: number) {
  return Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? r : R;
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
}

// 바탕에 박힌 금박 점 (고정 위치 → 배지마다 같은 질감)
const FLECKS = [[34, 30, 2.2], [48, 22, 1.4], [79, 26, 1.8], [90, 40, 1.2], [26, 52, 1.6], [96, 60, 2], [30, 80, 1.3], [88, 86, 1.6], [70, 18, 1.1], [40, 94, 1.2]];

export function BadgeArt({ badge, locked = false, size = 120 }: {
  badge: Pick<Badge, "kind" | "tier" | "center" | "label">; locked?: boolean; size?: number;
}) {
  const uid = useId().replace(/:/g, "");
  const m = METAL[badge.tier];
  const long = badge.center.length >= 3;
  // 아치·별·계단은 가운데를 비워 두고 숫자를 띠 위 오른쪽 메달에 새긴다
  const centerOnShape = badge.kind === "first";
  return (
    <svg width={size} height={size * 1.1} viewBox="0 0 120 132" role="img" aria-label={`${badge.label} ${badge.center} 배지`}
      style={locked ? { filter: "grayscale(1)", opacity: 0.32 } : undefined}>
      <defs>
        <linearGradient id={`metal${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m.light} /><stop offset=".35" stopColor={m.mid} />
          <stop offset=".6" stopColor={m.dark} /><stop offset=".85" stopColor={m.mid} /><stop offset="1" stopColor={m.light} />
        </linearGradient>
        <linearGradient id={`plate${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#eef0f6" />
        </linearGradient>
        <linearGradient id={`gloss${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`clip${uid}`}><path d={roundedHex(47, 8)} /></clipPath>
        <filter id={`sh${uid}`} x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="2" stdDeviation="1.6" floodColor="#000" floodOpacity=".25" />
        </filter>
      </defs>

      {/* 금속 테두리 */}
      <path d={roundedHex(58, 12)} fill={`url(#metal${uid})`} filter={`url(#sh${uid})`} />
      <path d={roundedHex(52, 10)} fill="none" stroke={m.light} strokeOpacity=".8" strokeWidth="1.2" />
      {/* 바탕 + 금박 점 + 에나멜 */}
      <g clipPath={`url(#clip${uid})`}>
        <rect x="0" y="0" width="120" height="132" fill={`url(#plate${uid})`} />
        {FLECKS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={m.mid} opacity=".8" />)}
        <Enamel kind={badge.kind} />
        <rect x="0" y="0" width="120" height="70" fill={`url(#gloss${uid})`} />
      </g>
      <path d={roundedHex(47, 8)} fill="none" stroke={m.dark} strokeOpacity=".55" strokeWidth="1.2" />

      {centerOnShape ? (
        <g style={{ fontFamily: "inherit" }} textAnchor="middle" fontWeight="900">
          <text x="60" y={long ? 69 : 73} fontSize={long ? 17 : 28} fill="#000" opacity=".25" dy="1.5">{badge.center}</text>
          <text x="60" y={long ? 69 : 73} fontSize={long ? 17 : 28} fill="#fff">{badge.center}</text>
        </g>
      ) : (
        /* 오른쪽 아래 금속 메달에 숫자를 음각 */
        <g>
          <circle cx="88" cy="84" r="15" fill={`url(#metal${uid})`} stroke={m.dark} strokeWidth="1" />
          <circle cx="88" cy="84" r="11.5" fill="none" stroke={m.light} strokeOpacity=".8" />
          <text x="88" y={long ? 87.5 : 89.5} textAnchor="middle" fontWeight="900" fontSize={long ? 9 : 14}
            fill={m.ink} style={{ fontFamily: "inherit" }}>{badge.center}</text>
        </g>
      )}

      {/* 아래 금속 띠 */}
      <path d="M20 104 Q60 98 100 104 L95 120 Q60 115 25 120 Z" fill={`url(#metal${uid})`} stroke={m.dark} strokeWidth=".8" />
      <text x="60" y="114.5" textAnchor="middle" fontWeight="800" fontSize="10" fill={m.ink}
        style={{ fontFamily: "inherit" }}>{badge.label}</text>
    </svg>
  );
}
