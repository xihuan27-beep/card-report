import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, findIssues, grade } from "./analyze";
import { parseCsv, parseText } from "./parser";
import type { Action, Report, Statement, Transaction } from "./types";

const FIX = join(__dirname, "fixtures");
const read = (f: string) => readFileSync(join(FIX, f), "utf-8");

describe("파이썬 엔진과 같은 결과 (가상 명세서 3개월 연속)", () => {
  it("10월 → 11월 → 12월 사용분", () => {
    let prev: Report | null = null;
    for (const m of ["2026-10", "2026-11", "2026-12"]) {
      const exp = JSON.parse(read(`${m}.expected.json`));
      const r = analyze({ kind: "pdf-text", text: read(`${m}.txt`) }, prev);
      expect(r.totalBilled).toBe(exp.total);
      expect(r.billingMonth).toBe(exp.billing_month);
      expect(r.warnings).toEqual(exp.warnings);
      expect(r.findings.map((f) => f.id)).toEqual(exp.findings);
      // 약속 고르기는 첫 달만 비교 (이후 달은 TS가 같은 항목을 이어가고, 파이썬은 매달 새로 고름)
      if (!prev) expect(r.actions.map((a) => ({ id: a.id, text: a.text, saving: a.expectedSaving, rule: a.rule }))).toEqual(exp.actions);
      expect(r.forecast.nextTotal).toBe(exp.next_total);
      expect(r.grading?.results.map((g) => ({ id: g.id, status: g.status, actual: g.actual })) ?? null).toEqual(exp.grading);
      prev = r;
    }
  });
});

describe("파서", () => {
  it("여러 줄 형식", () => {
    const s = parseText(`가상카드 2026년 11월 청구
이용기간 2026.10.01 ~ 2026.10.31
2026.10.03 배달의민족 23,000
10.04 22:41 GS25 역삼점 4,800
2026.09.02 삼성전자 디지털프라자 1,200,000 2/6 200,000
2026.10.21 쿠팡 취소 -35,900
2026.10.22 쿠팡 취소 35,900
합계 1,000`);
    expect(s.billingMonth).toBe("2026-11");
    expect(s.transactions.map((t) => t.amount)).toEqual([23000, 4800, 200000, -35900, -35900]);
    expect(s.transactions[1]).toMatchObject({ time: "22:41", date: "2026-10-04" });
    expect(s.transactions[2]).toMatchObject({ installmentNo: 2, installmentTotal: 6, originalAmount: 1200000 });
  });

  it("연도 없는 날짜의 12월→1월 경계", () => {
    const s = parseText("이용기간 2026.12.15 ~ 2027.01.14\n12.20 스타벅스 5,000\n01.03 스타벅스 5,000");
    expect(s.transactions.map((t) => t.date)).toEqual(["2026-12-20", "2027-01-03"]);
  });

  it("CSV (따옴표 안 쉼표 포함)", () => {
    const s = parseCsv('date,merchant,amount,installment\n2026-10-01,"배민, 강남",23000,\n2026-10-02,가전,200000,2/6');
    expect(s.transactions[0]).toMatchObject({ merchant: "배민, 강남", amount: 23000 });
    expect(s.transactions[1]).toMatchObject({ installmentNo: 2, installmentTotal: 6 });
  });
});

const tx = (date: string, merchant: string, amount: number, category: string, extra: Partial<Transaction> = {}): Transaction =>
  ({ date, merchant, amount, category, categorySource: "rule", installmentNo: null, installmentTotal: null,
     originalAmount: null, time: null, ...extra });
const stmt = (transactions: Transaction[]): Statement =>
  ({ transactions, billingMonth: null, periodStart: null, periodEnd: null, statedTotal: null, warnings: [] });

describe("약속 이어가기", () => {
  it("같은 카테고리로 이어가고, 지켜낸 금액은 약속했던 금액만 센다", () => {
    const m10 = analyze({ kind: "pdf-text", text: read("2026-10.txt") });
    expect(m10.actions.map((a) => a.id)).toEqual(["cat:배달", "cat:카페", "cat:편의점"]);
    const m11 = analyze({ kind: "pdf-text", text: read("2026-11.txt") }, m10);
    expect(m11.actions.map((a) => a.id)).toEqual(["cat:배달", "cat:카페", "cat:편의점"]);
    const g = m11.grading!;
    const promisedKept = g.results.filter((r) => r.status === "지킴").reduce((s, r) => s + (r.baseline - r.target), 0);
    expect(g.keptAmount).toBe(promisedKept);
    for (const a of m11.actions) if (a.rule.metric === "amount") expect(a.rule.max).toBeLessThanOrEqual(a.rule.baseline);
  });
});

describe("채점 (금액)", () => {
  it("목표 이하면 지킴, 해지는 결제가 없어야 지킴, 시각 없으면 판정 불가", () => {
    const prev: Action[] = [
      { id: "a", text: "배달", expectedSaving: 0, basis: "", plan: "만약 x → 대신 y",
        rule: { metric: "amount", category: "배달", max: 40000, baseline: 100000 } },
      { id: "b", text: "넷플", expectedSaving: 0, basis: "", rule: { metric: "absent", merchant: "넷플릭스", max: 0, baseline: 17000 } },
      { id: "c", text: "심야", expectedSaving: 0, basis: "", rule: { metric: "amount", lateNight: true, max: 1, baseline: 4 } },
    ];
    const g = grade(prev, stmt([tx("2026-11-01", "배민", 20000, "배달"), tx("2026-11-02", "배민", 20000, "배달"),
      tx("2026-11-03", "넷플릭스", 17000, "구독")]));
    expect(g.results.map((r) => r.status)).toEqual(["지킴", "못 지킴", "판정 불가"]);
    expect(g.results[0]).toMatchObject({ actual: 40000, saved: 60000, plan: "만약 x → 대신 y" });
    expect([g.kept, g.judged, g.savedTotal, g.keptAmount]).toEqual([1, 2, 60000, 60000]);
  });

  it("할부 승계분은 패턴 분석에서 빠진다", () => {
    const s = stmt([tx("2026-09-02", "가전", 200000, "전자·가전", { installmentNo: 2, installmentTotal: 6 }),
      ...[1, 2, 3].map((d) => tx(`2026-10-0${d}`, "스벅", 5000, "카페"))]);
    expect(findIssues(s).map((f) => f.id)).toEqual(["cat:카페"]);
  });
});
