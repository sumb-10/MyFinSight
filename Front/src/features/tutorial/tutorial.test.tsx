import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { TutorialScreen } from "./TutorialScreen"
import { BEGINNER_TOUR_STEPS, TOUR_STEPS } from "./steps"
import { loadTutorialDoc } from "./tutorialService"
import { parseRoute, routePath } from "../../app/router"
import { liftSticky, popoverStyle, roomShift } from "./Coachmark"
import { Providers, ServiceContext } from "../../app/providers"
import { MockService } from "../../mocks/services/MockService"
import type { AnalysisService } from "../../api/service"
import { ReportList } from "../report/ReportList"
import { EXAMPLE_ROW, resetExampleMemory, setExampleName } from "./exampleReport"

beforeEach(() => { try { window.localStorage.clear() } catch { /* ignore */ } resetExampleMemory() })

describe("목록의 예시 리포트", () => {
  const svc = { mode: "api", listReports: async () => [], listRuns: async () => [], listPaper: async () => [] } as unknown as AnalysisService
  const list = () => render(<ServiceContext.Provider value={svc}><ReportList /></ServiceContext.Provider>)

  it("분석 리포트 목록에는 예시 리포트를 두지 않는다 (서버 리포트가 없으면 빈 화면, 되돌리기 링크도 없다)", async () => {
    list()
    expect(await screen.findByText("아직 리포트가 없습니다")).toBeInTheDocument()
    expect(screen.queryByText(EXAMPLE_ROW.name)).toBeNull()
    expect(screen.queryByRole("button", { name: /예시 리포트 다시 보이기/ })).toBeNull()
  })

  it("예시 리포트 화면: 코치마크 없이 열리고, 띠에서 둘러보기를 시작하며, 더보기에 「리포트 삭제」가 있다", async () => {
    render(<TutorialScreen load={loadTutorialDoc} startTour={false} />)
    await screen.findByRole("button", { name: /모의투자 시작/ }, { timeout: 10000 })
    expect(screen.queryByTestId("coachmark")).toBeNull()
    expect(screen.getByRole("note")).toHaveTextContent("예시 리포트입니다")
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(EXAMPLE_ROW.name)  // 목록과 같은 이름
    expect(document.body.textContent).not.toMatch(/목업/)  // 예시 화면에는 「목업」 대신 「예시」
    expect(screen.getByRole("button", { name: /모의투자 시작/ })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: /더보기/ }))
    fireEvent.click(screen.getByRole("menuitem", { name: /리포트 삭제/ }))
    expect(screen.getByRole("dialog", { name: "예시 리포트를 목록에서 지울까요?" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "취소" }))
    fireEvent.click(screen.getByRole("button", { name: "단계별로 둘러보기" }))
    expect(await screen.findByRole("dialog", { name: BEGINNER_TOUR_STEPS[0].title })).toBeInTheDocument()  // 둘러보기는 간편 리포트부터
  }, 20000)
})

