/**
 * A. 명세서 파서 — 텍스트/CSV에서 거래를 추출하고 카테고리를 붙인다 (card_report/parser.py 이식).
 * 카드사마다 레이아웃이 다르므로 '날짜로 시작하고 금액으로 끝나는 줄'이라는 최소 공통 규칙을 쓴다.
 */
import { classifyRule } from "./categories";
import type { Statement, Transaction } from "./types";

const DATE_RE = /^(?:(\d{4}|\d{2})[./-])?(\d{1,2})[./-](\d{1,2})(?=\s)/;
const TIME_RE = /^\s*([0-2]\d:[0-5]\d)(?::[0-5]\d)?\s/;
const AMOUNT_RE = /^-?\d{1,3}(?:,\d{3})+$|^-?\d+$/;
const INSTALL_RE = /^(?:할부\s*)?(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*개월)?$/;
const INSTALL_TOTAL_ONLY_RE = /^(\d{1,2})개월$/;
const BILLING_RE = /(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(?:분|청구|결제|이용대금)/;
const PERIOD_RE =
  /이용\s*기간\s*:?\s*(20\d{2}[./-]\d{1,2}[./-]\d{1,2})\s*[~\-]\s*(20\d{2}[./-]\d{1,2}[./-]\d{1,2})/;
const TOTAL_RE = /(?:청구\s*금액|결제\s*하실\s*금액|이번\s*달\s*결제\s*금액|합\s*계)\s*:?\s*(-?[\d,]+)\s*원?/;
const SKIP_WORDS = ["합계", "소계", "총액", "청구금액", "결제하실", "이용기간", "결제일", "페이지"];

const toInt = (s: string) => parseInt(s.replace(/,/g, ""), 10);
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function validDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toIso(s: string): string {
  const [y, m, d] = s.split(/[./-]/).map(Number);
  return iso(y, m, d);
}

export function emptyStatement(): Statement {
  return { transactions: [], billingMonth: null, periodStart: null, periodEnd: null, statedTotal: null, warnings: [] };
}

export function parseText(text: string, defaultYear?: number): Statement {
  const stmt = emptyStatement();
  let m: RegExpMatchArray | null;
  if ((m = text.match(BILLING_RE))) stmt.billingMonth = `${m[1]}-${pad(+m[2])}`;
  if ((m = text.match(PERIOD_RE))) [stmt.periodStart, stmt.periodEnd] = [toIso(m[1]), toIso(m[2])];
  if ((m = text.match(TOTAL_RE))) stmt.statedTotal = toInt(m[1]);

  const yearHint = defaultYear ?? (stmt.periodEnd ? +stmt.periodEnd.slice(0, 4) : new Date().getFullYear());

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || SKIP_WORDS.some((w) => line.includes(w))) continue;
    const dm = line.match(DATE_RE);
    if (!dm) continue;
    const tx = parseLine(line, dm, yearHint, stmt);
    if (tx) stmt.transactions.push(tx);
    else stmt.warnings.push(`읽지 못한 줄: ${line}`);
  }
  return stmt;
}

function parseLine(line: string, dm: RegExpMatchArray, yearHint: number, stmt: Statement): Transaction | null {
  const y = dm[1];
  let year = y ? (y.length === 2 ? 2000 + +y : +y) : yearHint;
  const mo = +dm[2], d = +dm[3];
  if (!validDate(year, mo, d)) return null;
  // 연도가 없는 MM.DD 형식이고 이용기간을 알면, 기간 밖이면 전년도로 본다 (12월→1월 경계)
  if (!y && stmt.periodEnd && iso(year, mo, d) > stmt.periodEnd) year -= 1;
  const date = iso(year, mo, d);

  let rest = line.slice(dm[0].length);
  let time: string | null = null;
  const tm = rest.match(TIME_RE);
  if (tm) { time = tm[1]; rest = rest.slice(tm[0].length); }

  const tokens = rest.split(/\s+/).filter(Boolean);
  const amounts: number[] = [];
  let instNo: number | null = null, instTot: number | null = null;
  while (tokens.length) {
    const tok = tokens[tokens.length - 1];
    let im: RegExpMatchArray | null;
    if (AMOUNT_RE.test(tok)) amounts.unshift(toInt(tok));
    else if (instTot === null && (im = tok.match(INSTALL_RE))) { instNo = +im[1]; instTot = +im[2]; }
    else if (instTot === null && (im = tok.match(INSTALL_TOTAL_ONLY_RE))) instTot = +im[1];
    else if (!["일시불", "원", "할부"].includes(tok)) break;
    tokens.pop();
  }
  const merchant = tokens.join(" ").trim();
  if (!merchant || !amounts.length) return null;

  const cancel = merchant.includes("취소") || merchant.includes("환불");
  let billed = amounts[amounts.length - 1];
  const original = amounts.length >= 2 ? amounts[0] : null;
  if (instTot && instNo === null && amounts.length >= 3 && amounts[1] <= instTot) instNo = amounts[1];
  if (cancel && billed > 0) billed = -billed;
  return {
    date, merchant, amount: billed, time, category: "미분류", categorySource: "rule",
    installmentNo: instNo, installmentTotal: instTot,
    originalAmount: instTot && instTot > 1 ? original : null,
  };
}

