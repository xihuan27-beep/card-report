"""파이썬 엔진 결과를 TS 엔진 테스트의 정답으로 저장한다.

  PYTHONPATH=. python web/scripts/make_fixtures.py
"""
import json
from pathlib import Path

from card_report.parser import read_pdf_text
from card_report.pipeline import run

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web/src/engine/fixtures"
prev = None
for m in ["2026-10", "2026-11", "2026-12"]:
    pdf = ROOT / f"samples/statement_{m}.pdf"
    (OUT / f"{m}.txt").write_text(read_pdf_text(pdf), encoding="utf-8")
    report, _ = run(pdf, prev=prev)
    (OUT / f"{m}.expected.json").write_text(json.dumps({
        "total": report["summary"]["total_billed"],
        "billing_month": report["billing_month"],
        "warnings": report["warnings"],
        "actions": [{"id": a["id"], "text": a["text"], "saving": a["expected_saving"], "rule": a["rule"]} for a in report["actions"]],
        "findings": [f["id"] for f in report["findings"]],
        "next_total": report["forecast"]["next_total"],
        "grading": None if not report["grading"] else
            [{"id": r["id"], "status": r["status"], "actual": r.get("actual")} for r in report["grading"]["results"]],
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    prev = report
print("ok")
