"""카드 소비 리포트 — 웹 화면 (학교 시연용 프로토타입)

    streamlit run app.py

흐름: ① 명세서 넣기 → ② 약속하기 → ③ 한 달 살기 → ④ 채점 (→ 다시 ②)
원칙
  1. 채점이 먼저: 지난달 약속 채점을 화면 맨 위에 둔다.
  2. 약속은 '만약 ~하면 → 대신 ~한다' 계획까지 써야 한다 (필수).
  3. 승인은 필수 단계: [이걸로 약속하기]를 눌러야 다음 달 채점 대상이 된다.
  4. 근거는 숨기지 않되 한 단계 아래에 둔다.
"""
from __future__ import annotations

import copy
import json
import re
import tempfile
from pathlib import Path

import pandas as pd
import streamlit as st

from card_report.categories import ALL_CATEGORIES
from card_report.pipeline import run

SAMPLES = Path(__file__).parent / "samples"
DEMO_MONTHS = ["2026-10", "2026-11", "2026-12"]
ONE_LINER = "줄일 금액을 알려주는 데서 끝내지 않고, 다음 달 명세서로 지켰는지 채점한다."
STEPS = ["명세서 넣기", "약속하기", "한 달 살기", "채점"]
# '대신' 칸에 부정형으로 쓰면 역효과가 날 수 있어 안내한다 (Adriaanse et al., 2011)
NEGATION = re.compile(r"(안\s|않|참는|참기|참자|말기|말자|금지|끊)")

st.set_page_config(page_title="카드 소비 리포트", page_icon="🧾", layout="centered")

st.markdown("""
<style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap');
html, body, [class*="css"], .stMarkdown, .stButton button, input, textarea { font-family: 'Noto Sans KR', sans-serif; }
:root { --ink:#1D1D1B; --muted:#6B6A64; --line:#E4E2DA; --card:#FFFFFF; --ok:#1F8A5B; --no:#C2462E; --accent:#2F6FEB; }
.block-container { max-width: 760px; padding-top: 2rem; }
.lead { color: var(--muted); font-size: 0.98rem; margin: -0.4rem 0 1.4rem; }
.steps { display:flex; gap:6px; margin: 0 0 1.6rem; flex-wrap: wrap; }
.step { flex:1; min-width:120px; padding:8px 10px; border-radius:10px; border:1px solid var(--line);
        color: var(--muted); font-size:0.85rem; background: var(--card); }
.step b { display:block; font-size:0.72rem; font-weight:500; opacity:.7; }
.step.on { border-color: var(--accent); color: var(--ink); box-shadow: inset 0 -3px 0 var(--accent); }
.step.done { color: var(--ink); }
.score { background: var(--card); border:1px solid var(--line); border-radius:16px; padding: 20px 22px; margin-bottom: 10px; }
.score .big { font-size: 2.6rem; font-weight: 700; line-height: 1.1; }
.score .sub { color: var(--muted); margin-top: 4px; }
.row { border-top:1px solid var(--line); padding: 12px 0; }
.row:first-of-type { border-top: none; }
.tag { display:inline-block; font-size:0.78rem; font-weight:700; padding:2px 8px; border-radius:999px; margin-right:6px; }
.tag.ok { background:#E3F3EA; color: var(--ok); } .tag.no { background:#F8E6E1; color: var(--no); }
.tag.na { background:#EEE; color: var(--muted); }
.bar { position:relative; height:10px; background:#EEEDE7; border-radius:6px; margin:8px 0 4px; }
.bar .fill { position:absolute; left:0; top:0; bottom:0; border-radius:6px; }
.bar .goal { position:absolute; top:-4px; bottom:-4px; width:2px; background: var(--ink); }
.small { color: var(--muted); font-size: 0.85rem; }
.plan { font-size:0.88rem; background:#F5F4EF; border-radius:8px; padding:6px 10px; margin-top:6px; }
.pocket { background: var(--ink); color:#fff; border-radius:16px; padding: 20px 22px; }
.pocket h4 { color:#fff; margin:0 0 10px; }
.pocket li { margin-bottom: 8px; }
.pocket .small { color:#C9C8C2; }
.demo { font-size:0.75rem; color: var(--muted); border:1px dashed var(--line); border-radius:8px; padding:4px 8px; display:inline-block; }
</style>
""", unsafe_allow_html=True)


# ───────────────────────── 상태 ─────────────────────────
def init_state() -> None:
    ss = st.session_state
    ss.setdefault("phase", "upload")       # upload | promise | live
    ss.setdefault("report", None)          # 이번 달 리포트
    ss.setdefault("stmt_path", None)       # 이번 달 명세서 파일 (분류 수정 후 재계산용)
    ss.setdefault("prev", None)            # 지난달에 '약속한' 리포트
    ss.setdefault("promise", None)         # 이번 달 약속 (다음 달 채점 대상)
    ss.setdefault("demo_idx", None)        # 시연 모드일 때 몇 번째 가상 명세서인지
    ss.setdefault("overrides", {})         # 사람이 고친 분류