const show = () => render(<TutorialScreen load={loadTutorialDoc} />)
/** 예시 리포트가 다 그려진 뒤 간편 리포트 둘러보기 첫 말풍선 (부하가 높으면 리포트가 늦게 그려진다) */
const beginnerTour = async () => {
  await screen.findAllByRole("button", { name: /모의투자 시작/ }, { timeout: 10000 })
  return screen.findByRole("dialog", { name: BEGINNER_TOUR_STEPS[0].title }, { timeout: 10000 })
}
/** 간편 리포트 둘러보기를 끝까지 넘긴 뒤 갈림에서 「상세 리포트 둘러보기」 → 상세 리포트 둘러보기 첫 말풍선 */
const tour = async () => {
  await beginnerTour()
  for (let i = 0; i < BEGINNER_TOUR_STEPS.length - 1; i++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
  fireEvent.click(screen.getByRole("button", { name: "상세 리포트 둘러보기" }))
  return screen.findByRole("dialog", { name: TOUR_STEPS[0].title })
}

describe("예시 리포트 둘러보기 · 첫 화면 용어 (2026-12-01)", () => {
  it("첫 화면을 한 부분씩 비추고 용어 안내는 맨 끝: 14단계, 모두 합니다체, 본문은 짧은 문장 두 개까지", () => {
    expect(TOUR_STEPS.map((s) => s.target)).toEqual(["view-toggle", "report-title", "verdict-name", "verdict", "past-chart", "past-return", "past-mdd", "past-reading", "alloc-base", "allocation-list", "alloc-note", "details", "paper-start", "term-help"])
    for (const s of [...TOUR_STEPS, ...BEGINNER_TOUR_STEPS]) {
      expect(s.body, s.title).toMatch(/니다\.$/)
      expect(s.body.split(/(?<=\.)\s+/).length, s.title).toBeLessThanOrEqual(2)  // 한 번에 다 설명하지 않는다
    }
  })

  it("첫 화면 단계는 그 자리의 헷갈리는 낱말을 풀어 준다", () => {
    const step = (t: string) => TOUR_STEPS.find((s) => s.target === t)!
    expect(step("report-title").body).toMatch(/모멘텀/)
    expect(step("verdict-name").body).toMatch(/동일비중/)
    expect(step("verdict").body).toMatch(/낙폭 맞춤안/)
    expect(step("past-chart").body).toMatch(/SPY 매수보유/)
    expect(step("past-return").body).toMatch(/CAGR/)
    expect(step("past-mdd").title).toBe("최대낙폭(MDD)")  // 전문 용어는 화면처럼 영문 약어를 괄호로 붙인다
    expect(step("past-return").body).toContain("연평균(CAGR)")
    expect(BEGINNER_TOUR_STEPS.find((s) => s.target === "easy-risk-nums")!.title).toContain("(MDD)")
    expect(step("alloc-base").body).toMatch(/환율/)
    expect(step("alloc-note").body).toMatch(/매수 후 남는 현금/)
  })

  it("예시 리포트 제목에 고른 기준(모멘텀)이 보이고, 직접 바꾼 이름은 그대로 둔다", async () => {
    const a = render(<TutorialScreen load={loadTutorialDoc} startTour={false} />)
    expect(await screen.findByRole("heading", { level: 1 }, { timeout: 10000 })).toHaveTextContent("모멘텀")
    a.unmount()
    setExampleName("내 예시")
    render(<TutorialScreen load={loadTutorialDoc} startTour={false} />)
    expect(await screen.findByRole("heading", { level: 1 }, { timeout: 10000 })).toHaveTextContent("내 예시")
  }, 20000)
})

describe("간편 리포트 둘러보기 (2026-12-01)", () => {
  const beginnerService = async () => {  // beginner.test.tsx 의 프로필 저장 방식과 같다
    const s = new MockService({ latencyMs: 0, persist: false })
    const { version: _v, created_at: _c, ...base } = await s.getProfileVersion(1)
    await s.saveProfile({ ...base, beginner_view: true, note: "간편 리포트 켬" })
    return s
  }

  it("간편 리포트의 구획을 위에서부터 하나씩, 마지막은 상세 리포트로 이어 갈지 묻는 단계 (14단계, 화면보다 긴 구획은 그래프·숫자로 나눔)", () => {
    expect(BEGINNER_TOUR_STEPS.map((s) => s.target)).toEqual(["view-toggle", "easy-perf", "easy-perf-nums", "easy-money", "easy-year", "easy-risk", "easy-risk-nums", "easy-hold", "easy-sector", "easy-contrib", "easy-how", "easy-alert", "easy-next", "view-toggle"])
  })

  it("간편 리포트 설정이 켜져 있어도 간편 리포트 둘러보기 1단계부터 (꺼져 있을 때는 아래 갈림 테스트)", async () => {
    window.history.replaceState(null, "", "/?mock=1")
    try {
      render(<Providers service={await beginnerService()}><TutorialScreen load={loadTutorialDoc} /></Providers>)
      const d = await screen.findByRole("dialog", { name: BEGINNER_TOUR_STEPS[0].title }, { timeout: 10000 })  // 프로필이 늦게 와도 간편 리포트 1단계
      expect(d).toHaveTextContent(`1/${BEGINNER_TOUR_STEPS.length}`)
      for (const s of BEGINNER_TOUR_STEPS) expect(document.querySelector(`[data-tour="${s.target}"]`), s.target).not.toBeNull()
    } finally { window.history.replaceState(null, "", "/") }
  }, 20000)

  it("간편 리포트로 시작하고, 마지막 갈림에서 「상세 리포트 둘러보기」를 고르면 화면을 바꿔 상세 리포트 둘러보기 1단계로 이어진다", async () => {
    show()  // 프로필 없음 = 간편 리포트 설정 꺼짐
    expect(await beginnerTour()).toHaveTextContent(`1/${BEGINNER_TOUR_STEPS.length}`)
    expect(screen.getByRole("radio", { name: "간편" })).toHaveAttribute("aria-checked", "true")
    for (let i = 0; i < BEGINNER_TOUR_STEPS.length - 1; i++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
    const fork = screen.getByRole("dialog", { name: BEGINNER_TOUR_STEPS[BEGINNER_TOUR_STEPS.length - 1].title })
    expect(within(fork).queryByRole("button", { name: "건너뛰기" })).toBeNull()
    expect(within(fork).getByRole("button", { name: "마치기" })).toBeInTheDocument()
    expect(document.activeElement).toBe(within(fork).getByRole("button", { name: "상세 리포트 둘러보기" }))
    fireEvent.click(within(fork).getByRole("button", { name: "상세 리포트 둘러보기" }))
    expect(await screen.findByRole("dialog", { name: TOUR_STEPS[0].title })).toHaveTextContent(`1/${TOUR_STEPS.length}`)
    expect(screen.getByRole("radio", { name: "상세" })).toHaveAttribute("aria-checked", "true")
    for (const s of TOUR_STEPS) expect(document.querySelector(`[data-tour="${s.target}"]`), s.target).not.toBeNull()
    // 닫은 뒤 「처음부터 다시 보기」는 다시 간편 리포트부터
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }))
    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시 보기" }))
    expect(await screen.findByRole("dialog", { name: BEGINNER_TOUR_STEPS[0].title })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "간편" })).toHaveAttribute("aria-checked", "true")
  }, 20000)

  it("구획 장면은 play 단계(수익률 그래프 · 투자 원금과 수익 · 연도별 수익률 · 최대 하락 구간 · 회사별 수익 기여 · 종목 선정 과정)에서만 재생하고(data-tour-play), 다음 단계로 가면 끈다", async () => {
    show()
    await beginnerTour()
    expect(BEGINNER_TOUR_STEPS.filter((s) => s.play).map((s) => s.target)).toEqual(["easy-perf", "easy-money", "easy-year", "easy-risk", "easy-contrib", "easy-how"])
    expect(document.querySelector('[data-tour="easy-money"] .easy-gap')).not.toBeNull()  // 수익 면도 늘 그려져 있되 재생 표시가 없으면 보이지 않는다
    expect(document.querySelector('[data-tour="easy-money"] .easy-replay')).toBeNull()  // 선 다시 그리기는 수익률 그래프에만
    expect(document.querySelector('[data-tour="easy-perf"] .easy-replay')).not.toBeNull()  // 사본은 늘 그려져 있되 재생 표시가 없으면 보이지 않는다
    const i = BEGINNER_TOUR_STEPS.findIndex((s) => s.target === "easy-risk")
    const risk = document.querySelector<HTMLElement>('[data-tour="easy-risk"]')!
    expect(risk.querySelector(".easy-drop-play")).not.toBeNull()  // 장면은 늘 그려져 있되 재생 표시가 없으면 보이지 않는다 (beginner.css)
    expect(risk).not.toHaveAttribute("data-tour-play")
    for (let n = 0; n < i; n++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
    await waitFor(() => expect(risk).toHaveAttribute("data-tour-play"), { timeout: 3000 })  // 테두리가 도착한 뒤
    fireEvent.click(screen.getByRole("button", { name: "다음" }))
    expect(risk).not.toHaveAttribute("data-tour-play")
  }, 20000)

  it("갈림에서 「마치기」를 누르면 상세 리포트로 넘어가지 않고 끝난다", async () => {
    show()
    await beginnerTour()
    for (let i = 0; i < BEGINNER_TOUR_STEPS.length - 1; i++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
    fireEvent.click(screen.getByRole("button", { name: "마치기" }))
    expect(screen.queryByTestId("coachmark")).toBeNull()
    expect(screen.getByText(/둘러보기를 마쳤습니다/)).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "간편" })).toHaveAttribute("aria-checked", "true")
  }, 20000)

  it("둘러보기 동안 넓은 창이면 본문을 밀어 설명 카드 자리를 340px 로 만든다 (좁은 창·이미 자리가 있으면 밀지 않음)", () => {
    expect(roomShift(340, 268, 1440)).toBe(104)
    expect(roomShift(340, 428, 1920)).toBe(0)  // 이미 자리가 있음
    expect(roomShift(340, 24, 800)).toBe(0)    // 밀면 본문이 900px 보다 좁아짐
  })
})