/** 카드사 엑셀을 CSV로 저장한 파일. 헤더: date, merchant, amount [, time, installment, category] */
export function parseCsv(text: string): Statement {
  const stmt = emptyStatement();
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return stmt;
  const head = splitCsv(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (row: string[], name: string) => (head.indexOf(name) >= 0 ? (row[head.indexOf(name)] ?? "").trim() : "");
  for (const l of lines.slice(1)) {
    const row = splitCsv(l);
    const inst = col(row, "installment").match(INSTALL_RE);
    const cat = col(row, "category");
    stmt.transactions.push({
      date: toIso(col(row, "date")), merchant: col(row, "merchant"), amount: toInt(col(row, "amount")),
      time: col(row, "time") || null, installmentNo: inst ? +inst[1] : null, installmentTotal: inst ? +inst[2] : null,
      originalAmount: col(row, "original_amount") ? toInt(col(row, "original_amount")) : null,
      category: cat || "미분류", categorySource: cat ? "override" : "rule",
    });
  }
  return stmt;
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** 카테고리 부여. 우선순위: 사람이 고친 값(override) > 규칙 > 기타. */
export function classify(stmt: Statement, overrides: Record<string, string> = {}): void {
  for (const tx of stmt.transactions) {
    if (tx.categorySource === "override" && tx.category !== "미분류") continue;
    const rule = classifyRule(tx.merchant);
    if (overrides[tx.merchant]) { tx.category = overrides[tx.merchant]; tx.categorySource = "override"; }
    else if (rule) { tx.category = rule; tx.categorySource = "rule"; }
    else { tx.category = "기타"; tx.categorySource = "default"; }
  }
}

export const total = (s: Statement) => s.transactions.reduce((a, t) => a + t.amount, 0);

/** 파싱 후처리: 이용기간 보완, 검산, 분류. */
export function finalize(stmt: Statement, overrides: Record<string, string> = {}, source: "pdf" | "csv" = "pdf"): Statement {
  if (!stmt.transactions.length && source === "pdf")
    stmt.warnings.push("거래를 하나도 찾지 못했습니다. 이미지(스캔) PDF이거나 지원하지 않는 레이아웃일 수 있습니다. " +
      "카드사 홈페이지에서 엑셀로 내려받아 CSV로 저장한 뒤 넣어 주세요.");
  if (stmt.transactions.length && !stmt.periodStart) {
    const ds = stmt.transactions.map((t) => t.date).sort();
    stmt.periodStart = ds[0]; stmt.periodEnd = ds[ds.length - 1];
  }
  if (!stmt.billingMonth && stmt.periodEnd) stmt.billingMonth = stmt.periodEnd.slice(0, 7);
  const sum = total(stmt);
  if (stmt.statedTotal !== null && stmt.statedTotal !== sum)
    stmt.warnings.push(`검산 불일치: 명세서 합계 ${stmt.statedTotal.toLocaleString()}원 ≠ 추출 합계 ${sum.toLocaleString()}원 ` +
      `(차이 ${(stmt.statedTotal - sum).toLocaleString()}원). 빠진 거래가 있는지 확인하세요.`);
  classify(stmt, overrides);
  return stmt;
}
