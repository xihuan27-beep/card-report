/**
 * 카드 약속 — 화면 (데스크톱 기준)
 * ① 명세서 넣기 → ② 목표 정하기 → ③ 다음 달 명세서 넣기 → ④ 결과 + 다음 목표 → ⑤ 배지 획득 → ⑥ 배지 모음
 * - 약속은 카테고리 3개, 목표는 ▲▼ 5,000원 단위
 * - 지켜낸 금액 = 지킨 약속의 (지난달 − 목표) 합 = 약속할 때 본 '줄이는 금액' 그대로
 * - 배지는 모두 '약속을 지켰는가'에서만 나온다 (badges.ts)
 * 명세서는 브라우저 안에서만 읽고 어디에도 보내지 않는다.
 */
import { useEffect, useMemo, useState } from "react";
import { analyze, evidenceFor, won, type Input } from "./engine/analyze";
import type { Action, GradeRow, Report } from "./engine/types";
import { BadgeArt } from "./BadgeArt";
import { badgesFor, firstPromiseBadge, LOCKED_PREVIEW, type Badge, type GradeEvent } from "./badges";

const STEP = 5_000;
const DEMO = ["2026-10", "2026-11", "2026-12"];
const KEY = { promise: "card-promise:v2", badges: "card-badges:v2", history: "card-history:v1" };
const PRIVACY = "명세서는 이 브라우저 안에서만 읽습니다. 어디에도 전송되지 않습니다.";
const STEPS = ["명세서 넣기", "목표 정하기", "다음 달 명세서", "결과", "배지"];

type Phase = "upload" | "goals" | "next" | "badges" | "collection";

const monthOf = (r: Report | null) => (r?.period[0] ? `${+r.period[0].slice(5, 7)}월` : "");
const catOf = (a: Action) => (a.rule.metric === "amount" ? a.rule.category ?? a.text : a.text);
/** 목표를 5,000원 단위로 맞춘다. 반올림하면 현재 금액 이상이 될 때는 한 단계 아래로 (줄이는 금액이 0원이 되지 않게) */
const snap = (v: number, max: number) => {
  let t = Math.round(v / STEP) * STEP;
  if (t >= max && max > 0) t = Math.floor((max - 1) / STEP) * STEP;
  return Math.max(0, t);
};

