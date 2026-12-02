import { describe, expect, it } from "vitest";
import { badgesFor, type GradeEvent } from "./badges";
import type { Grading, GradeRow } from "./engine/types";

const row = (id: string, ok: boolean, promised = 10_000): GradeRow => ({
  id: `cat:${id}`, text: id, status: ok ? "지킴" : "못 지킴", detail: "", baseline: 0, actual: 0, target: 0, saved: 0, promised });
const grading = (rows: GradeRow[]): Grading => ({
  results: rows, judged: rows.length, kept: rows.filter((r) => r.status === "지킴").length, savedTotal: 0,
  keptAmount: rows.filter((r) => r.status === "지킴").reduce((s, r) => s + r.promised, 0) });

describe("배지 규칙", () => {
  it("지킨 약속마다 하나, 다 지키면 완벽한 달", () => {
    const b = badgesFor("11월", grading([row("배달", true), row("카페", true)]), []);
    expect(b.map((x) => x.kind)).toEqual(["kept", "kept", "perfect"]);
    expect(b[0].title).toBe("11월 배달 줄이기 성공");
  });
  it("같은 카테고리를 연속으로 지키면 연속 배지", () => {
    const h: GradeEvent[] = [{ month: "10월", kept: ["카페"], judged: 3, keptAmount: 0 },
      { month: "11월", kept: ["카페", "배달"], judged: 3, keptAmount: 0 }];
    const b = badgesFor("12월", grading([row("카페", true), row("배달", true), row("편의점", false)]), h);
    expect(b.filter((x) => x.kind === "streak").map((x) => x.title)).toEqual(["카페 3개월 연속 성공", "배달 2개월 연속 성공"]);
  });
  it("누적 지켜낸 금액이 기준을 넘는 순간에만", () => {
    const h: GradeEvent[] = [{ month: "11월", kept: ["카페"], judged: 3, keptAmount: 45_000 }];
    expect(badgesFor("12월", grading([row("카페", true, 10_000)]), h).some((x) => x.id === "total:50000")).toBe(true);
    expect(badgesFor("12월", grading([row("카페", true, 1_000)]), h).some((x) => x.kind === "total")).toBe(false);
  });
  it("못 지키면 배지 없음", () => {
    expect(badgesFor("11월", grading([row("배달", false)]), [])).toEqual([]);
  });
});
