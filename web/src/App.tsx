/**
 * 카드 약속 — 화면
 * 흐름: ① 명세서 넣기 → ② 약속하기 → ③ 한 달 살기 → ④ 채점 (→ 다시 ②)
 * 원칙
 *  1. 채점이 먼저: 지난달 약속 채점을 맨 위에.
 *  2. 약속은 '만약 …하면 → 대신 …한다'까지 써야 한다 (필수).
 *  3. 승인은 필수 단계: [이걸로 약속하기]를 눌러야 다음 달 채점 대상.
 *  4. 근거는 숨기지 않되 한 단계 아래에.
 * 명세서는 브라우저 안에서만 읽고, 어디에도 보내지 않는다.
 */
import { useEffect, useMemo, useState } from "react";
import { ALL_CATEGORIES } from "./engine/categories";
import { analyze, won, wonShort, type Input } from "./engine/analyze";
import type { Action, GradeRow, Report } from "./engine/types";

const ONE_LINER = "줄일 금액을 알려주는 데서 끝내지 않고, 다음 달 명세서로 지켰는지 채점한다.";
const STEPS = ["명세서 넣기", "약속하기", "한 달 살기", "채점"];
const DEMO = ["2026-10", "2026-11", "2026-12"];
// '대신' 칸에 부정형을 쓰면 역효과가 날 수 있어 대체 행동을 쓰도록 안내한다 (Adriaanse et al., 2011)
const NEGATION = /(안\s|않|참는|참기|참자|말기|말자|금지|끊)/;
const STORE_KEY = "card-promise:v1";

type Phase = "upload" | "promise" | "live";
interface Draft { use: boolean; target: number; when: string; then: string }

const usedLabel = (r: Report | null) => (r?.period[0] ? `${+r.period[0].slice(5, 7)}월 사용분` : "지난달");

async function readInput(file: File): Promise<Input> {
  if (file.name.toLowerCase().endsWith(".csv")) return { kind: "csv", text: await file.text() };
  const { pdfToText } = await import("./engine/pdf");
  return { kind: "pdf-text", text: await pdfToText(await file.arrayBuffer()) };
}