def reset() -> None:
    for k in list(st.session_state.keys()):
        del st.session_state[k]


def analyze(path: str) -> None:
    ss = st.session_state
    report, _ = run(path, prev=ss.prev, overrides=ss.overrides)
    ss.report, ss.stmt_path, ss.phase = report, path, "promise"


def save_upload(file) -> str:
    suffix = Path(file.name).suffix.lower()
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    tmp.write(file.getbuffer())
    tmp.close()
    return tmp.name


def used(report: dict | None) -> str:
    """청구월(11월 청구) 대신 사람이 기억하는 사용월(10월 사용분)로 표시한다."""
    start = (report or {}).get("period", [None])[0]
    return f"{int(start[5:7])}월 사용분" if start else "지난달"


def won(v: int) -> str:
    return f"{v:,}원"


# ───────────────────────── 조각 ─────────────────────────
def step_rail(active: int, done_upto: int) -> None:
    cells = []
    for i, name in enumerate(STEPS, 1):
        cls = "on" if i == active else ("done" if i <= done_upto else "")
        cells.append(f'<div class="step {cls}"><b>{i}</b>{name}</div>')
    st.markdown(f'<div class="steps">{"".join(cells)}</div>', unsafe_allow_html=True)


def grading_block(g: dict) -> None:
    """원칙 1: 지난달 약속 채점을 맨 위에."""
    st.markdown(f"""
<div class="score">
  <div class="small">{used(st.session_state.prev)} 약속 채점</div>
  <div class="big">{g['kept']} / {g['judged']} 지킴</div>
  <div class="sub">약속한 항목에서 지난달보다 <b>{won(g['saved_total'])}</b> {'덜' if g['saved_total'] >= 0 else '더'} 썼습니다.</div>
</div>""", unsafe_allow_html=True)
    rows = []
    for r in g["results"]:
        if r["status"] == "판정 불가":
            rows.append(f'<div class="row"><span class="tag na">판정 불가</span>{r["text"]}'
                        f'<div class="small">{r["detail"]}</div></div>')
            continue
        ok = r["status"] == "지킴"
        top = max(r["baseline"], r["actual"], r["target"], 1)
        fill = min(100, r["actual"] / top * 100)
        goal = r["target"] / top * 100
        color = "var(--ok)" if ok else "var(--no)"
        plan = f'<div class="plan">내 계획 · {r["plan"]}</div>' if r.get("plan") else ""
        rows.append(f"""
<div class="row">
  <span class="tag {'ok' if ok else 'no'}">{r['status']}</span>{r['text']}
  <div class="bar"><div class="fill" style="width:{fill:.1f}%;background:{color}"></div>
       <div class="goal" style="left:{goal:.1f}%"></div></div>
  <div class="small">{r['detail']}</div>{plan}
</div>""")
    st.markdown(f'<div class="score">{"".join(rows)}</div>', unsafe_allow_html=True)
    if fa := st.session_state.report.get("forecast_accuracy"):
        st.caption(f"지난달 예상 청구액 {won(fa['predicted'])} → 실제 {won(fa['actual'])} (오차 {fa['error_pct']:+.1f}%)")


