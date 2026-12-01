/** 튜토리얼 단계. target 은 리포트 화면 요소의 data-tour 값이다 (리포트 컴포넌트에는 이 속성만 붙인다). */
/** placement "left": 강조 영역이 커서 말풍선이 묻히는 단계는 말풍선을 화면 왼쪽(사이드바 위)에 둔다. 좁은 화면이면 기본 배치로. */
/** reveal: 이 단계에 들어갈 때 펼칠 접이식·도움말의 data-tour 값 (떠날 때 다시 닫는다). also: 함께 비출 다른 요소. */
/** demo: 강조 영역 위에 겹쳐 보여 줄 시연. "type" = 대상 안 입력 칸에 text 가 한 글자씩 쳐지는 모습,
 *  "click" = 마우스가 다가가 누르는 모습 (selector: 대상 안에서 가리킬 요소의 CSS 선택자, label: 그중 이 글자가 든 요소). 실제 앱 상태는 바뀌지 않는다. */
//  "hover" = 커서가 selector 로 고른 문장들을 차례로 가리키며 실제 hover 모습을 보여 준다.
//  "chart" = 커서가 대상 안 그래프의 한 날짜(가로 at 비율, 기본 0.7)에 올라가 그 날짜의 수치 상자를 띄운다.
//  toggles: 누르는 순간 reveal 의 실제 도움말을 열고, 잠시 뒤 닫기를 되풀이한다 (처음엔 닫힌 채로 시작).
export type TourDemo = { kind: "type"; text: string } | { kind: "click"; selector?: string; label?: string; toggles?: boolean } | { kind: "hover"; selector: string } | { kind: "chart"; at?: number }
export interface TourStep { target: string; title: string; body: string; placement?: "left"; reveal?: string; also?: string[]; demo?: TourDemo }

// 원래 리포트 둘러보기 (2026-12-01): 리포트를 열자마자 보이는 자리(제목·선택한 전략·과거 투자 결과·종목 구성)의 헷갈리는 낱말을 그 자리를 비추는 단계에서 바로 풀어 준다.
// 용어를 따로 모은 단계는 두지 않는다 (사용자 요청: 기존에 없던 걸 덧붙이기보다 보이는 곳에서 설명).
export const TOUR_STEPS: TourStep[] = [
  { target: "view-toggle", demo: { kind: "click", label: "왕초보용" }, title: "화면 고르기", body: "오른쪽 위 「왕초보용」을 누르면 같은 결과를 쉬운 말과 큰 그림으로 볼 수 있습니다. 지금 화면은 숫자와 근거를 모두 담은 원래 리포트입니다." },
  { target: "report-title", title: "리포트 제목", body: "제목은 분석한 산업과 종목을 고른 기준으로 지어집니다. 이 예시의 「모멘텀」은 최근 1년 동안 주가가 많이 오른 종목부터 고르는 기준입니다. 이 밖에 퀄리티·저변동성·저PER·고배당 같은 기준이 붙기도 합니다." },
  { target: "verdict", demo: { kind: "click", label: "선택 이유" }, title: "선택된 전략", body: "「선택한 전략」은 고른 종목들에 투자금을 어떻게 나눌지 정한 방식입니다. 이 예시의 동일비중은 모든 종목에 같은 금액을 넣는 방식입니다. 실제 리포트에는 투자금 일부를 현금으로 두어 하락 폭을 줄이는 「낙폭 맞춤안」 같은 방식이 나오기도 합니다. 「선택 이유 보기」를 누르면 이 방식을 고른 이유를 볼 수 있습니다." },
  { target: "past", demo: { kind: "chart", at: 0.7 }, title: "과거 투자 결과", body: "그래프는 이 전략을 과거에 따랐다면 수익률이 어떻게 변했을지 보여 줍니다. 「SPY 매수보유」는 같은 날 같은 금액을 미국 대형주 500개 지수(SPY)에 넣고 계속 들고 있었을 때의 결과로, 비교 기준입니다. 아래 CAGR은 전체 수익을 1년 평균으로 바꾼 값이고, 최대낙폭은 가장 높았던 때에서 가장 많이 떨어진 비율입니다." },
  { target: "term-help", reveal: "term-help", also: ["glossary"], demo: { kind: "click", selector: "button[aria-expanded]", toggles: true }, title: "용어 설명", body: "용어 옆 「?」를 누르면 지금처럼 짧은 설명이 뜹니다. 위쪽 투자 용어 설명에서는 리포트에 나온 용어를 한곳에서 찾아볼 수 있습니다." },
  { target: "allocation-list", placement: "left", title: "종목 구성과 투자 금액", body: "종목마다 내 투자금에서 얼마를 넣을지와 그 금액으로 살 주식 수입니다. 위의 원화 기준금액과 달러 금액은 같은 돈을 환율로 바꾼 값입니다. 주식은 1주 단위로 사므로 조금 남는 돈이 생기며, 맨 아래 「매수 후 남는 현금」이 그 금액입니다." },
  { target: "details", reveal: "details", demo: { kind: "click", selector: "button[aria-expanded] > span:last-child", toggles: true }, title: "자세한 분석", body: "종합 판단, 기업별 근거, 포트폴리오 구성 등의 자세한 분석이 들어 있습니다. 눌러서 펼칠 수 있고, 위쪽 「모두 펼치기」를 통해 모든 분석을 열 수 있습니다." },
  { target: "paper-start", demo: { kind: "click" }, title: "모의투자로 지켜보기", body: "마음에 드는 리포트라면 모의투자 시작으로 실제 돈 없이 이 구성을 따라가 볼 수 있습니다. 둘러보기에서는 누르지 않아도 됩니다." },
]