async function readDemo(month: string): Promise<Input> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/statement_${month}.pdf`);
  const { pdfToText } = await import("./engine/pdf");
  return { kind: "pdf-text", text: await pdfToText(await res.arrayBuffer()) };
}

function loadSaved(): { promise: Report; demoIdx: number | null } | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function save(v: { promise: Report; demoIdx: number | null } | null) {
  try { v ? localStorage.setItem(STORE_KEY, JSON.stringify(v)) : localStorage.removeItem(STORE_KEY); } catch { /* 저장 불가 환경 */ }
}

export default function App() {
  const saved = useMemo(loadSaved, []);
  const [phase, setPhase] = useState<Phase>(saved ? "live" : "upload");
  const [report, setReport] = useState<Report | null>(null);
  const [input, setInput] = useState<Input | null>(null);
  const [prev, setPrev] = useState<Report | null>(null);
  const [promise, setPromise] = useState<Report | null>(saved?.promise ?? null);
  const [demoIdx, setDemoIdx] = useState<number | null>(saved?.demoIdx ?? null);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [phase, report]);

  async function run(load: () => Promise<{ inp: Input; prev: Report | null }>, label: string) {
    setBusy(label); setError(null);
    try {
      const { inp, prev: prevReport } = await load();
      const r = analyze(inp, prevReport, overrides);
      setInput(inp); setPrev(prevReport); setReport(r); setPhase("promise");
    } catch (e) {
      setError(`명세서를 읽지 못했습니다: ${(e as Error).message}`);
    } finally { setBusy(null); }
  }

  function recompute(next: Record<string, string>) {
    setOverrides(next);
    if (input) setReport(analyze(input, prev, next));
  }

  function commitPromise(p: Report) {
    setPromise(p); setPhase("live"); save({ promise: p, demoIdx });
  }

  function restart() {
    save(null);
    setPhase("upload"); setReport(null); setInput(null); setPrev(null); setPromise(null); setDemoIdx(null); setOverrides({});
  }

  const graded = !!report?.grading;
  const active = phase === "upload" ? 1 : phase === "live" ? 3 : graded ? 4 : 2;

  return (
    <div className="page">
      <header className="top">
        <div className="brand"><span className="mark" aria-hidden>○</span>카드 약속</div>
        {phase !== "upload" && <button className="link" onClick={restart}>처음부터</button>}
      </header>
      <p className="oneliner">{ONE_LINER}</p>

      <ol className="rail" aria-label="진행 단계">
        {STEPS.map((s, i) => (
          <li key={s} className={i + 1 === active ? "on" : i + 1 < active ? "done" : ""}>
            <span className="dot">{i + 1}</span><span className="lbl">{s}</span>
          </li>
        ))}
      </ol>

      {error && <div className="alert">{error}</div>}

      {phase === "upload" && (
        <UploadView busy={busy}
          onDemo={() => { setDemoIdx(0); run(async () => ({ inp: await readDemo(DEMO[0]), prev: null }), "가상 명세서를 읽는 중…"); }}
          onFile={(f, prevFile) => { setDemoIdx(null); run(async () => ({
            inp: await readInput(f),
            prev: prevFile ? (JSON.parse(await prevFile.text()) as Report) : null,
          }), "명세서를 읽는 중…"); }} />
      )}

      {phase === "promise" && report && (
        <>
          {report.grading && <GradeSheet report={report} prev={prev} />}
          <PromiseView key={report.billingMonth ?? "r"} report={report} onCommit={commitPromise} />
          <Details report={report} overrides={overrides} onFix={recompute} />
        </>
      )}

      {phase === "live" && promise && (
        <LiveView promise={promise} busy={busy} demoNext={demoIdx !== null && demoIdx + 1 < DEMO.length ? DEMO[demoIdx + 1] : null}
          demoEnded={demoIdx !== null && demoIdx + 1 >= DEMO.length}
          onDemoNext={() => { const n = demoIdx! + 1; setDemoIdx(n); save({ promise, demoIdx: n }); run(async () => ({ inp: await readDemo(DEMO[n]), prev: promise }), "한 달 뒤 명세서를 읽는 중…"); }}
          onFile={(f) => { setDemoIdx(null); run(async () => ({ inp: await readInput(f), prev: promise }), "명세서를 채점하는 중…"); }} />
      )}

      <footer className="foot">명세서는 이 브라우저 안에서만 읽습니다. 어디에도 전송되지 않습니다.</footer>
    </div>
  );
}

/* ───────────── ① 명세서 넣기 ───────────── */
function UploadView({ busy, onDemo, onFile }: {
  busy: string | null; onDemo: () => void; onFile: (f: File, prev: File | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [prevFile, setPrevFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  return (
    <section>
      <h1 className="h">카드 명세서를 넣어 주세요</h1>
      <button className="btn primary wide" onClick={onDemo} disabled={!!busy}>
        {busy ?? "가상 명세서로 시연하기"}
      </button>
      <div className="or">또는 내 명세서</div>
      <label className={`drop ${drag ? "drag" : ""} ${file ? "has" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}>
        <input type="file" accept=".pdf,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <span className="drop-main">{file ? file.name : "PDF 또는 CSV를 끌어다 놓거나 눌러서 고르기"}</span>
        <span className="drop-sub">텍스트로 된 PDF만 읽을 수 있어요. 스캔본은 카드사 엑셀을 CSV로 저장해 넣어 주세요.</span>
      </label>
      <label className="small-file">
        지난달 약속 파일(.json)이 있으면 함께 넣어 채점합니다
        <input type="file" accept=".json" onChange={(e) => setPrevFile(e.target.files?.[0] ?? null)} />
        {prevFile && <b> · {prevFile.name}</b>}
      </label>
      <button className="btn wide" disabled={!file || !!busy} onClick={() => file && onFile(file, prevFile)}>분석하기</button>
    </section>
  );
}

