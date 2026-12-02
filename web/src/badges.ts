/**
 * 배지 규칙 — 모두 '약속을 지켰는가'에서만 나온다 (우연히 덜 쓴 달에 주는 배지는 없다).
 *
 *  첫 약속        처음으로 [약속하기]를 눌렀을 때
 *  ○월 ○○ 성공   지킨 약속마다 하나
 *  완벽한 달       그달 약속을 전부 지켰을 때
 *  ○○ n개월 연속  같은 카테고리 약속을 n달 연속 지켰을 때 (2개월부터)
 *  누적 지켜낸 금액 5만·10만·30만·50만·100만 원을 넘을 때
 *
 * 등급(테두리 금속): 동 → 은 → 금. 연속·누적이 클수록 높아진다.
 */
import type { Grading } from "./engine/types";

export type Tier = "bronze" | "silver" | "gold";
export type BadgeKind = "first" | "kept" | "perfect" | "streak" | "total";

export interface Badge {
  id: string;
  kind: BadgeKind;
  tier: Tier;
  center: string;  // 배지 가운데 큰 글자
  label: string;   // 아래 띠 글자
  title: string;   // 설명 ("11월 카페 줄이기 성공")
  month: string;
}

/** 한 번의 채점 기록 (배지 계산용으로 브라우저에 쌓아 둔다) */
export interface GradeEvent { month: string; kept: string[]; judged: number; keptAmount: number }

const MILESTONES = [50_000, 100_000, 300_000, 500_000, 1_000_000];
const man = (v: number) => `${v / 10_000}만`;

export function firstPromiseBadge(month: string): Badge {
  return { id: "first", kind: "first", tier: "bronze", center: "1", label: "첫 약속", title: "첫 약속을 했어요", month };
}

/** 새 채점 결과로 새로 생기는 배지들. history에는 이번 채점이 아직 없다. */
export function badgesFor(month: string, g: Grading, history: GradeEvent[]): Badge[] {
  const kept = g.results.filter((r) => r.status === "지킴").map((r) => r.id.replace(/^cat:/, ""));
  const out: Badge[] = kept.map((cat) => ({
    id: `kept:${month}:${cat}`, kind: "kept", tier: "bronze", center: month, label: `${cat} 줄이기`,
    title: `${month} ${cat} 줄이기 성공`, month,
  }));

  if (g.judged > 0 && g.kept === g.judged)
    out.push({ id: `perfect:${month}`, kind: "perfect", tier: "gold", center: `${g.kept}/${g.judged}`, label: "완벽한 달",
      title: `${month} 약속을 모두 지켰어요`, month });

  for (const cat of kept) {
    let n = 1;
    for (let i = history.length - 1; i >= 0 && history[i].kept.includes(cat); i--) n++;
    if (n >= 2)
      out.push({ id: `streak:${cat}:${n}`, kind: "streak", tier: n >= 6 ? "gold" : n >= 3 ? "silver" : "bronze",
        center: String(n), label: `${cat} 연속`, title: `${cat} ${n}개월 연속 성공`, month });
  }

  const before = history.reduce((s, e) => s + e.keptAmount, 0);
  const after = before + g.keptAmount;
  for (const m of MILESTONES)
    if (before < m && after >= m)
      out.push({ id: `total:${m}`, kind: "total", tier: m >= 500_000 ? "gold" : m >= 100_000 ? "silver" : "bronze",
        center: man(m), label: "누적 지켜냄", title: `지켜낸 금액 누적 ${man(m)} 원 돌파`, month });

  return out;
}

/** 배지 모음에서 '아직 못 받은 배지'로 보여줄 목록 (동기 부여용) */
export const LOCKED_PREVIEW: Omit<Badge, "month">[] = [
  { id: "lock:first", kind: "first", tier: "bronze", center: "1", label: "첫 약속", title: "첫 약속하기" },
  { id: "lock:kept", kind: "kept", tier: "bronze", center: "?", label: "줄이기 성공", title: "약속 하나 지키기" },
  { id: "lock:perfect", kind: "perfect", tier: "gold", center: "3/3", label: "완벽한 달", title: "한 달 약속 모두 지키기" },
  { id: "lock:streak", kind: "streak", tier: "silver", center: "3", label: "연속", title: "같은 약속 3개월 연속 지키기" },
  { id: "lock:total", kind: "total", tier: "gold", center: "50만", label: "누적 지켜냄", title: "지켜낸 금액 누적 50만 원" },
];
