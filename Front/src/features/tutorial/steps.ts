/** 튜토리얼 단계. target 은 리포트 화면 요소의 data-tour 값이다 (리포트 컴포넌트에는 이 속성만 붙인다). */
/** placement "left": 강조 영역이 커서 말풍선이 묻히는 단계는 말풍선을 화면 왼쪽(사이드바 위)에 둔다. 좁은 화면이면 기본 배치로. */
/** reveal: 이 단계에 들어갈 때 펼칠 접이식·도움말의 data-tour 값 (떠날 때 다시 닫는다). also: 함께 비출 다른 요소. */
/** demo: 강조 영역 위에 겹쳐 보여 줄 시연. "type" = 대상 안 입력 칸에 text 가 한 글자씩 쳐지는 모습,
 *  "click" = 마우스가 다가가 누르는 모습 (selector: 대상 안에서 가리킬 요소의 CSS 선택자, label: 그중 이 글자가 든 요소). 실제 앱 상태는 바뀌지 않는다. */
//  "hover" = 커서가 selector 로 고른 문장들을 차례로 가리키며 실제 hover 모습을 보여 준다.
//  "chart" = 커서가 대상 안 그래프의 한 날짜(가로 at 비율, 기본 0.7)에 올라가 그 날짜의 수치 상자를 띄운다.
//  toggles: 누르는 순간 reveal 의 실제 도움말을 열고, 잠시 뒤 닫기를 되풀이한다 (처음엔 닫힌 채로 시작).
export type TourDemo = { kind: "type"; text: string } | { kind: "click"; selector?: string; label?: string; toggles?: boolean } | { kind: "hover"; selector: string } | { kind: "chart"; at?: number }
/** play: 테두리가 도착한 뒤 대상에 data-tour-play 를 붙여, 그 화면이 준비해 둔 재생(예: 간편 리포트 「최대 하락 구간」 그래프의 하락 장면)을 튼다. 단계를 떠나면 뗀다. */
export interface TourStep { target: string; title: string; body: string; placement?: "left"; reveal?: string; also?: string[]; demo?: TourDemo; play?: boolean }

// 예시 리포트 둘러보기 (2026-12-01). 간편 리포트부터 안내하고, 마지막 단계에서 「상세 리포트도 볼까요?」로 나뉜다 (TutorialScreen).
// 원칙 (사용자 요청): 리포트를 열자마자 보이는 자리의 낱말을 그 자리에서 푼다 · 한 단계에 한 가지만, 본문은 짧은 문장 두 개까지 ·
// 새 정보가 없는 덧붙임 문장은 쓰지 않는다 · 말투는 합니다체 · 둘러보기에서 다루지 않은 용어는 마지막 단계에서 「?」와 「투자 용어 설명」으로 안내한다.

// 간편 리포트 둘러보기: 간편 리포트의 구획을 위에서부터 하나씩. 간편 리포트 그래프는 recharts 가 아니라 chart 시연을 쓰지 않는다.
// 마지막 단계(view-toggle)는 상세 리포트로 이어 갈지 묻는다 — 버튼은 TutorialScreen 이 Coachmark 의 choice 로 붙인다.
export const BEGINNER_TOUR_STEPS: TourStep[] = [
  { target: "view-toggle", title: "간편 리포트", body: "어려운 용어 없이 결과를 쉽게 정리한 화면입니다. 자세한 수치는 오른쪽 위 「상세」를 누르면 볼 수 있습니다." },
  // 「얼마나 올랐나」 · 「가장 크게 떨어진 때」 구획은 화면보다 길어 그래프와 아래 숫자를 두 단계로 나눠 비춘다 (2026-12-01 사용자 요청)
  { target: "easy-perf", play: true, title: "수익률 그래프", body: "이 전략으로 투자했다면 수익률이 어떻게 변했을지 보여 줍니다. 주황 선 S&P 500은 비교용으로, 미국 대표 기업 500곳에 골고루 투자한 경우입니다." },
  { target: "easy-perf-nums", title: "최종 수익률", body: "투자 기간 전체의 수익률입니다. 100만원을 투자했다면 지금 얼마가 됐을지도 함께 보여 줍니다." },
  { target: "easy-money", play: true, title: "투자 원금과 수익", body: "회색 선 「넣은 돈」은 내가 투자한 원금, 파란 선 「불어난 돈」은 원금의 현재 가치입니다. 두 선의 차이가 수익입니다." },
  { target: "easy-year", play: true, title: "연도별 수익률", body: "해마다 몇 % 오르거나 내렸는지 막대로 보여 줍니다. 0 아래로 내려간 막대는 손실이 난 해입니다." },
  { target: "easy-risk", play: true, title: "최대 하락 구간", body: "내 전략의 평가금액이 가장 높았던 시점부터 가장 많이 떨어진 시점까지를 그래프에 표시했습니다." },
  { target: "easy-risk-nums", title: "최대 하락률(MDD) 비교", body: "내 전략과 S&P 500이 가장 많이 떨어졌을 때 몇 % 손실이었는지 보여 줍니다. 내가 감당할 수 있다고 답한 손실률과 비교해 볼 수 있습니다." },
  { target: "easy-hold", title: "회사별 투자 금액", body: "내 투자금을 어떤 회사에 얼마씩 나눠 넣는지 보여 줍니다. 막대가 길수록 비중이 큰 회사입니다." },
  { target: "easy-sector", title: "업종(섹터) 비중", body: "담은 회사들이 어느 업종(섹터)에 속하는지 비중으로 보여 줍니다. 한 업종에 몰려 있으면 함께 오르내리기 쉽습니다." },
  { target: "easy-contrib", play: true, title: "회사별 수익 기여", body: "전체 수익 가운데 각 회사가 얼마나 기여했는지 보여 줍니다." },
  { target: "easy-how", play: true, title: "종목 선정 과정", body: "전체 회사 가운데 어떤 단계를 거쳐 이 회사들을 골랐는지 보여 줍니다." },
  { target: "easy-alert", title: "미리 알아둘 점", body: "내가 정한 투자 조건 가운데 지키지 못한 것이 있으면 여기에 표시됩니다." },
  { target: "easy-next", title: "모의투자", body: "실제 돈을 쓰지 않고 이 포트폴리오를 따라가 볼 수 있습니다. 둘러보기 중에는 눌러도 실행되지 않습니다." },
  { target: "view-toggle", title: "상세 리포트도 볼까요?", body: "상세 리포트에는 더 자세한 수치와 근거가 있습니다. 이어서 둘러볼 수 있습니다." },
]