def promise_cards(report: dict) -> None:
    """원칙 2·3: 계획을 반드시 쓰고, 눌러서 약속한다."""
    actions = report["actions"]
    if not actions:
        st.info("이번 명세서에서는 줄일 만한 반복 지출을 찾지 못했습니다.")
        return
    st.markdown("### 이번 달 약속")
    st.caption("줄일 금액과 근거는 명세서에서 찾았습니다. 지킬 수 있는 목표로 고치고, 그 순간에 무엇을 할지 적어 주세요.")

    chosen, ready = [], True
    for i, a in enumerate(actions):
        key = f"{report['billing_month']}:{a['id']}"
        with st.container(border=True):
            top_l, top_r = st.columns([5, 2])
            use = top_l.checkbox(f"**{a['text']}**", value=True, key=f"use:{key}")
            top_r.markdown(f"<div class='small' style='text-align:right'>줄일 금액<br><b style='font-size:1.15rem;color:var(--ink)'>"
                           f"{won(a['expected_saving'])}</b></div>", unsafe_allow_html=True)
            if not use:
                continue
            rule = a["rule"]
            target = rule.get("max", 0)
            if rule["metric"] == "amount":
                target = st.number_input("목표 금액 (이하로 쓰기)", min_value=0, max_value=int(rule["baseline"]),
                                         value=int(rule["max"]), step=1000, key=f"tgt:{key}",
                                         help=f"이번 달 실제: {won(rule['baseline'])}")
            c1, c2 = st.columns(2)
            when = c1.text_input("만약 …하면", key=f"if:{key}",
                                 placeholder=_placeholder_if(a))
            then = c2.text_input("대신 …한다", key=f"then:{key}",
                                 placeholder=_placeholder_then(a))
            if then and NEGATION.search(then):
                st.caption("💡 '안 한다'보다 '대신 무엇을 한다'로 쓰면 더 잘 지켜집니다. 예: 냉동실 식재료부터 확인한다")
            if not (when.strip() and then.strip()):
                ready = False
            with st.expander(f"근거 · {a['basis']}"):
                f = next((f for f in report["findings"] if f["id"] == a["id"]), None)
                for e in (f or {}).get("evidence", []):
                    st.markdown(f"- {e}")
            chosen.append({**copy.deepcopy(a), "plan": f"만약 {when.strip()} → 대신 {then.strip()}",
                           "_target": int(target)})

    if not chosen:
        st.warning("하나 이상 골라 주세요.")
        return
    total = sum(c["rule"].get("baseline", 0) - c["_target"] for c in chosen)
    st.markdown(f"모두 지키면 다음 달 약 **{won(total)}**을 덜 씁니다.")
    if not ready:
        st.caption("고른 약속마다 '만약 …하면'과 '대신 …한다'를 모두 채워야 약속할 수 있습니다.")
    if st.button("이걸로 약속하기", type="primary", disabled=not ready, use_container_width=True):
        promised = copy.deepcopy(report)
        acts = []
        for c in chosen:
            c["rule"]["max"] = c.pop("_target")
            c["expected_saving"] = c["rule"].get("baseline", 0) - c["rule"]["max"]
            acts.append(c)
        promised["actions"] = acts
        st.session_state.promise = promised
        st.session_state.phase = "live"
        st.rerun()


def _placeholder_if(a: dict) -> str:
    cat = a["rule"].get("category") or ""
    if a["rule"]["metric"] == "absent":
        return "예: 이번 주말에 앱을 열면"
    return {"배달": "예: 토요일 저녁 배달앱을 열고 싶으면", "카페": "예: 출근길에 카페 앞을 지나면",
            "편의점": "예: 퇴근길에 편의점에 들르고 싶으면"}.get(cat, "예: 그 지출을 하고 싶어지면")


def _placeholder_then(a: dict) -> str:
    cat = a["rule"].get("category") or ""
    if a["rule"]["metric"] == "absent":
        return "예: 그 자리에서 해지 버튼을 누른다"
    return {"배달": "예: 냉동실 식재료부터 확인한다", "카페": "예: 텀블러에 회사 커피를 담는다",
            "편의점": "예: 집에 있는 간식을 먼저 먹는다"}.get(cat, "예: 다른 행동을 하나 정해 둔다")


def pocket_card(promise: dict) -> None:
    items = "".join(
        f"<li><b>{a['text']}</b><br><span class='small'>{a['plan']}</span></li>" for a in promise["actions"])
    total = sum(a["expected_saving"] for a in promise["actions"])
    st.markdown(f"""
<div class="pocket">
  <h4>이번 달 기억할 것</h4>
  <ol style="padding-left:1.1rem;margin:0">{items}</ol>
  <div class="small" style="margin-top:10px">다 지키면 약 {won(total)} 덜 씁니다 · 채점은 다음 달 명세서로</div>
</div>""", unsafe_allow_html=True)


def details(report: dict) -> None:
    """원칙 4: 근거와 통계는 접어서 아래에."""
    st.markdown("---")
    fc = report["forecast"]
    promise = st.session_state.promise
    if not (promise and promise["billing_month"] == report["billing_month"]):
        promise = report  # 아직 이번 달 약속 전이면 제안 그대로
    promised_saving = sum(a["expected_saving"] for a in promise["actions"])
    with st.expander("다음 명세서 예상 청구액"):
        c1, c2 = st.columns(2)
        c1.metric("그대로 쓰면", won(fc["next_total"]))
        c2.metric("약속을 다 지키면", won(max(0, fc["next_total"] - promised_saving)))
        st.caption(f"할부 {won(fc['installments_sum'])} + 정기 결제 {won(fc['fixed_sum'])} "
                   f"+ 변동 지출 기준선 {won(fc['variable_baseline'])}")
    with st.expander("카테고리별 지출"):
        df = pd.DataFrame(report["summary"]["categories"]).rename(
            columns={"category": "카테고리", "count": "건수", "amount": "금액"})
        st.dataframe(df, hide_index=True, use_container_width=True)
    with st.expander(f"분류 확인 · 사람이 볼 것 {len(report['needs_review'])}건"):
        _review_table(report)
    for w in report["warnings"]:
        st.warning(w)


