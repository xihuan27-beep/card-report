/**
 * B 패턴 분석 · C 지출 예측 · D 실행·점검 (card_report/patterns.py, forecast.py, actions.py 이식).
 * 절감액은 '횟수 40% 감축 × 평균 단가'라는 단순 가정이며, 계산에 쓴 거래를 근거로 함께 남긴다.
 * 채점은 금액으로 한다: 약속 범위의 다음 달 지출이 목표 금액 이하면 지킴.
 */
import { DISCRETIONARY } from "./categories";
import { finalize, parseCsv, parseText, total } from "./parser";
import type { Action, Finding, Forecast, Grading, Report, Rule, Statement, Transaction } from "./types";
import { isInstallment, weekday } from "./types";

export const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
const REDUCTION = 0.4;
const MIN_COUNT = 3;
const LATE_NIGHT: [number, number] = [22, 4];
const FIXED_CATEGORIES = new Set(["구독", "통신", "보험"]);
export const N_ACTIONS = 3;

/** 파이썬 round()와 같은 '짝수 쪽 반올림' — 파이썬 엔진과 결과를 똑같이 맞추려고. */
function pyRound(x: number): number {
  const f = Math.floor(x), diff = x - f;
  if (Math.abs(diff - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

export const wonShort = (v: number) =>
  Math.abs(v) >= 10_000 ? `${(v / 10_000).toFixed(1).replace(/\.0$/, "")}만 원` : `${v.toLocaleString("ko-KR")}원`;
export const won = (v: number) => `${v.toLocaleString("ko-KR")}원`;

const isLate = (t: Transaction) => !!t.time && (+t.time.slice(0, 2) >= LATE_NIGHT[0] || +t.time.slice(0, 2) < LATE_NIGHT[1]);
const sum = (ts: Transaction[]) => ts.reduce((a, t) => a + t.amount, 0);

/** 패턴 분석 대상: 할부 승계분·취소 제외, 이번 달 새로 쓴 돈. */
export const spendingTx = (s: Statement) =>
  s.transactions.filter((t) => t.amount > 0 && !(isInstallment(t) && (t.installmentNo ?? 1) > 1));

function evidence(txs: Transaction[], limit = 6): string[] {
  const out = txs.slice(0, limit).map((t) =>
    `${t.date.slice(5, 7)}/${t.date.slice(8, 10)}(${WEEKDAYS[weekday(t.date)]}) ${t.merchant} ${t.amount.toLocaleString("ko-KR")}원`);
  if (txs.length > limit) out.push(`… 외 ${txs.length - limit}건`);
  return out;
}

const cut = (n: number) => Math.max(1, pyRound(n * REDUCTION));
function roundTarget(amount: number, saving: number): [number, number] {
  const target = pyRound((amount - saving) / 1000) * 1000;
  return [target, amount - target];
}

export function findIssues(s: Statement): Finding[] {
  const txs = spendingTx(s);
  const byCat = new Map<string, Transaction[]>();
  for (const t of txs) byCat.set(t.category, [...(byCat.get(t.category) ?? []), t]);
  const findings: Finding[] = [];

  // 1) 재량 카테고리의 잦은 결제
  for (const [cat, items] of byCat) {
    if (!DISCRETIONARY.has(cat) || cat === "구독" || items.length < MIN_COUNT) continue;
    const n = items.length, amt = sum(items);
    const [target, saving] = roundTarget(amt, Math.floor((amt / n) * cut(n)));
    findings.push({
      id: `cat:${cat}`, kind: "category_amount", title: `${cat} ${wonShort(amt)} → ${wonShort(target)} 이하로`,
      category: cat, txCount: n, amount: amt, saving,
      target: { metric: "amount", category: cat, max: target, baseline: amt },
      evidence: evidence([...items].sort((a, b) => a.date.localeCompare(b.date))),
    });
  }

  // 2) 특정 요일 쏠림 (90% 이상이면 카테고리 전체 항목과 같은 말이라 내지 않음)
  const groups: [string, number[]][] = [["주말", [5, 6]], ["금요일", [4]]];
  for (const [cat, items] of byCat) {
    if (!DISCRETIONARY.has(cat) || cat === "구독" || items.length < MIN_COUNT + 1) continue;
    for (const [gname, days] of groups) {
      const sel = items.filter((t) => days.includes(weekday(t.date)));
      const share = sel.length / items.length;
      if (sel.length >= MIN_COUNT && Math.max(0.5, (days.length / 7) * 1.75) <= share && share < 0.9) {
        const amt = sum(sel);
        const [target, saving] = roundTarget(amt, Math.floor((amt / sel.length) * cut(sel.length)));
        findings.push({
          id: `wd:${cat}:${gname}`, kind: "weekday_category", title: `${gname} ${cat} ${wonShort(amt)} → ${wonShort(target)} 이하로`,
          category: cat, txCount: sel.length, amount: amt, saving,
          target: { metric: "amount", category: cat, weekdays: days, max: target, baseline: amt },
          evidence: evidence(sel),
        });
      }
    }
  }

  // 3) 심야 결제 (결제 시각이 있을 때만)
  const late = txs.filter((t) => isLate(t) && DISCRETIONARY.has(t.category));
  if (late.length >= MIN_COUNT) {
    const amt = sum(late);
    const [target, saving] = roundTarget(amt, Math.floor((amt / late.length) * cut(late.length)));
    findings.push({
      id: "late_night", kind: "late_night", title: `밤 10시 이후 결제 ${wonShort(amt)} → ${wonShort(target)} 이하로`,
      category: null, txCount: late.length, amount: amt, saving,
      target: { metric: "amount", lateNight: true, max: target, baseline: amt }, evidence: evidence(late),
    });
  }

  // 4) 구독: 하나씩 해지 후보
  for (const t of byCat.get("구독") ?? [])
    findings.push({
      id: `sub:${t.merchant}`, kind: "subscription", title: `${t.merchant} 구독 ${wonShort(t.amount)} → 해지`,
      category: "구독", txCount: 1, amount: t.amount, saving: t.amount,
      target: { metric: "absent", merchant: t.merchant, max: 0, baseline: t.amount }, evidence: evidence([t]),
    });

  return findings.sort((a, b) => b.saving - a.saving);
}

/** 절감액 큰 순으로 카테고리 단위 약속 3개를 고른다 (구독·요일·심야 항목은 화면을 단순하게 하려고 제외). */
export function pickActions(findings: Finding[], n = N_ACTIONS): Action[] {
  const chosen: Action[] = [], used = new Set<string>();
  for (const f of findings.filter((f) => f.kind === "category_amount")) {
    const key = f.category ?? f.kind;
    if (used.has(key)) continue;
    chosen.push({ id: f.id, text: f.title, expectedSaving: f.saving, rule: f.target,
      basis: `${f.txCount}건 · ${f.amount.toLocaleString("ko-KR")}원` });
    used.add(key);
    if (chosen.length === n) break;
  }
  return chosen;
}

/** C. 다음 명세서 예상액 = 남은 할부 다음 회차 + 정기 결제 + 변동 지출 기준선 */
export function forecastNext(s: Statement, prev: Report | null): Forecast {
  const installments: Forecast["installments"] = [], fixed: Forecast["fixed"] = [];
  const prevFixed = new Set(prev?.fixedMerchants ?? []);
  let variable = 0;
  for (const t of s.transactions) {
    if (isInstallment(t)) {
      if ((t.installmentNo ?? 1) < (t.installmentTotal ?? 1))
        installments.push({ merchant: t.merchant, nextNo: (t.installmentNo ?? 1) + 1, total: t.installmentTotal!, amount: t.amount });
    } else if (t.amount > 0 && (FIXED_CATEGORIES.has(t.category) || prevFixed.has(t.merchant))) {
      fixed.push({ merchant: t.merchant, amount: t.amount });
    } else variable += t.amount;
  }
  const prevVar = prev?.forecast.variableThisMonth;
  const baseline = prevVar !== undefined ? pyRound((variable + prevVar) / 2) : variable;
  const installmentsSum = installments.reduce((a, i) => a + i.amount, 0);
  const fixedSum = fixed.reduce((a, f) => a + f.amount, 0);
  return { nextTotal: installmentsSum + fixedSum + baseline, installments, installmentsSum, fixed, fixedSum,
    variableBaseline: baseline, variableThisMonth: variable };
}

function measure(rule: Rule, s: Statement): number {
  if (rule.metric === "absent")
    return s.transactions.filter((t) => t.merchant === rule.merchant && t.amount > 0).reduce((a, t) => a + t.amount, 0);
  let sel = spendingTx(s);
  if (rule.category) sel = sel.filter((t) => t.category === rule.category);
  if (rule.weekdays?.length) sel = sel.filter((t) => rule.weekdays!.includes(weekday(t.date)));
  if (rule.lateNight) sel = sel.filter(isLate);
  return sum(sel);
}

/** D. 지난달 약속을 이번 명세서로 채점 */
export function grade(prevActions: Action[], s: Statement): Grading {
  const hasTime = s.transactions.some((t) => t.time);
  const results: Grading["results"] = prevActions.map((a) => {
    const r = a.rule;
    const head = { id: a.id, text: a.text, plan: a.plan };
    const promised = r.baseline - r.max;
    if (r.metric === "amount" && r.lateNight && !hasTime)
      return { ...head, status: "판정 불가", detail: "이번 명세서에 결제 시각이 없음", baseline: r.baseline, actual: 0, target: r.max, saved: 0, promised };
    const actual = measure(r, s);
    const ok = actual <= r.max;
    let detail: string;
    if (r.metric === "absent") detail = ok ? "결제 없음 (해지 확인)" : `여전히 ${won(actual)} 결제됨`;
    else {
      let where = r.category ?? "심야";
      if (r.weekdays?.length) where = r.weekdays.map((d) => WEEKDAYS[d]).join("/") + " " + where;
      detail = `${where} ${won(r.baseline)} → ${won(actual)} (목표 ${won(r.max)} 이하)`;
    }
    return { ...head, status: ok ? "지킴" : "못 지킴", detail, baseline: r.baseline, actual, target: r.max, saved: r.baseline - actual, promised };
  });
  const judged = results.filter((r) => r.status !== "판정 불가");
  const kept = judged.filter((r) => r.status === "지킴");
  return { results, kept: kept.length, judged: judged.length,
    savedTotal: judged.reduce((a, r) => a + r.saved, 0),
    keptAmount: kept.reduce((a, r) => a + r.promised, 0) };
}

/**
 * 지난달과 같은 카테고리로 약속을 이어간다.
 * 이번 달 실제 지출이 새 기준선이 되고, 목표는 엔진 제안이 있으면 그것, 없으면 지난 목표(이번 달보다 크면 이번 달 금액).
 */
export function continueActions(prevActions: Action[], findings: Finding[], s: Statement): Action[] {
  return prevActions.flatMap((a): Action[] => {
    if (a.rule.metric !== "amount" || !a.rule.category) return [];
    const cat = a.rule.category;
    const items = spendingTx(s).filter((t) => t.category === cat);
    const baseline = sum(items);
    const f = findings.find((f) => f.id === `cat:${cat}`);
    const target = f ? f.target.max : Math.min(a.rule.max, Math.floor(baseline / 1000) * 1000);
    return [{
      id: `cat:${cat}`, text: `${cat} ${wonShort(baseline)} → ${wonShort(target)} 이하로`,
      expectedSaving: baseline - target, rule: { metric: "amount", category: cat, max: target, baseline },
      basis: `${items.length}건 · ${baseline.toLocaleString("ko-KR")}원`,
    }];
  });
}

/** 카테고리별 근거 거래 (이어가는 약속은 findings에 없을 수 있어 따로 만든다) */
export function evidenceFor(report: Report, category: string): string[] {
  const items = report.transactions.filter((t) => t.category === category && t.amount > 0 &&
    !(isInstallment(t) && (t.installmentNo ?? 1) > 1)).sort((a, b) => a.date.localeCompare(b.date));
  return evidence(items, 50);
}

function categorySummary(s: Statement) {
  const m = new Map<string, { count: number; amount: number }>();
  for (const t of spendingTx(s)) {
    const v = m.get(t.category) ?? { count: 0, amount: 0 };
    m.set(t.category, { count: v.count + 1, amount: v.amount + t.amount });
  }
  return [...m].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.amount - a.amount);
}

export interface Input { kind: "pdf-text" | "csv"; text: string }

/** A→B→C→D 한 번에. prev는 지난달에 '약속한' 리포트 (actions에 사용자가 고친 목표·계획이 들어 있음). */
export function analyze(input: Input, prev: Report | null = null, overrides: Record<string, string> = {}): Report {
  const stmt = finalize(input.kind === "csv" ? parseCsv(input.text) : parseText(input.text), overrides,
    input.kind === "csv" ? "csv" : "pdf");
  const findings = findIssues(stmt);
  const forecast = forecastNext(stmt, prev);
  const sTotal = total(stmt);
  const predicted = prev?.forecast.nextTotal;
  return {
    billingMonth: stmt.billingMonth,
    period: [stmt.periodStart, stmt.periodEnd],
    totalBilled: sTotal,
    categories: categorySummary(stmt),
    findings,
    forecast,
    fixedMerchants: forecast.fixed.map((f) => f.merchant),
    actions: prev?.actions.length ? continueActions(prev.actions, findings, stmt) : pickActions(findings),
    grading: prev ? grade(prev.actions, stmt) : null,
    forecastAccuracy: predicted
      ? { predicted, actual: sTotal, errorPct: Math.round(((sTotal - predicted) / sTotal) * 1000) / 10,
          within10pct: Math.abs((sTotal - predicted) / sTotal) <= 0.1 }
      : null,
    needsReview: stmt.transactions.filter((t) => t.categorySource === "default"),
    transactions: stmt.transactions,
    warnings: stmt.warnings,
  };
}
