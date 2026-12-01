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

// 예시 리포트 둘러보기 (2026-12-01). 왕초보용 화면부터 안내하고, 마지막 단계에서 「고급 리포트도 둘러보시겠습니까?」로 나뉜다 (TutorialScreen).
// 원칙 (사용자 요청): 리포트를 열자마자 보이는 자리의 낱말을 그 자리에서 푼다 · 한 단계에 한 가지만, 본문은 짧은 문장 두 개까지 ·
// 새 정보가 없는 덧붙임 문장은 쓰지 않는다 · 말투는 합니다체 · 둘러보기에서 다루지 않은 용어는 마지막 단계에서 「?」와 「투자 용어 설명」으로 안내한다.

// 왕초보용 둘러보기: 왕초보용 화면의 구획을 위에서부터 하나씩. 왕초보용 그래프는 recharts 가 아니라 chart 시연을 쓰지 않는다.
// 마지막 단계(view-toggle)는 고급 리포트로 이어 갈지 묻는다 — 버튼은 TutorialScreen 이 Coachmark 의 choice 로 붙인다.
export const BEGINNER_TOUR_STEPS: TourStep[] = [
  { target: "view-toggle", title: "왕초보용 화면", body: "어려운 용어를 빼고 결과만 쉽게 정리한 화면입니다. 숫자를 자세히 보려면 오른쪽 위 「고급 리포트」를 누릅니다." },
  // 「얼마나 올랐나」 · 「가장 크게 떨어진 때」 구획은 화면보다 길어 그래프와 아래 숫자를 두 단계로 나눠 비춘다 (2026-12-01 사용자 요청)
  { target: "easy-perf", title: "얼마나 올랐나", body: "이 전략을 그대로 따랐다면 얼마나 올랐을지 선으로 그렸습니다. 주황 선 S&P 500은 미국 대형주 500곳에 나눠 넣은 경우입니다." },
  { target: "easy-perf-nums", title: "숫자로 보면", body: "같은 기간 내 전략과 S&P 500이 낸 수익률입니다. 100만원을 넣었다면 얼마가 됐을지도 함께 적었습니다." },
  { target: "easy-money", title: "넣은 돈과 불어난 돈", body: "퍼센트 대신 금액으로 봅니다. 회색 선이 넣은 돈, 파란 선이 그 돈이 불어난 모습입니다." },
  { target: "easy-year", title: "해마다의 수익", body: "해마다 오르고 내린 폭이 막대로 나옵니다. 0 아래 막대는 떨어진 해입니다." },
  { target: "easy-risk", title: "가장 크게 떨어진 때", body: "가장 높았던 때부터 가장 많이 떨어진 때까지를 그래프에 표시했습니다." },
  { target: "easy-risk-nums", title: "떨어진 폭 견주기", body: "내 전략과 S&P 500이 가장 크게 떨어진 폭입니다. 내가 견딜 수 있다고 답한 폭과 나란히 놓았습니다." },
  { target: "easy-hold", title: "어떤 회사에 얼마씩", body: "내 돈을 어떤 회사에 얼마씩 나눠 넣는지 보여 줍니다. 막대 길이가 회사마다 차지하는 몫입니다." },
  { target: "easy-sector", title: "한 분야에 몰렸나", body: "담은 회사들을 분야별로 묶었습니다. 한 분야에 몰려 있으면 함께 흔들리기 쉽습니다." },
  { target: "easy-contrib", title: "누가 벌어 줬나", body: "전체 수익 가운데 어느 회사가 얼마를 벌어 줬는지 보여 줍니다." },
  { target: "easy-how", title: "회사를 고른 순서", body: "수많은 회사 가운데 몇 단계를 거쳐 이 회사들을 골랐는지 차례대로 나옵니다." },
  { target: "easy-alert", title: "미리 알아둘 점", body: "내가 정한 조건 가운데 지키지 못한 것이 있으면 여기에 나옵니다." },
  { target: "easy-next", title: "모의투자로 연습", body: "실제 돈 없이 이 구성을 따라가 볼 수 있습니다. 둘러보기에서는 눌러도 실행되지 않습니다." },
  { target: "view-toggle", title: "고급 리포트도 볼까요?", body: "고급 리포트에는 숫자와 근거가 더 자세히 있습니다. 이어서 둘러볼 수 있습니다." },
]

