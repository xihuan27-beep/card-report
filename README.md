# 카드 소비 리포트 에이전트

> **줄일 금액을 알려주는 데서 끝내지 않고, 다음 달 명세서로 지켰는지 채점한다.**

카드 명세서를 넣으면 줄일 금액과 함께 **다음 달 약속 3가지**를 제안하고, 다음 달 명세서로 **금액 기준으로 지켰는지 채점**합니다.

```
명세서 PDF/CSV + 지난달 report.json
  → A 파서(parser.py)       거래 추출 · 카테고리 분류 · 합계 검산
  → B 패턴(patterns.py)     카테고리/요일/시간대 묶기 · 아쉬운 지점 · 절감액(근거 거래 포함)
  → C 예측(forecast.py)     할부 다음 회차 + 정기 결제 + 변동 기준선 = 다음 명세서 예상액
  → D 실행·점검(actions.py) 실행 항목 3개(명세서로 판정 가능한 규칙) · 지난달 항목 채점
  → report.md / report.json / transactions.csv
```

## 폴더 구조

```
web/           웹 화면 (React + TypeScript, 브라우저에서 모두 처리)
card_report/   에이전트 코드 · 명령줄 (A 파서 · B 패턴 · C 예측 · D 실행·점검)
tests/         pytest 테스트
samples/       가상 명세서 PDF 3개월치와 생성 스크립트 (실제 카드사 양식 아님)
private/       실제 명세서를 두는 곳 — git에 올라가지 않음
```

## 시작하기

```bash
git clone <이 저장소 주소> && cd card-report
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m pytest
```

## 웹 화면 (`web/`)

브라우저 안에서 모두 처리합니다. 명세서 PDF는 브라우저(pdf.js)에서 읽고, 어디에도 전송하지 않습니다. 서버가 없어서 Vercel 같은 정적 호스팅에 그대로 올릴 수 있습니다.

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm test           # 엔진 테스트 (파이썬 엔진과 결과 일치 확인 포함)
npm run build      # dist/ 에 배포용 파일
```

① 명세서 넣기 → ② 약속하기 → ③ 한 달 살기 → ④ 채점 순서입니다.
**[가상 명세서로 시연하기]** → 약속 작성 → **[⏩ 한 달 뒤로]**를 누르면 가상 명세서 3개월치(10·11·12월 사용분)로 채점 흐름을 볼 수 있습니다. 약속은 브라우저에 저장되어 새로고침해도 남고, 파일(.json)로 내려받아 다른 기기에서 채점할 수도 있습니다.

화면 원칙
1. **채점이 먼저** — 지난달 약속 채점을 화면 맨 위에 둡니다. 지킨 약속은 ○, 못 지킨 약속은 △로 표시하고 줄어든 금액도 함께 보여줍니다.
2. **계획까지 써야 약속** — 약속마다 "만약 …하면 → 대신 …한다"를 반드시 채워야 합니다. "안 한다"처럼 부정형으로 쓰면 대신 할 행동을 쓰도록 안내합니다.
3. **승인은 필수 단계** — [이걸로 약속하기]를 눌러야 다음 달 채점 대상이 됩니다. 목표 금액은 직접 고칠 수 있습니다.
4. **근거는 한 단계 아래** — 근거 거래·예상 청구액·분류 수정은 접어 둡니다.

**Vercel 배포:** 새 프로젝트에서 이 저장소를 고르고 Root Directory를 `web`으로 지정하면 됩니다(Vite 자동 인식).

**엔진이 두 벌입니다.** 웹은 `web/src/engine/`(TypeScript), 명령줄은 `card_report/`(Python)입니다. 규칙을 바꾸면 둘 다 고친 뒤
`PYTHONPATH=. python web/scripts/make_fixtures.py`로 정답 파일을 다시 만들고 `npm test`로 두 엔진의 결과가 같은지 확인하세요.

## 명령줄 실행

```bash
python -m card_report samples/statement_2026-10.pdf -o out/10
python -m card_report samples/statement_2026-11.pdf --prev out/10/report.json -o out/11
```

실제 명세서는 `private/`에 넣고 돌리세요: `python -m card_report private/2026-11.pdf -o out/11`

## 함께 작업하는 방법

- `main`에 직접 올리지 말고 브랜치를 만들어 PR로 올립니다: `git switch -c 이름/작업내용`
- PR을 올리기 전에 `python -m pytest`가 통과하는지 확인합니다.
- **실제 명세서·거래 내역은 커밋 금지.** `private/`와 `out/`은 `.gitignore`로 막혀 있습니다.

## 사람의 확인·승인

- **분류 오류**: `transactions.csv`의 `category`를 고친 뒤 `--overrides out/11/transactions.csv`로 다시 실행.
- **실행 항목 현실성**: `report.json`의 `actions[].approved`를 `false`로 바꾸면 다음 달 채점에서 제외.
- **검산 불일치**: 명세서 합계와 추출 합계가 다르면 경고가 뜹니다. 빠진 줄은 "읽지 못한 줄"로 표시됩니다.

## 설계상의 결정과 한계

- 계산(합계·절감액·예측·채점)은 모두 결정론적 코드입니다. LLM은 `--llm`을 줄 때만, 규칙으로 분류 못 한
  가맹점명만 보냅니다(금액·날짜는 보내지 않음). `ANTHROPIC_API_KEY` 또는 `OPENAI_API_KEY` 필요.
- PDF 파서는 "날짜로 시작하고 금액으로 끝나는 줄" 규칙입니다. 카드사별 실제 양식으로는 아직 검증하지 않았고,
  스캔(이미지) PDF·암호 PDF는 읽지 못합니다. 이때는 카드사 엑셀을 CSV(`date,merchant,amount[,time,installment]`)로 넣으세요.
- 국내 명세서 대부분은 **결제 시각이 없어** 시간대 분석·심야 항목은 시각이 있는 입력에서만 동작합니다.
- **채점은 금액으로** 합니다: 약속한 범위(카테고리·요일)의 다음 달 지출이 목표 금액 이하면 지킴.
  "만약 …하면" 계획 자체는 명세서로 확인할 수 없으므로 채점하지 않고 함께 보여주기만 합니다.
- 목표 금액 가정: 해당 거래 횟수 40% 감축 × 평균 단가를 천 원 단위로 반올림. 구독은 해지(0원)가 목표.
- 예상 청구액은 "그대로 쓰면"과 "약속을 다 지키면" 두 가지로 보여줍니다.