def _review_table(report: dict) -> None:
    ss = st.session_state
    from card_report.parser import load_statement
    stmt = load_statement(ss.stmt_path, overrides=ss.overrides)
    rows = [{"날짜": t.date.isoformat(), "가맹점": t.merchant, "금액": t.amount, "카테고리": t.category}
            for t in stmt.transactions]
    st.caption("카테고리가 틀렸으면 고친 뒤 [다시 계산]을 누르세요. 같은 가맹점은 다음 달에도 고친 대로 분류됩니다.")
    edited = st.data_editor(pd.DataFrame(rows), hide_index=True, use_container_width=True,
                            disabled=["날짜", "가맹점", "금액"], key=f"edit:{report['billing_month']}",
                            column_config={"카테고리": st.column_config.SelectboxColumn(options=ALL_CATEGORIES)})
    if st.button("다시 계산"):
        before = {r["가맹점"]: r["카테고리"] for r in rows}
        for _, r in edited.iterrows():
            if before.get(r["가맹점"]) != r["카테고리"]:
                ss.overrides[r["가맹점"]] = r["카테고리"]
        analyze(ss.stmt_path)
        st.rerun()


def _m(ym: str) -> str:
    return f"{int(ym[5:7])}월"


# ───────────────────────── 화면 ─────────────────────────
init_state()
ss = st.session_state

st.title("카드 소비 리포트")
st.markdown(f'<div class="lead">{ONE_LINER}</div>', unsafe_allow_html=True)

with st.sidebar:
    st.markdown("**시연 도우미**")
    if ss.demo_idx is not None:
        st.markdown(f'<span class="demo">가상 명세서 · {_m(DEMO_MONTHS[ss.demo_idx])} 사용분</span>', unsafe_allow_html=True)
    if st.button("처음부터 다시"):
        reset()
        st.rerun()
    if ss.promise:
        st.download_button("이번 달 약속 저장 (JSON)", json.dumps(ss.promise, ensure_ascii=False, indent=2),
                           file_name=f"promise_{ss.promise['billing_month']}.json", mime="application/json")
        st.caption("다음 달 명세서와 함께 넣으면 채점됩니다.")

if ss.phase == "upload":
    step_rail(1, 0)
    st.markdown("### 카드 명세서를 넣어 주세요")
    if st.button("가상 명세서로 시연하기", type="primary", use_container_width=True):
        ss.demo_idx = 0
        analyze(str(SAMPLES / f"statement_{DEMO_MONTHS[0]}.pdf"))
        st.rerun()
    st.markdown("<div class='small' style='text-align:center;margin:10px 0'>또는</div>", unsafe_allow_html=True)
    up = st.file_uploader("명세서 PDF 또는 CSV", type=["pdf", "csv"])
    prev_up = st.file_uploader("지난달 약속 파일 (있으면 채점합니다)", type=["json"])
    if up and st.button("분석하기", use_container_width=True):
        ss.prev = json.loads(prev_up.getvalue().decode("utf-8")) if prev_up else None
        analyze(save_upload(up))
        st.rerun()

elif ss.phase == "promise":
    r = ss.report
    graded = bool(r.get("grading"))
    step_rail(4 if graded else 2, 3 if graded else 1)
    if graded:
        grading_block(r["grading"])
        st.markdown("<div style='height:8px'></div>", unsafe_allow_html=True)
    st.caption(f"{used(r)} · {r['billing_month']} 청구 · 이용기간 {r['period'][0]} ~ {r['period'][1]} · 청구 합계 {won(r['summary']['total_billed'])}")
    promise_cards(r)
    details(r)

elif ss.phase == "live":
    step_rail(3, 2)
    pocket_card(ss.promise)
    st.markdown("<div style='height:14px'></div>", unsafe_allow_html=True)
    st.markdown("### 한 달을 살아 보세요")
    st.caption("다음 달 명세서가 나오면 넣어 주세요. 약속을 지켰는지 금액으로 채점합니다.")
    nxt = None if ss.demo_idx is None else ss.demo_idx + 1
    if nxt is not None and nxt < len(DEMO_MONTHS):
        if st.button(f"⏩ 한 달 뒤로 (시연: {_m(DEMO_MONTHS[nxt])} 사용분 가상 명세서)", type="primary", use_container_width=True):
            ss.demo_idx, ss.prev = nxt, ss.promise
            analyze(str(SAMPLES / f"statement_{DEMO_MONTHS[nxt]}.pdf"))
            st.rerun()
    elif nxt is not None:
        st.caption("시연용 가상 명세서는 여기까지입니다.")
    up = st.file_uploader("다음 달 명세서 PDF 또는 CSV", type=["pdf", "csv"], key="next_up")
    if up and st.button("채점하기", use_container_width=True):
        ss.demo_idx, ss.prev = None, ss.promise
        analyze(save_upload(up))
        st.rerun()