/* ───────────── ④ 채점 (원칙 1: 맨 위) ───────────── */
function GradeSheet({ report, prev }: { report: Report; prev: Report | null }) {
  const g = report.grading!;
  const fa = report.forecastAccuracy;
  return (
    <section className="sheet" aria-label="지난달 약속 채점">
      <div className="sheet-head">
        <div>
          <div className="eyebrow">{usedLabel(prev)} 약속 채점</div>
          <div className="score"><b>{g.kept}</b><span>/ {g.judged}</span> 지킴</div>
        </div>
        <div className="delta">
          <div className="eyebrow">약속한 항목의 지출 변화</div>
          <div className={`num ${g.savedTotal >= 0 ? "good" : ""}`}>{g.savedTotal >= 0 ? "−" : "+"}{won(Math.abs(g.savedTotal))}</div>
        </div>
      </div>
      <ul className="rows">{g.results.map((r) => <GradeLine key={r.id} r={r} />)}</ul>
      {fa && <p className="note">지난달 예상 청구액 {won(fa.predicted)} → 실제 {won(fa.actual)} (오차 {fa.errorPct > 0 ? "+" : ""}{fa.errorPct}%)</p>}
    </section>
  );
}

function GradeLine({ r }: { r: GradeRow }) {
  const ok = r.status === "지킴";
  const top = Math.max(r.baseline, r.actual, r.target, 1);
  return (
    <li className={`row ${ok ? "ok" : r.status === "판정 불가" ? "na" : "miss"}`}>
      <span className="stamp" aria-label={r.status}>{ok ? "○" : r.status === "판정 불가" ? "–" : "△"}</span>
      <div className="row-body">
        <div className="row-title">{r.text}</div>
        {r.status !== "판정 불가" && (
          <div className="meter" aria-hidden>
            <i className="fill" style={{ width: `${(r.actual / top) * 100}%` }} />
            <i className="goal" style={{ left: `${(r.target / top) * 100}%` }} />
          </div>
        )}
        <div className="row-detail">
          {r.detail}
          {!ok && r.status === "못 지킴" && r.saved > 0 && <> · 그래도 {won(r.saved)} 줄었어요</>}
        </div>
        {r.plan && <div className="plan">내 계획 · {r.plan}</div>}
      </div>
    </li>
  );
}

/* ───────────── ② 약속하기 (원칙 2·3) ───────────── */
function PromiseView({ report, onCommit }: { report: Report; onCommit: (p: Report) => void }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(report.actions.map((a) => [a.id, { use: true, target: a.rule.max, when: "", then: "" }])));
  const set = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const chosen = report.actions.filter((a) => drafts[a.id]?.use);
  const ready = chosen.length > 0 && chosen.every((a) => drafts[a.id].when.trim() && drafts[a.id].then.trim());
  const totalSaving = chosen.reduce((s, a) => s + (a.rule.baseline - drafts[a.id].target), 0);

  function commit() {
    const actions: Action[] = chosen.map((a) => {
      const d = drafts[a.id];
      const rule = { ...a.rule, max: d.target } as Action["rule"];
      return { ...a, rule, expectedSaving: rule.baseline - d.target, plan: `만약 ${d.when.trim()} → 대신 ${d.then.trim()}` };
    });
    onCommit({ ...report, actions });
  }

  if (!report.actions.length)
    return <section><h2 className="h">이번 달 약속</h2><p className="muted">이번 명세서에서는 줄일 만한 반복 지출을 찾지 못했습니다.</p></section>;

  return (
    <section>
      <div className="section-head">
        <h2 className="h">이번 달 약속</h2>
        <span className="muted">{usedLabel(report)} · 청구 {won(report.totalBilled)}</span>
      </div>
      <p className="muted lead">명세서에서 줄일 금액을 찾았습니다. 지킬 수 있는 목표로 고치고, 그 순간에 무엇을 할지 적어 주세요.</p>
      {report.actions.map((a, i) => (
        <PromiseCard key={a.id} n={i + 1} a={a} d={drafts[a.id]} onChange={(p) => set(a.id, p)}
          evidence={report.findings.find((f) => f.id === a.id)?.evidence ?? []} />
      ))}
      <div className="commit">
        <div>
          <div className="eyebrow">모두 지키면 다음 달</div>
          <div className="num">{won(totalSaving)} <small>덜 씁니다</small></div>
        </div>
        <button className="btn primary" disabled={!ready} onClick={commit}>이걸로 약속하기</button>
      </div>
      {!ready && chosen.length > 0 && <p className="hint">고른 약속마다 ‘만약 …하면’과 ‘대신 …한다’를 모두 채워야 약속할 수 있어요.</p>}
      {chosen.length === 0 && <p className="hint">하나 이상 골라 주세요.</p>}
    </section>
  );
}

