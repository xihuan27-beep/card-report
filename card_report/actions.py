"""D. 실행·점검 — 실행 항목 3개를 고르고, 지난달 실행 항목을 이번 명세서로 채점한다.

채점은 금액으로 한다: 약속한 범위(카테고리·요일·심야)의 이번 달 지출이 목표 금액 이하면 지킴.
실행 항목은 반드시 '다음 명세서만으로 판정 가능한' 규칙이어야 한다.
사용자가 쓴 '만약 ~하면 → 대신 ~한다' 계획(plan)은 채점하지 않고 함께 보여주기만 한다.
"""
from __future__ import annotations

from .models import Statement
from .patterns import Finding, WEEKDAYS, LATE_NIGHT, spending_tx

N_ACTIONS = 3


def pick_actions(findings: list[Finding], n: int = N_ACTIONS) -> list[dict]:
    """절감액 큰 순으로 카테고리 단위 약속을 고른다 (구독·요일·심야 항목은 화면을 단순하게 하려고 제외)."""
    chosen, used_cats = [], set()
    for f in (f for f in findings if f.kind == "category_amount"):
        key = f.category or f.kind
        if key in used_cats:
            continue
        chosen.append({
            "id": f.id, "text": f.title, "expected_saving": f.saving,
            "rule": f.target, "approved": True,
            "basis": f"{f.tx_count}건 · {f.amount:,}원",
        })
        used_cats.add(key)
        if len(chosen) == n:
            break
    return chosen


def _measure(rule: dict, stmt: Statement) -> int:
    """약속 범위 안의 이번 달 지출 합계(원)."""
    if rule["metric"] == "absent":
        return sum(t.amount for t in stmt.transactions if t.merchant == rule["merchant"] and t.amount > 0)
    sel = spending_tx(stmt)
    if cat := rule.get("category"):
        sel = [t for t in sel if t.category == cat]
    if days := rule.get("weekdays"):
        sel = [t for t in sel if t.weekday in days]
    if rule.get("late_night"):
        sel = [t for t in sel if t.time and (int(t.time[:2]) >= LATE_NIGHT[0] or int(t.time[:2]) < LATE_NIGHT[1])]
    return sum(t.amount for t in sel)


def grade(prev_actions: list[dict], stmt: Statement) -> dict:
    results = []
    for a in prev_actions:
        if not a.get("approved", True):
            continue
        rule = a["rule"]
        if rule.get("late_night") and not any(t.time for t in stmt.transactions):
            results.append({**_head(a), "status": "판정 불가", "detail": "이번 명세서에 결제 시각이 없음"})
            continue
        actual = _measure(rule, stmt)
        if rule["metric"] == "absent":
            ok = actual == 0
            detail = "결제 없음 (해지 확인)" if ok else f"여전히 {actual:,}원 결제됨"
        else:
            ok = actual <= rule["max"]
            where = rule.get("category") or "심야"
            if days := rule.get("weekdays"):
                where = "/".join(WEEKDAYS[d] for d in days) + " " + where
            detail = f"{where} {rule['baseline']:,}원 → {actual:,}원 (목표 {rule['max']:,}원 이하)"
        results.append({**_head(a), "status": "지킴" if ok else "못 지킴", "detail": detail,
                        "baseline": rule.get("baseline", 0), "actual": actual, "target": rule.get("max", 0),
                        "saved": rule.get("baseline", 0) - actual})
    judged = [r for r in results if r["status"] != "판정 불가"]
    kept = sum(r["status"] == "지킴" for r in judged)
    return {"results": results, "kept": kept, "judged": len(judged),
            "score": f"{kept}/{len(judged)}" if judged else "-",
            "saved_total": sum(r["saved"] for r in judged)}


def _head(a: dict) -> dict:
    return {"id": a["id"], "text": a["text"], "plan": a.get("plan")}