// 고급 리포트 둘러보기: 왕초보용 둘러보기에서 「고급 리포트 둘러보기」를 고르면 이어진다.
export const TOUR_STEPS: TourStep[] = [
  { target: "view-toggle", demo: { kind: "click", label: "왕초보용" }, title: "고급 리포트", body: "숫자와 근거를 모두 담은 화면입니다. 오른쪽 위에서 언제든 「왕초보용」으로 돌아갈 수 있습니다." },
  { target: "report-title", title: "리포트 제목", body: "제목 끝의 「모멘텀」은 종목을 고른 기준입니다. 최근 1년 동안 주가가 많이 오른 종목부터 골랐다는 뜻입니다." },
  { target: "verdict-name", title: "선택한 전략", body: "고른 종목에 돈을 어떻게 나눠 넣을지 정한 방식입니다. 이 예시는 동일비중이라 모든 종목에 같은 금액을 넣습니다." },
  { target: "verdict", demo: { kind: "click", label: "선택 이유" }, title: "선택 이유", body: "왜 이 방식을 골랐는지는 「선택 이유 보기」에서 확인할 수 있습니다. 실제 리포트에서는 일부를 현금으로 두어 덜 떨어지게 만든 「낙폭 맞춤안」이 뽑히기도 합니다." },
  { target: "past-chart", demo: { kind: "chart", at: 0.7 }, title: "누적 수익률", body: "이 전략을 과거에 따랐다면 수익률이 어떻게 움직였을지 그린 그래프입니다. 주황 선 「SPY 매수보유」는 같은 돈을 미국 대표 지수에 넣어 두기만 한 경우입니다." },
  { target: "past-return", title: "전체 기간 수익률", body: "처음부터 끝까지 합친 수익률입니다. 아래 작은 글씨 CAGR은 1년 평균으로 치면 몇 %씩 올랐는지를 나타냅니다." },
  { target: "past-mdd", title: "최대낙폭", body: "가장 비쌀 때 사서 가장 쌀 때 팔았다면 잃었을 비율입니다." },
  { target: "past-reading", title: "결과 읽기", body: "「결과 읽기」를 펼치면 숫자가 뜻하는 바를 짧은 문장으로 정리해 보여 줍니다." },
  { target: "alloc-base", title: "투자 기준금액", body: "내가 넣기로 한 돈입니다. 옆의 달러 금액은 같은 돈을 환율로 바꾼 값입니다." },
  { target: "allocation-list", placement: "left", title: "종목별 투자 금액", body: "종목마다 얼마를 넣고 몇 주를 사는지 나와 있습니다. 막대가 길수록 비중이 큰 종목입니다." },
  { target: "alloc-note", title: "남는 현금", body: "주식은 1주 단위로 사기 때문에 돈이 조금 남습니다. 그 금액이 「매수 후 남는 현금」입니다." },
  { target: "details", reveal: "details", demo: { kind: "click", selector: "button[aria-expanded] > span:last-child", toggles: true }, title: "자세한 분석", body: "종목을 고른 과정, 기업별 근거 같은 자세한 내용이 여기 있습니다. 「모두 펼치기」로 한 번에 열 수 있습니다." },
  { target: "paper-start", demo: { kind: "click" }, title: "모의투자로 지켜보기", body: "실제 돈 없이 이 구성을 따라가 볼 수 있습니다. 둘러보기에서는 눌러도 실행되지 않습니다." },
  { target: "term-help", reveal: "term-help", also: ["glossary"], demo: { kind: "click", selector: "button[aria-expanded]", toggles: true }, title: "모르는 용어가 나오면", body: "둘러보기에서 다루지 않은 용어는 그 옆의 「?」를 누르면 짧은 설명이 뜹니다. 오른쪽 위 「투자 용어 설명」에서는 이 리포트의 용어를 한곳에서 찾아볼 수 있습니다." },
]