// 왕초보용 둘러보기 (2026-12-01): 예시 리포트를 왕초보용 화면으로 볼 때. 말투는 원래 둘러보기와 같은 합니다체.
// 왕초보용 그래프는 recharts 가 아니라 chart 시연을 쓰지 않는다.
export const BEGINNER_TOUR_STEPS: TourStep[] = [
  { target: "view-toggle", demo: { kind: "click", label: "원래 리포트" }, title: "왕초보용 화면", body: "지금은 결과를 쉬운 말로 정리한 왕초보용 화면입니다. 연평균 수익률이나 근거 자료 같은 자세한 숫자는 「원래 리포트」를 누르면 볼 수 있습니다." },
  { target: "easy-perf", title: "얼마나 올랐나", body: "이 전략을 과거에 그대로 따랐다면 돈이 얼마나 불었을지 보여 줍니다. 비교 대상인 S&P 500은 같은 돈을 미국 대형주 500개 기업 지수에 넣었을 때의 결과입니다. 100만원을 넣었다면 얼마가 됐을지도 함께 적혀 있습니다." },
  { target: "easy-risk", title: "가장 크게 떨어진 때", body: "가장 많이 올랐던 때에서 얼마나 크게 떨어졌는지 보여 줍니다. 원래 리포트에서는 이 값을 최대낙폭이라고 부릅니다. 과거 값이므로 앞으로 더 크게 떨어질 수도 있습니다." },
  { target: "easy-hold", title: "어떤 회사에 얼마씩", body: "내 투자금을 어떤 회사에 얼마씩 나눠 넣는지 보여 줍니다. 위의 막대는 회사마다 차지하는 몫을 길이로 나타냅니다." },
  { target: "easy-alert", title: "미리 알아둘 점", body: "내가 정한 조건 가운데 지키지 못한 것이 있으면 여기에 나옵니다. 모의투자나 실제 투자를 하기 전에 확인할 내용입니다." },
  { target: "easy-next", title: "모의투자로 연습", body: "실제 돈 없이 이 구성을 따라가 볼 수 있습니다. 둘러보기에서는 눌러도 실행되지 않습니다." },
]
