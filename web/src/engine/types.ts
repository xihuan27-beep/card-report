/** 날짜는 "YYYY-MM-DD" 문자열로 다룬다 (시간대 문제를 피하려고). */
export interface Transaction {
  date: string;
  merchant: string;
  amount: number; // 이번 명세서 청구액(원). 취소/환불은 음수
  category: string;
  categorySource: "rule" | "override" | "default";
  installmentNo: number | null;
  installmentTotal: number | null;
  originalAmount: number | null;
  time: string | null; // "HH:MM" — 대부분의 국내 명세서엔 없음
}

export interface Statement {
  transactions: Transaction[];
  billingMonth: string | null; // "2026-11" 결제월
  periodStart: string | null;
  periodEnd: string | null;
  statedTotal: number | null; // 명세서에 적힌 청구 합계 (검산용)
  warnings: string[];
}

export type Rule =
  | { metric: "amount"; category?: string; weekdays?: number[]; lateNight?: boolean; max: number; baseline: number }
  | { metric: "absent"; merchant: string; max: 0; baseline: number };

export interface Finding {
  id: string;
  kind: "category_amount" | "weekday_category" | "late_night" | "subscription";
  title: string;
  category: string | null;
  txCount: number;
  amount: number;
  saving: number;
  target: Rule;
  evidence: string[];
}

export interface Action {
  id: string;
  text: string;
  expectedSaving: number;
  rule: Rule;
  basis: string;
  plan?: string; // "만약 … → 대신 …" (채점하지 않고 보여주기만)
}

export interface GradeRow {
  id: string;
  text: string;
  plan?: string;
  status: "지킴" | "못 지킴" | "판정 불가";
  detail: string;
  baseline: number;
  actual: number;
  target: number;
  saved: number;    // 지난달 − 이번 달 (음수면 더 씀)
  promised: number; // 지난달 − 목표 (약속했던 금액)
}

export interface Grading {
  results: GradeRow[];
  kept: number;
  judged: number;
  savedTotal: number;  // 약속한 항목 전체의 지난달 대비 변화 (참고용)
  keptAmount: number;  // 지켜낸 금액: 지킨 약속의 (지난달 − 목표) 합
}

export interface Forecast {
  nextTotal: number;
  installments: { merchant: string; nextNo: number; total: number; amount: number }[];
  installmentsSum: number;
  fixed: { merchant: string; amount: number }[];
  fixedSum: number;
  variableBaseline: number;
  variableThisMonth: number;
}

export interface Report {
  billingMonth: string | null;
  period: [string | null, string | null];
  totalBilled: number;
  categories: { category: string; count: number; amount: number }[];
  findings: Finding[];
  forecast: Forecast;
  fixedMerchants: string[];
  actions: Action[];
  grading: Grading | null;
  forecastAccuracy: { predicted: number; actual: number; errorPct: number; within10pct: boolean } | null;
  needsReview: Transaction[];
  transactions: Transaction[];
  warnings: string[];
}

export const isInstallment = (t: Transaction) => (t.installmentTotal ?? 0) > 1;

/** 0=월 … 6=일 (파이썬 date.weekday()와 같게) */
export const weekday = (iso: string) => (new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7;