const PLACEHOLDER: Record<string, [string, string]> = {
  배달: ["토요일 저녁 배달앱을 열고 싶으면", "냉동실 식재료부터 확인한다"],
  카페: ["출근길에 카페 앞을 지나면", "텀블러에 회사 커피를 담는다"],
  편의점: ["퇴근길에 편의점에 들르고 싶으면", "집에 있는 간식을 먼저 먹는다"],
};

function PromiseCard({ n, a, d, onChange, evidence }: {
  n: number; a: Action; d: Draft; onChange: (p: Partial<Draft>) => void; evidence: string[];
}) {
  const absent = a.rule.metric === "absent";
  const [phIf, phThen] = absent ? ["이번 주말에 그 앱을 열면", "그 자리에서 해지 버튼을 누른다"]
    : PLACEHOLDER[(a.rule.metric === "amount" && a.rule.category) || ""] ?? ["그 지출을 하고 싶어지면", "대신 할 행동을 하나 정해 둔다"];
  const negation = d.then && NEGATION.test(d.then);
  return (
    <article className={`card ${d.use ? "" : "off"}`}>
      <div className="card-head">
        <label className="pick">
          <input type="checkbox" checked={d.use} onChange={(e) => onChange({ use: e.target.checked })} />
          <span className="n">{n}</span>
          <span className="title">{a.text}</span>
        </label>
        <div className="save"><span className="eyebrow">줄일 금액</span><b>{wonShort(a.rule.baseline - d.target)}</b></div>
      </div>
      {d.use && (
        <div className="card-body">
          {!absent && (
            <label className="field">
              <span>목표 금액 <em>이번 달 {won(a.rule.baseline)}</em></span>
              <div className="money">
                <input inputMode="numeric" value={d.target.toLocaleString("ko-KR")}
                  onChange={(e) => {
                    const v = parseInt(e.target.value.replace(/[^\d]/g, "") || "0", 10);
                    onChange({ target: Math.min(v, a.rule.baseline) });
                  }} />
                <span>원 이하로</span>
              </div>
            </label>
          )}
          <div className="ifthen">
            <label className="field"><span>만약 …하면</span>
              <input value={d.when} placeholder={`예: ${phIf}`} onChange={(e) => onChange({ when: e.target.value })} /></label>
            <span className="arrow" aria-hidden>→</span>
            <label className="field"><span>대신 …한다</span>
              <input value={d.then} placeholder={`예: ${phThen}`} onChange={(e) => onChange({ then: e.target.value })} /></label>
          </div>
          {negation && <p className="tip">‘안 한다’보다 ‘대신 무엇을 한다’로 쓰면 더 잘 지켜져요. 예: {phThen}</p>}
          <details className="evidence">
            <summary>근거 · {a.basis}</summary>
            <ul>{evidence.map((e) => <li key={e}>{e}</li>)}</ul>
          </details>
        </div>
      )}
    </article>
  );
}