// 상세 리포트 둘러보기: 간편 리포트 둘러보기에서 「상세 리포트 둘러보기」를 고르면 이어진다.
export const TOUR_STEPS: TourStep[] = [
  { target: "view-toggle", demo: { kind: "click", label: "간편" }, title: "상세 리포트", body: "자세한 수치와 근거를 모두 담은 화면입니다. 오른쪽 위에서 언제든 「간편」을 눌러 간편 리포트로 돌아갈 수 있습니다." },
  { target: "report-title", title: "리포트 제목", body: "제목 끝의 「모멘텀」은 종목을 고른 기준입니다. 최근 1년 동안 주가가 많이 오른 종목을 우선 골랐다는 뜻입니다." },
  { target: "verdict-name", title: "선택한 전략", body: "고른 종목에 투자금을 어떻게 나눌지 정한 방식입니다. 이 예시는 동일비중이라 모든 종목에 같은 금액을 투자합니다." },
  { target: "verdict", demo: { kind: "click", label: "선택 이유" }, title: "선택 이유", body: "선택한 전략을 고른 이유는 「선택 이유 보기」에서 볼 수 있습니다. 실제 리포트에서는 투자금 일부를 현금으로 남겨 손실을 줄이는 「낙폭 맞춤안」이 선택되기도 합니다." },
  { target: "past-chart", demo: { kind: "chart", at: 0.7 }, title: "누적 수익률", body: "이 전략으로 과거에 투자했다면 수익률이 어떻게 변했을지 보여 주는 그래프입니다. 주황 선 「SPY 매수보유」는 비교용으로, 같은 돈을 미국 대표 지수(S&P 500)에 넣고 그대로 둔 경우입니다." },
  { target: "past-return", title: "전체 기간 수익률", body: "투자 기간 전체의 수익률입니다. 아래 작은 글씨 연평균(CAGR)은 전체 기간 수익률을 1년 단위로 환산한 값입니다." },
  { target: "past-mdd", title: "최대낙폭(MDD)", body: "가장 비쌀 때 사서 가장 쌀 때 팔았다면 잃었을 비율입니다." },
  { target: "past-reading", title: "결과 읽기", body: "펼치면 위의 수익률과 최대낙폭(MDD)이 무엇을 뜻하는지 짧게 정리해 보여 줍니다." },
  { target: "alloc-base", title: "투자 기준금액", body: "내가 투자하기로 한 금액입니다. 옆의 달러 금액은 같은 돈을 환율로 바꾼 값입니다." },
  { target: "allocation-list", placement: "left", title: "종목별 투자 금액", body: "종목마다 얼마를 투자하고 몇 주를 사는지 보여 줍니다. 막대가 길수록 비중이 큰 종목입니다." },
  { target: "alloc-note", title: "남는 현금", body: "주식은 1주 단위로만 살 수 있어 투자금이 조금 남습니다. 주식을 사고 남은 돈은 맨 아래 「매수 후 남는 현금」에 나옵니다." },
  { target: "details", reveal: "details", demo: { kind: "click", selector: "button[aria-expanded] > span:last-child", toggles: true }, title: "자세한 분석", body: "종목 선정 과정, 기업별 근거 같은 자세한 내용이 있습니다. 「모두 펼치기」로 한 번에 열 수 있습니다." },
  { target: "paper-start", demo: { kind: "click" }, title: "모의투자", body: "실제 돈을 쓰지 않고 이 포트폴리오를 따라가 볼 수 있습니다. 둘러보기 중에는 눌러도 실행되지 않습니다." },
  { target: "term-help", reveal: "term-help", also: ["glossary"], demo: { kind: "click", selector: "button[aria-expanded]", toggles: true }, title: "모르는 용어가 나오면", body: "둘러보기에서 다루지 않은 용어는 용어 이름 옆 「?」를 누르면 설명이 나옵니다. 오른쪽 위 「투자 용어 설명」에서는 이 리포트의 용어를 한곳에서 찾아볼 수 있습니다." },
]
