/**
 * 카드 약속 — 화면 (기획 플로우 2차안)
 * ① 명세서 넣기 → ② 목표 정하기 → ③ 다음 달 명세서 넣기 → ④ 결과 + 다음 목표 → ⑤ 배지 획득 → ⑥ 배지 모음
 * - 약속은 카테고리 3개, 목표는 ▲▼ 5,000원 단위
 * - 지켜낸 금액 = 지킨 약속의 (지난달 − 목표) 합 = 약속할 때 본 '줄이는 금액' 그대로
 * - 배지 = 지킨 약속마다 하나 ("11월 카페 줄이기 성공")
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

type Phase = "upload" | "goals" | "next" | "badges" | "collection";

const monthOf = (r: Report | null) => (r?.period[0] ? `${+r.period[0].slice(5, 7)}월` : "");
const catOf = (a: Action) => (a.rule.metric === "amount" ? a.rule.category ?? a.text : a.text);
const snap = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v / STEP) * STEP));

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
      if (!r.transactions.length) throw new Error(r.warnings[0] ?? "거래를 찾지 못했습니다.");
      setDemoIdx(idx); setReport(r); setPhase("goals");
    } catch (e) {
      setError(`명세서를 읽지 못했습니다. ${(e as Error).message}`);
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

  return (
    <div className="page">
      <header className="top">
        <div className="brand"><span className="mark" aria-hidden>○</span>카드 약속</div>
        <nav className="nav">
          <button className="link" onClick={openCollection}>배지 {badges.length}</button>
          {phase !== "upload" && <button className="link" onClick={restart}>처음부터</button>}
        </nav>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}

      {phase === "upload" && (
        <Upload title="명세서 넣기" busy={busy} demoLabel="가상 명세서로 시연하기"
          onDemo={() => run(() => readDemo(DEMO[0]), null, "가상 명세서를 읽는 중…", 0)}
          onFile={(f) => run(() => readFile(f), null, "명세서를 읽는 중…", null)}
          extra={<PrevPromiseLoader onLoad={(p) => {
            setPromise(p); setDemoIdx(null); store(KEY.promise, { promise: p, demoIdx: null }); setPhase("next");
          }} />} />
      )}

      {phase === "goals" && report && <Goals key={report.period[0]} report={report} prev={promise} onCommit={commit} />}

      {phase === "next" && promise && (
        <Upload title="다음 달 명세서 넣기" busy={busy} lead={<PromiseSummary promise={promise} />}
          demoLabel={demoIdx !== null && demoIdx + 1 < DEMO.length ? `⏩ 한 달 뒤로 · 시연용 ${+DEMO[demoIdx + 1].slice(5, 7)}월 명세서` : null}
          onDemo={() => run(() => readDemo(DEMO[demoIdx! + 1]), promise, "한 달 뒤 명세서를 읽는 중…", demoIdx! + 1)}
          onFile={(f) => run(() => readFile(f), promise, "명세서를 채점하는 중…", null)}
          extra={<SavePromise promise={promise} />} />
      )}

      {phase === "badges" && <Earned badges={earned} onCollection={openCollection} onNext={() => setPhase("next")} />}

      {phase === "collection" && <Collection badges={badges} onBack={() => setPhase(back)} />}

      <footer className="foot">명세서는 이 브라우저 안에서만 읽습니다. 어디에도 전송되지 않습니다.</footer>
    </div>
  );
}

/* ───────── ①·③ 명세서 넣기 ───────── */
function Upload({ title, busy, demoLabel, onDemo, onFile, lead, extra }: {
  title: string; busy: string | null; demoLabel: string | null; onDemo: () => void; onFile: (f: File) => void;
  lead?: React.ReactNode; extra?: React.ReactNode;
}) {
  const [drag, setDrag] = useState(false);
  return (
    <section className="center">
      <h1 className="title">{title}</h1>
      {lead}
      <label className={`drop ${drag ? "drag" : ""} ${busy ? "busy" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f && !busy) onFile(f); }}>
        <input type="file" accept=".pdf,.csv" disabled={!!busy}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
        <span className="drop-icon" aria-hidden>PDF</span>
        <span className="drop-main">{busy ?? "PDF 업로드"}</span>
        <span className="drop-sub">끌어다 놓거나 눌러서 고르기 · 텍스트로 된 PDF 또는 카드사 엑셀(CSV)</span>
      </label>
      {demoLabel && <button className="btn wide" onClick={onDemo} disabled={!!busy}>{demoLabel}</button>}
      {extra}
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
      <ul>{promise.actions.map((a) => (
        <li key={a.id}><span>{catOf(a)}</span><b>{won(a.rule.max)} 이하</b></li>
      ))}</ul>
      <div className="pocket-foot">다 지키면 {won(total)} 덜 씁니다</div>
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

/* ───────── ② 목표 정하기 / ④ 결과 + 다음 목표 ───────── */
function Goals({ report, prev, onCommit }: { report: Report; prev: Report | null; onCommit: (p: Report) => void }) {
  const g = report.grading;
  const [targets, setTargets] = useState<Record<string, number>>(() =>
    Object.fromEntries(report.actions.map((a) => [a.id, snap(a.rule.max, a.rule.baseline)])));
  const saving = report.actions.reduce((s, a) => s + (a.rule.baseline - targets[a.id]), 0);
  const fc = report.forecast;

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
      <section className="center">
        <h1 className="title">줄일 만한 반복 지출이 없어요</h1>
        <p className="muted">이번 명세서에서는 같은 카테고리로 세 번 이상 쓴 재량 지출을 찾지 못했습니다.</p>
      </section>
    );

  return (
    <section>
      {g && (
        <div className="kept">
          <div className="eyebrow">{monthOf(prev)} 약속 · {g.judged}개 중 {g.kept}개 지킴</div>
          <div className="kept-num">{won(g.keptAmount)}</div>
          <div className="kept-lbl">약속을 지켜낸 금액</div>
        </div>
      )}

      <div className="sum-line"><span>{monthOf(report)} 합계</span><b>{won(report.totalBilled)}</b></div>

      <div className="table" role="table" aria-label={g ? "결과와 다음 달 목표" : "목표 설정"}>
        <div className="thead" role="row">
          <span role="columnheader">항목</span>
          <span role="columnheader">{g ? "결과" : "이번 달 금액"}</span>
          <span role="columnheader">{g ? "다음 달 목표" : "목표 설정"}</span>
          <span role="columnheader" className="r">줄이는 금액</span>
        </div>
        {report.actions.map((a, i) => (
          <GoalRow key={a.id} n={i + 1} a={a} result={g?.results.find((r) => r.id === a.id)} target={targets[a.id]}
            onTarget={(v) => setTargets((t) => ({ ...t, [a.id]: v }))} evidence={evidenceFor(report, catOf(a))} />
        ))}
      </div>

      {report.forecastAccuracy && (
        <p className="accuracy">
          예상 청구액 {won(report.forecastAccuracy.predicted)} → 실제 {won(report.forecastAccuracy.actual)}
          <span> (오차 {report.forecastAccuracy.errorPct > 0 ? "+" : ""}{report.forecastAccuracy.errorPct}%)</span>
        </p>
      )}

      <div className="commit">
        <div>
          <div className="eyebrow">다음 달 예상 청구액</div>
          <div className="forecast">
            <s>{won(fc.nextTotal)}</s><span aria-hidden>→</span><b>{won(Math.max(0, fc.nextTotal - saving))}</b>
          </div>
        </div>
        <button className="btn primary" onClick={commit}>약속하기</button>
      </div>
    </section>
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
      <div className="cell r save-amt" role="cell">− {won(base - target)}</div>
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
    <section className="center">
      <h1 className="title">{onlyFirst ? "첫 약속을 했어요" : "약속을 지켰어요"}</h1>
      <p className="muted">배지 {badges.length}개를 받았어요</p>
      <div className="badges">{badges.map((b, i) => <BadgeCard key={b.id} b={b} delay={i} />)}</div>
      <button className="btn primary wide" onClick={share}>친구와 공유하기</button>
      <p className="note">금액은 빼고 배지 이름만 공유됩니다.</p>
      {toast && <p className="toast" role="status">{toast}</p>}
      <button className="btn wide" onClick={onCollection}>모은 배지 보러가기</button>
      <button className="link save-link" onClick={onNext}>다음 달 명세서 넣으러 가기 →</button>
    </section>
  );
}

function BadgeCard({ b, locked = false, delay = 0 }: { b: Omit<Badge, "month"> & { month?: string }; locked?: boolean; delay?: number }) {
  return (
    <div className={`badge-card ${locked ? "locked" : ""}`} style={{ animationDelay: `${delay * 120}ms` }}>
      <BadgeArt badge={b} locked={locked} />
      <div className="cap">{b.title}</div>
    </div>
  );
}

/* ───────── ⑥ 배지 모음 ───────── */
function Collection({ badges, onBack }: { badges: Badge[]; onBack: () => void }) {
  const lockedKinds = LOCKED_PREVIEW.filter((l) => !badges.some((b) => b.kind === l.kind));
  return (
    <section className="center wide-center">
      <h1 className="title">배지 모음</h1>
      <p className="muted">{badges.length ? `${badges.length}개 모았어요` : "아직 모은 배지가 없어요. 약속을 지키면 배지가 생깁니다."}</p>
      <div className="badges grid">
        {badges.map((b) => <BadgeCard key={b.id} b={b} />)}
        {lockedKinds.map((b) => <BadgeCard key={b.id} b={b} locked />)}
      </div>
      <button className="btn wide" onClick={onBack}>돌아가기</button>
    </section>
  );
}