/* ───────────── ③ 한 달 살기 ───────────── */
function LiveView({ promise, busy, demoNext, demoEnded, onDemoNext, onFile }: {
  promise: Report; busy: string | null; demoNext: string | null; demoEnded: boolean;
  onDemoNext: () => void; onFile: (f: File) => void;
}) {
  const total = promise.actions.reduce((s, a) => s + a.expectedSaving, 0);
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(promise)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `약속_${usedLabel(promise).replace(" ", "")}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section>
      <div className="pocket">
        <div className="eyebrow light">이번 달 기억할 것</div>
        <ol>
          {promise.actions.map((a) => (
            <li key={a.id}><b>{a.text}</b><span>{a.plan}</span></li>
          ))}
        </ol>
        <div className="pocket-foot">다 지키면 약 {won(total)} 덜 씁니다 · 채점은 다음 달 명세서로</div>
      </div>
      <button className="link save-link" onClick={download}>약속 파일로 저장하기 (다음 달 다른 기기에서 채점할 때)</button>

      <h2 className="h">한 달을 살아 보세요</h2>
      <p className="muted">다음 달 명세서가 나오면 넣어 주세요. 약속을 지켰는지 금액으로 채점합니다.</p>
      {demoNext && (
        <button className="btn primary wide" onClick={onDemoNext} disabled={!!busy}>
          {busy ?? `⏩ 한 달 뒤로 · 시연: ${+demoNext.slice(5, 7)}월 사용분 가상 명세서`}
        </button>
      )}
      {demoEnded && <p className="muted">시연용 가상 명세서는 여기까지입니다.</p>}
      <label className="drop compact">
        <input type="file" accept=".pdf,.csv" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <span className="drop-main">다음 달 명세서 넣기 (PDF·CSV)</span>
      </label>
    </section>
  );
}

/* ───────────── 근거와 통계 (원칙 4: 접어서 아래) ───────────── */
function Details({ report, overrides, onFix }: {
  report: Report; overrides: Record<string, string>; onFix: (o: Record<string, string>) => void;
}) {
  const fc = report.forecast;
  const promised = report.actions.reduce((s, a) => s + a.expectedSaving, 0);
  const maxCat = Math.max(...report.categories.map((c) => c.amount), 1);
  const merchants = [...new Map(report.transactions.map((t) => [t.merchant, t])).values()];
  const review = new Set(report.needsReview.map((t) => t.merchant));
  merchants.sort((a, b) => Number(review.has(b.merchant)) - Number(review.has(a.merchant)));
  return (
    <section className="details">
      <details>
        <summary>다음 명세서 예상 청구액</summary>
        <div className="two">
          <div><div className="eyebrow">그대로 쓰면</div><div className="num">{won(fc.nextTotal)}</div></div>
          <div><div className="eyebrow">약속을 다 지키면</div><div className="num good">{won(Math.max(0, fc.nextTotal - promised))}</div></div>
        </div>
        <p className="note">할부 {won(fc.installmentsSum)} + 정기 결제 {won(fc.fixedSum)} + 변동 지출 기준선 {won(fc.variableBaseline)}</p>
      </details>
      <details>
        <summary>카테고리별 지출</summary>
        <ul className="cats">
          {report.categories.map((c) => (
            <li key={c.category}><span>{c.category}</span>
              <i style={{ width: `${(c.amount / maxCat) * 100}%` }} /><b>{won(c.amount)}</b><em>{c.count}건</em></li>
          ))}
        </ul>
      </details>
      <details open={report.needsReview.length > 0 || report.warnings.length > 0}>
        <summary>분류 확인 {report.needsReview.length > 0 && <span className="badge">{report.needsReview.length}</span>}</summary>
        {report.warnings.map((w) => <p key={w} className="alert">{w}</p>)}
        <p className="note">카테고리가 틀렸으면 바로 고치세요. 다시 계산됩니다.</p>
        <ul className="fix">
          {merchants.map((t) => (
            <li key={t.merchant} className={review.has(t.merchant) ? "need" : ""}>
              <span>{t.merchant}</span>
              <select value={overrides[t.merchant] ?? t.category}
                onChange={(e) => onFix({ ...overrides, [t.merchant]: e.target.value })}>
                {ALL_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