function load<T>(k: string, fallback: T): T {
  try { const raw = localStorage.getItem(k); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function store(k: string, v: unknown) {
  try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 */ }
}

async function pdfInput(buf: ArrayBuffer): Promise<Input> {
  const { pdfToText } = await import("./engine/pdf");
  return { kind: "pdf-text", text: await pdfToText(buf) };
}
const readFile = async (f: File): Promise<Input> =>
  f.name.toLowerCase().endsWith(".csv") ? { kind: "csv", text: await f.text() } : pdfInput(await f.arrayBuffer());
const readDemo = async (m: string) =>
  pdfInput(await (await fetch(`${import.meta.env.BASE_URL}samples/statement_${m}.pdf`)).arrayBuffer());

export default function App() {
  const saved = useMemo(() => load<{ promise: Report; demoIdx: number | null } | null>(KEY.promise, null), []);
  const [phase, setPhase] = useState<Phase>(saved ? "next" : "upload");
  const [report, setReport] = useState<Report | null>(null);
  const [promise, setPromise] = useState<Report | null>(saved?.promise ?? null);
  const [demoIdx, setDemoIdx] = useState<number | null>(saved?.demoIdx ?? null);
  const [badges, setBadges] = useState<Badge[]>(() => load<Badge[]>(KEY.badges, []));
  const [history, setHistory] = useState<GradeEvent[]>(() => load<GradeEvent[]>(KEY.history, []));
  const [earned, setEarned] = useState<Badge[]>([]);
  const [back, setBack] = useState<Phase>("upload");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [phase]);

  async function run(read: () => Promise<Input>, prev: Report | null, label: string, idx: number | null) {
    setBusy(label); setError(null);
    try {
      const r = analyze(await read(), prev);
      if (!r.transactions.length)
        throw new Error("거래를 한 건도 찾지 못했습니다. 스캔본(이미지) PDF라면 카드사 홈페이지에서 엑셀로 내려받아 CSV로 저장해 넣어 주세요.");
      setDemoIdx(idx); setReport(r); setPhase("goals");
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(null); }
  }

  function commit(p: Report) {
    setPromise(p);
    store(KEY.promise, { promise: p, demoIdx });
    const month = monthOf(p);
    let candidates: Badge[] = [];
    if (p.grading && !history.some((e) => e.month === month)) {
      candidates = badgesFor(month, p.grading, history);
      const ev: GradeEvent = { month, judged: p.grading.judged, keptAmount: p.grading.keptAmount,
        kept: p.grading.results.filter((r) => r.status === "지킴").map((r) => r.id.replace(/^cat:/, "")) };
      const h = [...history, ev]; setHistory(h); store(KEY.history, h);
    }
    if (!badges.some((b) => b.kind === "first")) candidates.unshift(firstPromiseBadge(month));
    const fresh = candidates.filter((b) => !badges.some((x) => x.id === b.id));
    if (fresh.length) { const all = [...badges, ...fresh]; setBadges(all); store(KEY.badges, all); }
    setEarned(fresh);
    setPhase(fresh.length ? "badges" : "next");
  }

  function restart() {
    store(KEY.promise, null); store(KEY.history, null); store(KEY.badges, null);
    setHistory([]); setBadges([]);
    setPromise(null); setReport(null); setDemoIdx(null); setPhase("upload"); setError(null);
  }

  const openCollection = () => { if (phase !== "collection") setBack(phase); setPhase("collection"); };
  const step = phase === "upload" ? 1 : phase === "next" ? 3 : phase === "goals" ? (report?.grading ? 4 : 2) : phase === "badges" ? 5 : 0;

  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><span className="mark" aria-hidden>○</span>카드 약속</div>
        <ol className="steps" aria-label="진행 단계">
          {STEPS.map((s, i) => (
            <li key={s} className={i + 1 === step ? "on" : i + 1 < step ? "done" : ""}>
              <span className="num">{i + 1}</span>{s}
            </li>
          ))}
        </ol>
        <nav className="nav">
          <button className="pill" onClick={openCollection}>배지 {badges.length}</button>
          {phase !== "upload" && <button className="link" onClick={restart}>처음부터</button>}
        </nav>
      </header>

      <main className="page">
        {phase === "upload" && (
          <UploadPage eyebrow="STEP 1" title={<>카드 명세서를<br />넣어 주세요</>}
            desc="명세서에서 줄일 만한 지출 세 가지를 찾아, 다음 달 목표 금액을 제안합니다."
            busy={busy} error={error} demoLabel="가상 명세서로 시연하기"
            onDemo={() => run(() => readDemo(DEMO[0]), null, "가상 명세서를 읽는 중…", 0)}
            onFile={(f) => run(() => readFile(f), null, "명세서를 읽는 중…", null)}
            extra={<PrevPromiseLoader onLoad={(p) => {
              setPromise(p); setDemoIdx(null); store(KEY.promise, { promise: p, demoIdx: null }); setPhase("next");
            }} />} />
        )}

        {phase === "goals" && report && <Goals key={report.period[0]} report={report} prev={promise} onCommit={commit} />}

        {phase === "next" && promise && (
          <UploadPage eyebrow="STEP 3 · 한 달 뒤" title={<>다음 달 명세서를<br />넣어 주세요</>}
            desc="약속을 지켰는지 금액으로 채점합니다."
            side={<PromiseSummary promise={promise} />}
            busy={busy} error={error}
            demoLabel={demoIdx !== null && demoIdx + 1 < DEMO.length ? `⏩ 한 달 뒤로 · 시연용 ${+DEMO[demoIdx + 1].slice(5, 7)}월 명세서` : null}
            onDemo={() => run(() => readDemo(DEMO[demoIdx! + 1]), promise, "한 달 뒤 명세서를 읽는 중…", demoIdx! + 1)}
            onFile={(f) => run(() => readFile(f), promise, "명세서를 채점하는 중…", null)}
            extra={<SavePromise promise={promise} />} />
        )}

        {phase === "badges" && <Earned badges={earned} onCollection={openCollection} onNext={() => setPhase("next")} />}

        {phase === "collection" && <Collection badges={badges} history={history} onBack={() => setPhase(back)} />}
      </main>

      {phase !== "upload" && <footer className="foot">{PRIVACY}</footer>}
    </div>
  );
}