describe("예시 리포트 둘러보기", () => {
  it("주소 #/tutorial", () => {
    expect(parseRoute("#/tutorial")).toEqual({ page: "tutorial" })
    expect(routePath({ page: "tutorial" })).toBe("#/tutorial")
  })

  it("예시 데이터 띠를 보여 주고, 다음/이전으로 단계를 옮기며 n/전체를 표시한다", async () => {
    show()
    const d = await tour()
    expect(screen.getByRole("note")).toHaveTextContent("예시 데이터로 보는 화면입니다")
    expect(d).toHaveTextContent(`1/${TOUR_STEPS.length}`)
    expect(within(d).getByRole("button", { name: "이전" })).toBeDisabled()
    expect(document.activeElement).toBe(within(d).getByRole("button", { name: "다음" }))  // 단계마다 주 버튼에 포커스
    fireEvent.click(within(d).getByRole("button", { name: "다음" }))
    const d2 = screen.getByRole("dialog", { name: TOUR_STEPS[1].title })
    expect(d2).toHaveTextContent(`2/${TOUR_STEPS.length}`)
    fireEvent.click(within(d2).getByRole("button", { name: "이전" }))
    expect(screen.getByRole("dialog", { name: TOUR_STEPS[0].title })).toBeInTheDocument()
    // 단계 대상은 모두 리포트 화면에 있다
    for (const s of TOUR_STEPS) expect(document.querySelector(`[data-tour="${s.target}"]`), s.target).not.toBeNull()
  }, 20000)

  it("종목별 투자 금액 단계는 금액 옆 주식 수 칸까지 안내하고, 따로 펼치는 「예상 매수 주문」은 없다", async () => {
    show()
    await tour()
    expect(document.querySelector('[data-tour="orders"]')).toBeNull()
    const i = TOUR_STEPS.findIndex((s) => s.target === "allocation-list")
    for (let n = 0; n < i; n++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
    expect(screen.getByRole("dialog", { name: TOUR_STEPS[i].title })).toHaveTextContent(/몇 주/)
    const list = document.querySelector<HTMLElement>('[data-tour="allocation-list"]')!
    expect(within(list).getByText("주식 수")).toBeInTheDocument()
    expect(within(within(list).getByRole("list", { name: "종목별 목표 배분액" })).getAllByText(/^[\d,.]+주$/).length).toBeGreaterThan(0)
  }, 20000)

  it("마지막 용어 단계는 둘러보기에서 다루지 않은 용어를 ? 도움말과 「투자 용어 설명」으로 안내하고, ? 를 예시로 열었다가 떠나면 닫는다", async () => {
    show()
    await tour()
    const i = TOUR_STEPS.findIndex((s) => s.target === "term-help")
    expect(i).toBe(TOUR_STEPS.length - 1)
    for (let n = 0; n < i; n++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
    expect(TOUR_STEPS[i].also).toEqual(["glossary"])
    expect(screen.getByRole("dialog", { name: TOUR_STEPS[i].title })).toHaveTextContent(/다루지 않은 용어/)
    expect(screen.getByRole("dialog", { name: TOUR_STEPS[i].title })).toHaveTextContent(/「투자 용어 설명」/)
    const help = document.querySelector<HTMLElement>('[data-tour="term-help"]')!
    // 처음엔 강조 크기를 재려고 보이지 않게 잠깐 열었다 닫고, 커서가 ? 를 누르는 순간 다시 열린다
    await waitFor(() => expect(within(help).getByRole("button", { name: /설명 보기/ })).toHaveAttribute("aria-expanded", "false"))
    await waitFor(() => expect(within(help).getByRole("button", { name: /설명 보기/ })).toHaveAttribute("aria-expanded", "true"), { timeout: 3000 })
    expect(help.querySelector('[role="dialog"]')).not.toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "이전" }))
    expect(help.querySelector('[role="dialog"]')).toBeNull()
  }, 20000)

  it("고정 줄 안의 요소를 비출 때는 줄을 위 끝에서 띄우고, 끝나면 되돌린다", () => {
    const bar = document.createElement("div"); bar.style.position = "sticky"; bar.style.top = "0px"
    const btn = document.createElement("button"); bar.appendChild(btn); document.body.appendChild(bar)
    const undo = liftSticky(btn)!
    expect(bar.style.top).toBe("16px")
    undo()
    expect(bar.style.top).toBe("0px")
    bar.remove()
    expect(liftSticky(document.createElement("button"))).toBeNull()
  })

  it("마지막 단계에서 「마치기」, 끝나면 「내 분석 시작하기」가 남는다", async () => {
    show()
    await tour()
    for (let i = 0; i < TOUR_STEPS.length - 1; i++) fireEvent.click(screen.getByRole("button", { name: "다음" }))
    expect(screen.getByRole("dialog")).toHaveTextContent(`${TOUR_STEPS.length}/${TOUR_STEPS.length}`)
    fireEvent.click(screen.getByRole("button", { name: "마치기" }))
    expect(screen.queryByTestId("coachmark")).toBeNull()
    expect(screen.getByText(/둘러보기를 마쳤습니다/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /내 분석 시작하기/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시 보기" }))
    expect(await screen.findByRole("dialog", { name: BEGINNER_TOUR_STEPS[0].title })).toBeInTheDocument()
  }, 20000)

  it("건너뛰기·ESC 로 닫힌다", async () => {
    show()
    fireEvent.click(within(await tour()).getByRole("button", { name: "건너뛰기" }))
    expect(screen.queryByTestId("coachmark")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시 보기" }))
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.queryByTestId("coachmark")).toBeNull()
  }, 20000)

  it("둘러보기 중에는 사용자 스크롤을 막고, 끝나면 원래대로 푼다", async () => {
    show()
    await tour()
    const html = document.documentElement
    expect(html.style.overflow).toBe("hidden")
    const wheel = new WheelEvent("wheel", { cancelable: true, bubbles: true })
    window.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
    const pgdn = new KeyboardEvent("keydown", { key: "PageDown", cancelable: true, bubbles: true })
    window.dispatchEvent(pgdn)
    expect(pgdn.defaultPrevented).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "다음" }))
    expect(html.style.overflow).toBe("hidden")  // 단계를 넘겨도 잠금 유지
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }))
    expect(html.style.overflow).toBe("")
    const wheel2 = new WheelEvent("wheel", { cancelable: true, bubbles: true })
    window.dispatchEvent(wheel2)
    expect(wheel2.defaultPrevented).toBe(false)  // 완료 화면에서는 스크롤 가능
  }, 20000)

  it("큰 강조 영역(종목별 투자 금액)은 말풍선을 왼쪽에, 좁은 화면이면 기본 배치로", () => {
    expect(TOUR_STEPS.filter((s) => s.placement === "left").map((s) => s.target)).toEqual(["allocation-list"])
    const big = { top: 64, left: 272, width: 720, height: 860 }
    const left = popoverStyle(big, "left", 1440, 900)
    expect(left.side).toBe("left")
    expect((left.css.left as number) + (left.css.width as number)).toBeLessThanOrEqual(big.left)  // 강조 영역과 겹치지 않는다
    expect(popoverStyle({ ...big, left: 120 }, "left", 800, 900).side).not.toBe("left")  // 왼쪽 공간이 좁으면 폴백
    expect(popoverStyle({ top: 100, left: 300, width: 400, height: 120 }, undefined, 1440, 900).side).toBe("below")
  })

  it("둘러보기 중에는 모의투자 시작·조건 수정 같은 쓰기 동작을 막는다", async () => {
    show()
    await tour()
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }))
    expect(screen.getByRole("button", { name: /모의투자 시작/ })).toBeDisabled()
    expect(screen.getByRole("button", { name: /조건 수정 요청/ })).toBeDisabled()
  }, 20000)
})