/* ───────── ①·③ 명세서 넣기 ───────── */
function UploadPage({ eyebrow, title, desc, side, busy, error, demoLabel, onDemo, onFile, extra }: {
  eyebrow: string; title: React.ReactNode; desc: string; side?: React.ReactNode; busy: string | null; error: string | null;
  demoLabel: string | null; onDemo: () => void; onFile: (f: File) => void; extra?: React.ReactNode;
}) {
  const [drag, setDrag] = useState(false);
  return (
    <section className="split">
      <div className="split-text">
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="display">{title}</h1>
        <p className="lead">{desc}</p>
        {side ?? <p className="privacy"><span aria-hidden>🔒</span> {PRIVACY}</p>}
      </div>
      <div className="split-action">
        {error && (
          <div className="alert" role="alert">
            <b>명세서를 읽지 못했어요</b>
            <span>{error}</span>
          </div>
        )}
        <label className={`drop ${drag ? "drag" : ""} ${busy ? "busy" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f && !busy) onFile(f); }}>
          <input type="file" accept=".pdf,.csv" disabled={!!busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
          {busy ? <span className="spinner" aria-hidden /> : <span className="drop-icon" aria-hidden>PDF</span>}
          <span className="drop-main">{busy ?? "PDF 업로드"}</span>
          <span className="drop-sub">끌어다 놓거나 눌러서 고르기 · 텍스트로 된 PDF 또는 카드사 엑셀(CSV)</span>
        </label>
        {demoLabel && <button className="btn wide" onClick={onDemo} disabled={!!busy}>{demoLabel}</button>}
        {extra}
      </div>
    </section>
  );
}

function PrevPromiseLoader({ onLoad }: { onLoad: (p: Report) => void }) {
  return (
    <label className="small-file">
      지난달에 저장한 약속 파일(.json)이 있나요? <span className="pick-file">파일 고르기</span>
      <input type="file" accept=".json" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (f) try { onLoad(JSON.parse(await f.text())); } catch { /* 잘못된 파일은 무시 */ }
      }} />
    </label>
  );
}

function PromiseSummary({ promise }: { promise: Report }) {
  const total = promise.actions.reduce((s, a) => s + a.expectedSaving, 0);
  return (
    <div className="pocket">
      <div className="eyebrow light">{monthOf(promise)} 명세서로 한 약속</div>
      <ul>{promise.actions.map((a, i) => (
        <li key={a.id}><span><em>{i + 1}</em>{catOf(a)}</span><b>{won(a.rule.max)} 이하</b></li>
      ))}</ul>
      <div className="pocket-foot">다 지키면 <b>{won(total)}</b> 덜 씁니다</div>
    </div>
  );
}

function SavePromise({ promise }: { promise: Report }) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(promise)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `카드약속_${monthOf(promise)}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  return <button className="link save-link" onClick={download}>약속을 파일로 저장 (다른 기기에서 채점할 때)</button>;
}

/* ───────── ②·④ 목표 정하기 / 결과 + 다음 목표 ───────── */
function Goals({ report, prev, onCommit }: { report: Report; prev: Report | null; onCommit: (p: Report) => void }) {
  const g = report.grading;
  const [targets, setTargets] = useState<Record<string, number>>(() =>
    Object.fromEntries(report.actions.map((a) => [a.id, snap(a.rule.max, a.rule.baseline)])));
  const saving = report.actions.reduce((s, a) => s + (a.rule.baseline - targets[a.id]), 0);
  const fc = report.forecast;
  const fa = report.forecastAccuracy;

  function commit() {
    const actions: Action[] = report.actions.map((a) => {
      const max = targets[a.id];
      return { ...a, rule: { ...a.rule, max } as Action["rule"], expectedSaving: a.rule.baseline - max,
        text: `${catOf(a)} ${won(max)} 이하` };
    });
    onCommit({ ...report, actions });
  }

  if (!report.actions.length)
    return (
      <section className="empty">
        <div className="eyebrow">{monthOf(report)} 명세서</div>
        <h1 className="display">줄일 만한 반복 지출이 없어요</h1>
        <p className="lead">같은 카테고리에서 세 번 이상 쓴 재량 지출을 찾지 못했습니다. 이번 달 합계는 {won(report.totalBilled)}입니다.</p>
      </section>
    );

  return (
    <>
      {g ? (
        <section className="hero-row">
          <div className="hero-main">
            <div className="eyebrow">STEP 4 · {monthOf(prev)} 약속 결과</div>
            <div className="kept-num">{won(g.keptAmount)}</div>
            <div className="kept-lbl">약속을 지켜낸 금액</div>
          </div>
          <dl className="stats">
            <div><dt>지킨 약속</dt><dd><b>{g.kept}</b> / {g.judged}개</dd></div>
            <div><dt>{monthOf(report)} 합계</dt><dd>{won(report.totalBilled)}</dd></div>
            {fa && <div><dt>예상 → 실제 청구액</dt><dd>{won(fa.predicted)} → {won(fa.actual)} <small>(오차 {fa.errorPct > 0 ? "+" : ""}{fa.errorPct}%)</small></dd></div>}
          </dl>
        </section>
      ) : (
        <section className="page-head">
          <div className="eyebrow">STEP 2 · {monthOf(report)} 명세서</div>
          <h1 className="display">다음 달 목표를 정해 주세요</h1>
          <p className="lead">명세서에서 줄일 만한 지출 세 가지를 찾았어요. ▲▼로 목표 금액을 조절하세요.</p>
        </section>
      )}

      <section className="workspace">
        <div className="table" role="table" aria-label={g ? "결과와 다음 달 목표" : "목표 설정"}>
          <div className="thead" role="row">
            <span role="columnheader">항목</span>
            <span role="columnheader">{g ? `${monthOf(report)} 결과` : "이번 달 금액"}</span>
            <span role="columnheader">{g ? "다음 달 목표" : "목표 설정"}</span>
            <span role="columnheader" className="r">줄이는 금액</span>
          </div>
          {report.actions.map((a, i) => (
            <GoalRow key={a.id} n={i + 1} a={a} result={g?.results.find((r) => r.id === a.id)} target={targets[a.id]}
              onTarget={(v) => setTargets((t) => ({ ...t, [a.id]: v }))} evidence={evidenceFor(report, catOf(a))} />
          ))}
        </div>

        <aside className="panel" aria-label="약속 요약">
          {!g && <div className="panel-row"><span>{monthOf(report)} 합계</span><b>{won(report.totalBilled)}</b></div>}
          <div className="panel-row"><span>약속 {report.actions.length}개로 줄이는 금액</span><b className="chip">{won(saving)}</b></div>
          <div className="panel-forecast">
            <div className="eyebrow">다음 달 예상 청구액</div>
            <div className="was">그대로 쓰면 <s>{won(fc.nextTotal)}</s></div>
            <div className="now-amt">{won(Math.max(0, fc.nextTotal - saving))}</div>
            <div className="small">약속을 다 지키면</div>
          </div>
          <button className="btn primary wide big" onClick={commit}>약속하기</button>
          <p className="fine">할부 {won(fc.installmentsSum)} · 정기 결제 {won(fc.fixedSum)} · 변동 지출 기준 {won(fc.variableBaseline)}</p>
        </aside>
      </section>
    </>
  );
}

function GoalRow({ n, a, result, target, onTarget, evidence }: {
  n: number; a: Action; result?: GradeRow; target: number; onTarget: (v: number) => void; evidence: string[];
}) {
  const base = a.rule.baseline;
  const change = result ? result.actual - result.baseline : 0;
  const cat = catOf(a);
  return (
    <div className="trow" role="row">
      <div className="cell name" role="cell">
        <span className="n">{n}.</span> {cat}
        <details className="evidence">
          <summary>근거 {evidence.length}건 보기</summary>
          <ul>{evidence.map((e) => <li key={e}>{e}</li>)}</ul>
        </details>
      </div>
      <div className="cell" role="cell">
        {result ? (
          <div className={`result ${result.status === "지킴" ? "ok" : "miss"}`}>
            <b>{result.status === "지킴" ? "성공!" : "실패 ㅠㅠ"}</b>
            <span>{won(result.actual)} <em>({change > 0 ? "+" : change < 0 ? "−" : "±"}{Math.abs(change).toLocaleString("ko-KR")})</em></span>
          </div>
        ) : (
          <span className="now">현재 {won(base)}</span>
        )}
      </div>
      <div className="cell" role="cell">
        <div className="stepper">
          <span className="val">{won(target)} <small>이하</small></span>
          <span className="arrows">
            <button aria-label={`${cat} 목표 5,000원 올리기`} disabled={target >= base} onClick={() => onTarget(Math.min(base, target + STEP))}>▲</button>
            <button aria-label={`${cat} 목표 5,000원 내리기`} disabled={target <= 0} onClick={() => onTarget(Math.max(0, target - STEP))}>▼</button>
          </span>
        </div>
      </div>
      <div className="cell r" role="cell"><span className="save-amt">− {won(base - target)}</span></div>
    </div>
  );
}

/* ───────── ⑤ 배지 획득 ───────── */
function Earned({ badges, onCollection, onNext }: { badges: Badge[]; onCollection: () => void; onNext: () => void }) {
  const [toast, setToast] = useState<string | null>(null);
  const onlyFirst = badges.every((b) => b.kind === "first");
  async function share() {
    const text = `카드 약속 ○ ${badges.map((b) => b.title).join(" · ")}`;
    try {
      if (navigator.share) await navigator.share({ title: "카드 약속 배지", text });
      else { await navigator.clipboard.writeText(text); setToast("공유 문구를 복사했어요"); }
    } catch { /* 사용자가 취소 */ }
  }
  return (
    <section className="celebrate">
      <div className="eyebrow">STEP 5</div>
      <h1 className="display">{onlyFirst ? "첫 약속을 했어요" : "약속을 지켰어요"}</h1>
      <p className="lead">배지 {badges.length}개를 받았어요</p>
      <div className="badges stage">{badges.map((b, i) => <BadgeCard key={b.id} b={b} delay={i} size={150} />)}</div>
      <div className="actions">
        <button className="btn primary big" onClick={share}>친구와 공유하기</button>
        <button className="btn big" onClick={onCollection}>모은 배지 보러가기</button>
      </div>
      <p className="fine">공유할 때는 금액 없이 배지 이름만 나갑니다.</p>
      {toast && <p className="toast" role="status">{toast}</p>}
      <button className="link" onClick={onNext}>다음 달 명세서 넣으러 가기 →</button>
    </section>
  );
}

function BadgeCard({ b, locked = false, delay = 0, size = 120 }: {
  b: Omit<Badge, "month"> & { month?: string }; locked?: boolean; delay?: number; size?: number;
}) {
  return (
    <div className={`badge-card ${locked ? "locked" : ""}`} style={{ animationDelay: `${delay * 120}ms` }}>
      <BadgeArt badge={b} locked={locked} size={size} />
      <div className="cap">{b.title}</div>
    </div>
  );
}

/* ───────── ⑥ 배지 모음 ───────── */
function Collection({ badges, history, onBack }: { badges: Badge[]; history: GradeEvent[]; onBack: () => void }) {
  const lockedKinds = LOCKED_PREVIEW.filter((l) => !badges.some((b) => b.kind === l.kind));
  const totalKept = history.reduce((s, e) => s + e.keptAmount, 0);
  const keptCount = history.reduce((s, e) => s + e.kept.length, 0);
  const judged = history.reduce((s, e) => s + e.judged, 0);
  return (
    <>
      <section className="hero-row">
        <div className="hero-main">
          <div className="eyebrow">배지 모음</div>
          <h1 className="display">{badges.length ? `배지 ${badges.length}개를 모았어요` : "아직 모은 배지가 없어요"}</h1>
        </div>
        <dl className="stats">
          <div><dt>지켜낸 금액 누적</dt><dd><b>{won(totalKept)}</b></dd></div>
          <div><dt>지킨 약속</dt><dd>{keptCount} / {judged}개</dd></div>
          <div><dt>채점한 달</dt><dd>{history.length}달</dd></div>
        </dl>
      </section>
      <section className="badges grid">
        {badges.map((b) => <BadgeCard key={b.id} b={b} size={140} />)}
        {lockedKinds.map((b) => <BadgeCard key={b.id} b={b} locked size={140} />)}
      </section>
      <div className="actions"><button className="btn big" onClick={onBack}>돌아가기</button></div>
    </>
  );
}
