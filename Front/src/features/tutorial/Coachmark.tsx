import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { MousePointer2, X } from "lucide-react"
import type { TourDemo, TourStep } from "./steps"

const PAD = 8  // 하이라이트 여백
const GAP = 12  // 하이라이트와 말풍선 사이
const W = 340  // 말풍선 너비
const TOP_GAP = 72  // 긴 대상을 맞출 때 위쪽 여백 (고정 탭 48px + 여유)
const EDGE = 12  // 강조 테두리와 화면 위 끝 사이 최소 여백
const STICKY_GAP = 16  // 고정 탭 줄을 비출 때 줄을 내리는 거리

export type Box = { top: number; left: number; width: number; height: number }

const findTarget = (t: string) => document.querySelector<HTMLElement>(`[data-tour="${t}"]`)
const revealButton = (t: string) => findTarget(t)?.querySelector<HTMLButtonElement>("button[aria-expanded]") ?? null

/** 배경·테두리·그림자가 있어 눈에 보이는 상자인가 */
function visibleBox(e: Element): boolean {
  const cs = getComputedStyle(e)
  const bg = cs.backgroundColor
  const border = ["Top", "Right", "Bottom", "Left"].some((s) => parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) > 0 && cs.getPropertyValue(`border-${s.toLowerCase()}-style`) !== "none")
  return (!!bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") || border || (cs.boxShadow !== "none" && cs.boxShadow !== "")
}

/** 대상 안에서 실제로 보이는 것(글자 · 그림 · 배경이나 선이 있는 상자)만 감싸는 영역 (2026-12-01 사용자 요청: 화면 폭 전체인 구획에서 강조가 빈 곳까지 잡지 않게).
 *  대상 자체가 보이는 상자(카드·단추)면 그 상자 그대로. 아무것도 못 찾으면 요소 영역 */
function contentRect(el: HTMLElement): { top: number; left: number; right: number; bottom: number } {
  const own = el.getBoundingClientRect()
  if (visibleBox(el)) return own
  let top = Infinity, left = Infinity, right = -Infinity, bottom = -Infinity
  const add = (x: DOMRect) => { if (x.width < 1 || x.height < 1) return; top = Math.min(top, x.top); left = Math.min(left, x.left); right = Math.max(right, x.right); bottom = Math.max(bottom, x.bottom) }
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      if (!n.textContent?.trim()) return
      const range = document.createRange(); range.selectNodeContents(n)
      for (const x of Array.from(range.getClientRects())) add(x)
      return
    }
    if (!(n instanceof Element)) return
    const cs = getComputedStyle(n)
    if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "absolute" && n.getBoundingClientRect().width <= 1) return  // 숨긴 요소 · 화면 읽기용 글자(sr-only)
    if (n instanceof SVGElement || n.tagName === "IMG" || n.tagName === "CANVAS" || visibleBox(n)) { add(n.getBoundingClientRect()); return }
    n.childNodes.forEach(walk)
  }
  el.childNodes.forEach(walk)
  return top < Infinity ? { top, left, right, bottom } : own
}

/** 요소의 화면 위치. 안에 열린 도움말(말풍선)이 있으면 함께 감싼다. 화면에 그려지지 않은 요소는 null.
 *  dy: 화면을 이만큼 아래로 스크롤한 뒤의 위치로 계산한다 (부드러운 이동에서 도착할 자리를 미리 잴 때)
 *  fit: 요소 상자 대신 안에서 실제로 보이는 것만 감싼다 (contentRect) */
function boxOf(el: HTMLElement, clamp = true, dy = 0, fit = false): Box | null {
  if (!el.getClientRects().length) return null
  const r = fit ? contentRect(el) : el.getBoundingClientRect()
  const tip = el.querySelector<HTMLElement>('[role="dialog"]')?.getBoundingClientRect()
  const top = Math.min(r.top, tip?.top ?? r.top) - dy, left = Math.min(r.left, tip?.left ?? r.left)
  const right = Math.max(r.right, tip?.right ?? r.right), bottom = Math.max(r.bottom, tip?.bottom ?? r.bottom) - dy
  const boxTop = clamp ? Math.max(EDGE, top - PAD) : top - PAD  // 테두리가 화면 위 끝에 붙어 잘리지 않게
  return { top: boxTop, left: left - PAD, width: right - left + PAD * 2, height: bottom + PAD - boxTop }
}

/** 두 영역을 모두 덮는 영역 */
function unionBox(a: Box, b: Box): Box {
  const top = Math.min(a.top, b.top), left = Math.min(a.left, b.left)
  return { top, left, width: Math.max(a.left + a.width, b.left + b.width) - left, height: Math.max(a.top + a.height, b.top + b.height) - top }
}

/** 요소가 든 고정(sticky) 줄을 화면 위에서 띄운다. 맨 위에 붙은 줄 안의 요소도 테두리 여백이 생긴다. 돌려주는 함수가 원래대로 되돌린다. */
export function liftSticky(el: HTMLElement): (() => void) | null {
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    if (getComputedStyle(p).position !== "sticky") continue
    const bar = p, prev = bar.style.top
    bar.style.top = `${STICKY_GAP}px`
    return () => { bar.style.top = prev }
  }
  return null
}

const LEFT_MIN = 200  // 왼쪽 배치에 필요한 최소 폭 (이보다 좁으면 기본 배치)

/** 말풍선 자리 (왼쪽 고정 카드를 둘 공간이 없을 때 쓰는 배치).
 *  - placement "left": 강조 영역 왼쪽 빈 곳(사이드바 위)에 세로 가운데로. 강조 영역과 겹치지 않게 폭을 그 공간에 맞춘다.
 *  - 기본: 아래에 공간이 있으면 아래, 아니면 위, 둘 다 없으면 화면 아래쪽. 대상을 못 찾으면 화면 가운데. */
export function popoverStyle(box: Box | null, placement: "left" | undefined, vw: number, vh: number): { side: "left" | "below" | "above" | "bottom" | "center"; css: React.CSSProperties } {
  if (!box) return { side: "center", css: { top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: W } }
  const room = box.left - GAP - 16
  if (placement === "left" && room >= LEFT_MIN) return { side: "left", css: { top: "50%", left: 16, transform: "translateY(-50%)", width: Math.min(W, room) } }
  const left = Math.max(16, Math.min(vw - W - 16, box.left))
  if (box.top + box.height + GAP + 220 < vh) return { side: "below", css: { top: box.top + box.height + GAP, left, width: W } }
  if (box.top - GAP - 220 > 0) return { side: "above", css: { top: box.top - GAP, left, transform: "translateY(-100%)", width: W } }
  return { side: "bottom", css: { top: Math.max(16, vh - 260), left, width: W } }
}

const DOCK_EDGE = 24  // 화면 끝에서 카드까지
const LEFT_MIN_W = 220  // 왼쪽 카드 최소 폭 (이보다 공간이 좁으면 popoverStyle 배치로)

/** 카드 높이: 이 둘러보기에서 가장 긴 설명이 들어가는 만큼만 (글자 폭 ≈ 14px, 줄 높이 24px). 모든 단계에서 같은 높이라 버튼이 움직이지 않는다 */
function leftCardHeight(steps: TourStep[], w: number): number {
  const perLine = Math.max(8, Math.floor((w - 40) / 14))
  const lines = Math.max(...steps.map((s) => Math.ceil(s.body.length / perLine)))
  return 156 + lines * 24
}

/** 설명 카드를 본문 왼쪽 빈 곳(사이드바 자리)에 고정한다. 강조 테두리만 단계마다 움직인다. 창이 좁아 공간이 없으면 null.
 *  fitHeight: 실제로 그려 잰 카드 높이 (가장 긴 설명이 딱 들어가는 높이). 아직 못 쟀으면 글자 수로 어림한다 */
function dockStyle(steps: TourStep[], fitHeight?: number | null, maxW = 300): { side: "dock-left"; css: React.CSSProperties } | null {
  // 단계마다 크기·자리가 바뀌지 않게 대상이 아니라 본문 내용의 왼쪽 끝(강조 테두리 바깥 끝 = 내용 - PAD - 4px) 기준으로 잰다.
  // 화면 왼쪽 끝 ~ 그 끝 사이 빈 곳의 가운데에 두어 카드 좌우 여백을 같게 한다 (폭은 최대 300px)
  const wrap = document.querySelector<HTMLElement>("main > div")
  const contentLeft = wrap ? wrap.getBoundingClientRect().left + parseFloat(getComputedStyle(wrap).paddingLeft || "0") - PAD - 4 : 0
  // 넓은 창에서 본문이 가운데로 모여 사이드바와 본문 사이에 빈 곳이 넉넉하면, 사이드바 오른쪽 끝 ~ 본문 왼쪽 끝 사이 정가운데에 둔다
  const side = document.querySelector<HTMLElement>("aside")?.getBoundingClientRect().right ?? 0
  const gapW = Math.min(maxW, contentLeft - side - 16 * 2)
  const inGap = side > 0 && gapW >= LEFT_MIN_W
  const from = inGap ? side : 0
  const w = inGap ? gapW : Math.min(maxW, contentLeft - 16 * 2)  // 좌우 여백 16px씩
  if (w < LEFT_MIN_W) return null  // 창이 좁아 사이드바가 없을 때
  const left = from + (contentLeft - from - w) / 2, height = fitHeight ?? leftCardHeight(steps, w)
  // 홈 둘러보기는 1단계에서 왼쪽 메뉴를 비추므로, 카드를 처음부터 끝까지 메뉴 아래 같은 자리에 둔다 (가능한 한 세로 가운데)
  if (steps.some((s) => s.target === "home-menu")) {
    const menuBottom = findTarget("home-menu")?.getBoundingClientRect().bottom ?? 0
    const top = Math.min(window.innerHeight - height - DOCK_EDGE, Math.max((window.innerHeight - height) / 2, menuBottom + PAD + 4 + DOCK_EDGE))
    return { side: "dock-left", css: { top, left, width: w, height } }
  }
  return { side: "dock-left", css: { top: "50%", left, transform: "translateY(-50%)", width: w, height } }
}

const SCROLL_KEYS =new Set(["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "])

/** 페이지 스크롤 잠금: html 의 overflow 를 숨기고(스크롤바 폭만큼 오른쪽 여백으로 보정해 화면이 흔들리지 않게), 휠·터치·스크롤 키를 막는다.
 *  코드로 하는 scrollIntoView 는 그대로 된다. 말풍선 버튼 위의 스페이스·엔터(누르기)와 Tab 은 막지 않는다. 돌려주는 함수가 잠금을 모두 푼다. */
export function lockScroll(): () => void {
  const html = document.documentElement, body = document.body
  const prev = { overflow: html.style.overflow, padding: body.style.paddingRight }
  const bar = window.innerWidth - html.clientWidth
  html.style.overflow = "hidden"
  if (bar > 0) body.style.paddingRight = `${bar}px`
  const block = (e: Event) => e.preventDefault()
  const key = (e: KeyboardEvent) => {
    if (!SCROLL_KEYS.has(e.key)) return
    if (e.key === " " && (e.target as HTMLElement | null)?.closest?.("button")) return  // 포커스된 버튼을 스페이스로 누르기
    e.preventDefault()
  }
  window.addEventListener("wheel", block, { passive: false })
  window.addEventListener("touchmove", block, { passive: false })
  window.addEventListener("keydown", key)
  return () => {
    html.style.overflow = prev.overflow
    body.style.paddingRight = prev.padding
    window.removeEventListener("wheel", block)
    window.removeEventListener("touchmove", block)
    window.removeEventListener("keydown", key)
  }
}

// ─── 시연 애니메이션: 입력 칸에는 글자가 쳐지는 모습, 버튼에는 마우스가 다가가 누르는 모습, 문장 목록에는 마우스를 올린 모습을 강조 영역 위에 보여 준다.
//     글자·커서는 겹친 그림일 뿐이고, 마우스 올림은 요소에 표시(data-tour-hover)만 잠깐 붙인다. 앱 상태는 바뀌지 않는다.
//     예외: toggles 단계(용어 ?)는 누르는 순간 실제 도움말을 열고, 잠시 뒤 닫는다 ───────────────────────────────
const TYPE_MS = 60  // 글자 하나 치는 시간
const TYPE_HOLD = 1500  // 다 친 뒤 멈춰 있는 시간
const CLICK_LOOP = 2400  // 누르기 한 번의 길이
const TOGGLE_LOOP = 4400  // 누르고 도움말을 열어 두는 시연 한 번의 길이
export const TOGGLE_PRESS = Math.round(TOGGLE_LOOP * 0.23)  // 커서가 누르는 순간 (tour-cursor-long 의 23%)
const TOGGLE_HOLD = 2500  // 도움말을 열어 두는 시간
const HOVER_MOVE = 500  // 다음 문장으로 커서가 옮겨 가는 시간
const HOVER_EACH = 1300  // 문장 하나에 머무는 시간 (옮겨 가는 시간 포함)
const HOVER_MAX = 4  // 차례로 가리킬 문장 수

const reducedMotion = () => { try { return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false } catch { return false } }

/* 부드러운 이동 (glide, 2026-12-01 사용자 요청: 테두리가 부드럽게 옮겨 가고 화면도 같이 스크롤되게).
   화면 스크롤은 브라우저의 smooth 대신 직접 그려 시간을 GLIDE_MS 로 고정하고, 테두리는 같은 시간·같은 곡선의 CSS 전환으로 도착할 자리로 보낸다 → 둘이 함께 멈춘다 */
export const GLIDE_MS = 340  // 2026-12-01: 0.52초는 느리다는 의견으로 줄임
const GLIDE_EASE = "cubic-bezier(.33,1,.68,1)"  // easeOutCubic: 빠르게 출발해 부드럽게 멈춘다 (속도감)
const easeOut = (p: number) => 1 - (1 - p) ** 3  // GLIDE_EASE 와 같은 곡선
const glideTransition = ["top", "left", "width", "height", "x", "y"].map((k) => `${k} ${GLIDE_MS}ms ${GLIDE_EASE}`).join(", ")

/** 화면을 to 까지 GLIDE_MS 동안 스크롤한다. 돌려주는 함수가 멈춘다 */
function glideScroll(to: number): () => void {
  const from = window.scrollY, d = to - from, t0 = performance.now()
  let raf = 0
  const tick = (now: number) => {
    const p = Math.min(1, (now - t0) / GLIDE_MS)
    window.scrollTo?.({ top: from + d * easeOut(p), behavior: "instant" })
    if (p < 1) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}
const visible = (e: HTMLElement) => e.getClientRects().length > 0

/** 시연이 가리킬 요소: 글자 치기는 대상 안의 입력 칸, 누르기는 selector·label 로 고른 요소.
 *  selector·label 을 주지 않으면 대상 안 첫 버튼(없으면 대상 전체), 주었는데 못 찾으면 null (시연 없음) */
function demoElement(target: HTMLElement, demo: TourDemo): HTMLElement | null {
  if (demo.kind === "type") return target.querySelector<HTMLElement>("textarea, input")
  if (demo.kind === "hover" || demo.kind === "chart") return null
  const all = Array.from(target.querySelectorAll<HTMLElement>(demo.selector ?? "button, a")).filter(visible)
  const hit = demo.label ? all.find((e) => e.textContent?.includes(demo.label!)) : all[0]
  return hit ?? (demo.selector || demo.label ? null : target)
}

/* data-mock-ui: 개발용 목업 표시(띠·「목업 데이터」 단추·「목업」 꼬리표). 둘러보기는 실제 서비스 화면처럼 보여야 하므로 그동안 숨긴다.
   data-tour-hover: 마우스 올림 시연 중인 문장 (예시 문장·추천 문장의 hover 모습: 파란 글자 + 옅은 배경) */
const TOUR_CSS = `
@keyframes tour-fade { from { opacity: 0; transform: translateY(3px) } to { opacity: 1; transform: none } }
.tour-fade { animation: tour-fade 180ms ease-out both }
@media (prefers-reduced-motion: reduce) { .tour-fade { animation: none } }
[data-mock-ui] { display: none !important }
[data-tour-measuring] [role="dialog"] { visibility: hidden !important }
[data-tour-hover] { color: #1d4ed8 !important; background-color: #f8fafc !important; transition: color .15s, background-color .15s }
@keyframes tour-cursor { 0% { transform: translate(44px, 40px); opacity: 0 } 10% { opacity: 1 } 32% { transform: translate(0, 0) scale(1) } 40% { transform: translate(0, 0) scale(.85) } 48% { transform: translate(0, 0) scale(1) } 85% { transform: translate(0, 0); opacity: 1 } 100% { transform: translate(0, 0); opacity: 0 } }
@keyframes tour-ripple { 0%, 38% { transform: translate(-50%, -50%) scale(.2); opacity: 0 } 40% { transform: translate(-50%, -50%) scale(.3); opacity: .8 } 75%, 100% { transform: translate(-50%, -50%) scale(1.6); opacity: 0 } }
@keyframes tour-cursor-long { 0% { transform: translate(44px, 40px); opacity: 0 } 6% { opacity: 1 } 20% { transform: translate(0, 0) scale(1) } 23% { transform: translate(0, 0) scale(.85) } 27% { transform: translate(0, 0) scale(1) } 88% { transform: translate(0, 0); opacity: 1 } 100% { transform: translate(0, 0); opacity: 0 } }
@keyframes tour-ripple-long { 0%, 22% { transform: translate(-50%, -50%) scale(.2); opacity: 0 } 23% { transform: translate(-50%, -50%) scale(.3); opacity: .8 } 42%, 100% { transform: translate(-50%, -50%) scale(1.6); opacity: 0 } }
@keyframes tour-caret { 50% { opacity: 0 } }`

function Cursor({ x, y, style }: { x: number; y: number; style?: React.CSSProperties }) {
  // 화살표 끝(아이콘의 왼쪽 위 ≈ 4px)이 가리키는 자리에 오게 둔다
  return (
    <span aria-hidden data-testid="tour-demo-cursor" className="pointer-events-none absolute" style={{ top: y - 4, left: x - 4, transformOrigin: "4px 4px", ...style }}>
      <MousePointer2 className="size-[22px] fill-slate-900 text-white drop-shadow" strokeWidth={1.5} />
    </span>
  )
}

function TypingDemo({ rect, text, still }: { rect: DOMRect; text: string; still: boolean }) {
  const [n, setN] = useState(still ? text.length : 0)
  useEffect(() => {
    if (still) { setN(text.length); return }
    let i = 0, timer = 0
    const tick = () => {
      if (i < text.length) { i++; setN(i); timer = window.setTimeout(tick, TYPE_MS) }
      else timer = window.setTimeout(() => { i = 0; setN(0); timer = window.setTimeout(tick, 400) }, TYPE_HOLD)
    }
    setN(0); timer = window.setTimeout(tick, 300)
    return () => window.clearTimeout(timer)
  }, [text, still])
  return (
    <div aria-hidden data-testid="tour-demo-type" className="pointer-events-none absolute overflow-hidden rounded-xl bg-white p-3 text-left text-base leading-7 text-slate-800"
      style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}>
      {text.slice(0, n)}<span className="ml-px inline-block h-5 w-0.5 translate-y-1 bg-blue-600" style={still ? undefined : { animation: "tour-caret 1s step-end infinite" }} />
    </div>
  )
}

function ClickDemo({ rect, still, long }: { rect: DOMRect; still: boolean; long: boolean }) {
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
  const ms = long ? TOGGLE_LOOP : CLICK_LOOP, sfx = long ? "-long" : ""
  return (
    <>
      {!still && <span aria-hidden className="pointer-events-none absolute size-9 rounded-full border-2 border-blue-500 bg-blue-400/20" style={{ top: y, left: x, animation: `tour-ripple${sfx} ${ms}ms ease-out infinite` }} />}
      <Cursor x={x} y={y} style={still ? undefined : { animation: `tour-cursor${sfx} ${ms}ms ease-in-out infinite` }} />
    </>
  )
}

/** 마우스 올림: 커서가 문장을 차례로 옮겨 다니며, 머무는 문장에 실제 hover 와 같은 모습을 붙인다 */
function HoverDemo({ els, still, tick }: { els: HTMLElement[]; still: boolean; tick: unknown }) {
  const [i, setI] = useState(0)
  const [arrived, setArrived] = useState(still)
  useEffect(() => {
    if (still) return
    let k = 0, t1 = 0
    setArrived(false)
    const first = window.setTimeout(() => setArrived(true), 60)  // 처음엔 오른쪽 아래에서 다가온다
    const loop = window.setInterval(() => {
      k = (k + 1) % els.length; setArrived(false); setI(k)
      t1 = window.setTimeout(() => setArrived(true), HOVER_MOVE)
    }, HOVER_EACH)
    return () => { window.clearTimeout(first); window.clearTimeout(t1); window.clearInterval(loop) }
  }, [els, still])
  useEffect(() => {  // 커서가 도착한 문장에만 hover 모습. 떠날 때·단계가 끝날 때 지운다
    const el = arrived ? els[i] : null
    el?.setAttribute("data-tour-hover", "")
    return () => el?.removeAttribute("data-tour-hover")
  }, [els, i, arrived])
  void tick
  const el = els[i]
  if (!el || !visible(el)) return null
  const r = el.getBoundingClientRect()
  const x = r.left + Math.min(r.width / 2, 48), y = r.top + r.height / 2  // 긴 문장은 앞부분을 가리킨다
  const started = arrived || i > 0
  return <Cursor x={x} y={y} style={still ? undefined : { transform: started ? "none" : "translate(44px, 40px)", opacity: started ? 1 : 0, transition: `top ${HOVER_MOVE}ms ease-in-out, left ${HOVER_MOVE}ms ease-in-out, transform ${HOVER_MOVE}ms ease-out, opacity 200ms` }} />
}

/** 그래프 위 마우스 올림: 커서가 그래프의 한 날짜(가로 at 비율 자리)로 다가가 실제 마우스 이벤트를 보내, 그 날짜의 수치 상자(툴팁)를 띄운다.
 *  커서는 그 날짜의 선 위 점(active dot)에 맞춘다. 떠날 때 마우스가 나간 것으로 알려 툴팁을 닫는다 */
function ChartDemo({ chart, at, still }: { chart: HTMLElement; at: number; still: boolean }) {
  const [pt, setPt] = useState<{ x: number; y: number } | null>(null)
  const [arrived, setArrived] = useState(still)
  useEffect(() => {
    const plot = (chart.querySelector(".recharts-cartesian-grid") ?? chart).getBoundingClientRect()
    const x = plot.left + plot.width * at, y = plot.top + plot.height / 2
    const send = () => {
      chart.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: x, clientY: y }))
      window.requestAnimationFrame(() => {  // 툴팁이 뜬 뒤 그 날짜의 점 위치로 커서를 맞춘다
        const dot = chart.querySelector(".recharts-active-dot circle, .recharts-active-dot")?.getBoundingClientRect()
        setPt(dot && dot.width ? { x: dot.left + dot.width / 2, y: dot.top + dot.height / 2 } : { x, y })
      })
    }
    setPt({ x, y })
    const t = window.setTimeout(() => { setArrived(true); send() }, still ? 0 : HOVER_MOVE)
    const keep = window.setInterval(send, 1000)  // 다른 갱신으로 툴팁이 닫혀도 다시 띄운다
    return () => {
      window.clearTimeout(t); window.clearInterval(keep)
      // 그래프는 마우스 이동을 한 프레임 늦게 처리하므로, 나감을 바로 한 번 알리고 늦게 도착한 이동 뒤에 한 번 더 알린다
      const leave = () => (chart.querySelector("svg") ?? chart).dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }))
      leave(); window.setTimeout(leave, 100)
    }
  }, [chart, at, still])
  if (!pt) return null
  return <Cursor x={pt.x} y={pt.y} style={still ? undefined : { transform: arrived ? "none" : "translate(44px, 40px)", opacity: arrived ? 1 : 0, transition: `top 200ms, left 200ms, transform ${HOVER_MOVE}ms ease-out, opacity 200ms` }} />
}

/** 지금 단계의 시연. 강조 영역(box)을 다시 잴 때마다 위치를 다시 잰다 */
function Demo({ step, box }: { step: TourStep; box: Box | null }) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [els, setEls] = useState<HTMLElement[]>([])
  const [chart, setChart] = useState<HTMLElement | null>(null)
  const still = reducedMotion()
  useLayoutEffect(() => {
    const el = step.demo && box ? findTarget(step.target) : null
    if (step.demo?.kind === "chart") {
      setChart(el?.querySelector<HTMLElement>(".recharts-wrapper") ?? null)
      setRect(null); return
    }
    if (step.demo?.kind === "hover") {
      const found = el ? Array.from(el.querySelectorAll<HTMLElement>(step.demo.selector)).filter(visible).slice(0, HOVER_MAX) : []
      setEls((prev) => (prev.length === found.length && prev.every((x, i) => x === found[i]) ? prev : found))
      setRect(null); return
    }
    const at = el ? demoElement(el, step.demo!) : null
    setRect(at && visible(at) ? at.getBoundingClientRect() : null)
  }, [step, box])
  if (!step.demo) return null
  if (step.demo.kind === "hover") return els.length ? <HoverDemo key={step.target} els={els} still={still} tick={box} /> : null
  if (step.demo.kind === "chart") return chart ? <ChartDemo key={step.target} chart={chart} at={step.demo.at ?? 0.7} still={still} /> : null
  if (!rect) return null
  return step.demo.kind === "type"
    ? <TypingDemo key={step.target} rect={rect} text={step.demo.text} still={still} />
    : <ClickDemo key={step.target} rect={rect} still={still} long={!!step.demo.toggles} />
}

/** 코치마크: 대상 요소를 스포트라이트로 비추고, 설명 카드(제목·설명·이전/다음/건너뛰기·n/전체)를 본문 왼쪽 빈 곳에 고정해 띄운다 (공간이 없으면 대상 옆 말풍선).
 *  입력 칸·버튼 단계에서는 글자 치기·누르기 시연을 겹쳐 보여 준다.
 *  떠 있는 동안 페이지는 고정되고, 화면 이동은 이전/다음(그리고 닫기)으로만 일어난다. ESC 로 닫고, 단계가 바뀌면 카드의 주 버튼으로 포커스를 옮기며, Tab 은 카드 안에서만 돈다. */
/** 왼쪽 고정 카드가 room 폭을 갖도록 본문을 오른쪽으로 밀 만큼(px). 이미 자리가 있거나, 밀면 본문이 900px 보다 좁아지면 0 (좁은 창은 기본 배치) */
export function roomShift(room: number, contentLeft: number, vw: number): number {
  const need = Math.ceil(room + 16 * 2 - contentLeft)
  return need > 0 && vw - contentLeft - need >= 900 ? need : 0
}

/** 둘러보기 동안 본문을 밀어 왼쪽 카드 자리를 넓힌다 (사이드바는 어두운 막 아래라 가려도 된다). 끝나면 되돌린다. index.css 의 html.tour-room */
function useRoom(room: number | undefined) {
  useLayoutEffect(() => {
    if (!room) return
    const wrap = document.querySelector<HTMLElement>("main > div")
    if (!wrap) return
    const contentLeft = wrap.getBoundingClientRect().left + parseFloat(getComputedStyle(wrap).paddingLeft || "0") - PAD - 4
    const shift = roomShift(room, contentLeft, window.innerWidth)
    if (!shift) return
    const html = document.documentElement
    html.style.setProperty("--tour-room", `${shift}px`); html.classList.add("tour-room")
    return () => { html.classList.remove("tour-room"); html.style.removeProperty("--tour-room") }
  }, [room])
}

/** room: 왼쪽 고정 카드의 폭 (주면 본문을 밀어 그 폭을 만든다. 없으면 300px 안에서 남는 자리만큼).
 *  choice: 마지막 단계에 붙일 갈림 버튼 (예: 간편 리포트 둘러보기 → 「상세 리포트 둘러보기」). 그 단계의 「마치기」는 보조 버튼이 된다.
 *  glide: 단계를 옮길 때 화면을 부드럽게 스크롤하고 강조 테두리를 미끄러지듯 옮긴다 (동작 줄이기 설정이면 바로 이동)
 *  tight: 강조 테두리를 대상 상자가 아니라 안에서 실제로 보이는 것(글자·그림·배경 있는 상자)에 맞춘다 — 화면 폭 전체인 구획에서 빈 곳까지 잡지 않게 */
export function Coachmark({ steps, index, onPrev, onNext, onClose, room, choice, glide = false, tight = false }: { steps: TourStep[]; index: number; onPrev: () => void; onNext: () => void; onClose: () => void; room?: number; choice?: { label: string; onClick: () => void }; glide?: boolean; tight?: boolean }) {
  const step = steps[index]
  const last = index === steps.length - 1
  useRoom(room)
  const [box, setBox] = useState<Box | null>(null)
  const [extra, setExtra] = useState<Box[]>([])  // 함께 비추는 요소들 (step.also)
  const pop = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const smooth = glide && !reducedMotion()
  // 부드럽게 옮기는 동안(이 시각까지)은 스크롤·크기 변화로 위치를 다시 재지 않는다 — 테두리는 이미 도착할 자리로 가는 중이다
  const glideUntil = useRef(0)
  const [gliding, setGliding] = useState(false)

  // toggles 단계: 도움말이 열렸을 때까지 덮는 강조 영역. 처음에 한 번 재 두고, 열고 닫는 동안 테두리 크기가 바뀌지 않게 이것과 합쳐 쓴다
  // 화면 좌표가 아니라 대상 요소 기준의 상대 위치로 둔다: 잰 뒤에 스크롤해도 테두리가 어긋나지 않게
  const lockBox = useRef<Box | null>(null)
  /** dy: 0 이면 지금 위치 (옮기는 중이면 건너뜀), 아니면 화면을 dy 만큼 스크롤한 뒤 도착할 위치 */
  const measure = useCallback((dy = 0) => {
    if (!dy && Date.now() < glideUntil.current) return
    const el = findTarget(step.target)
    setExtra((step.also ?? []).flatMap((t) => { const x = findTarget(t); const b = x ? boxOf(x, true, dy, tight) : null; return b ? [b] : [] }))
    const b = el ? boxOf(el, true, dy, tight) : null, l = lockBox.current
    const r = el && l ? el.getBoundingClientRect() : null
    const lt = r && l ? r.top - dy + l.top : 0, ct = Math.max(EDGE, lt)  // 화면 위 끝에서 잘리는 만큼 높이를 줄인다
    setBox(b && l && r ? unionBox(b, { top: ct, left: r.left + l.left, width: l.width, height: l.height - (ct - lt) }) : b)
  }, [step.target, step.also, tight])

  useEffect(() => lockScroll(), [])  // 둘러보기 동안 사용자 스크롤을 막아 화면을 고정한다. 닫히면(언마운트) 원래대로

  useEffect(() => {  // step.play: 테두리가 도착한 뒤(옮기는 중이 아닐 때) 대상에 재생 표시를 붙이고, 단계를 떠나면 뗀다 → 그 화면의 CSS 가 장면을 재생한다
    if (!step.play || gliding) return
    const el = findTarget(step.target)
    el?.setAttribute("data-tour-play", "")
    return () => el?.removeAttribute("data-tour-play")
  }, [step.play, step.target, gliding])

  useEffect(() => {  // 단계가 바뀔 때만 코드로 대상을 화면 가운데로 옮기고 위치를 잰다. 화면이 아직 그려지는 중이면 잠깐 다시 찾는다
    let tries = 0
    let timer = 0
    // toggles 시연(용어 ?): 처음엔 닫아 두고, 커서가 누르는 순간 열었다가 TOGGLE_HOLD 뒤 닫기를 되풀이한다 (동작 줄이기 설정이면 처음부터 열어 둔다)
    const toggles = !!step.reveal && step.demo?.kind === "click" && !!step.demo.toggles && !reducedMotion()
    let revealed = !step.reveal || toggles
    let opened = toggles
    const cycle: number[] = []
    const setOpen = (open: boolean) => {
      const b = revealButton(step.reveal!)
      if (b && (b.getAttribute("aria-expanded") === "true") !== open) b.click()
      measure(); cycle.push(window.setTimeout(measure, 80))
    }
    const startCycle = () => {
      const run = () => {
        cycle.push(window.setTimeout(() => setOpen(true), TOGGLE_PRESS))
        cycle.push(window.setTimeout(() => setOpen(false), TOGGLE_PRESS + TOGGLE_HOLD))
      }
      run(); cycle.push(window.setInterval(run, TOGGLE_LOOP))
    }
    lockBox.current = null
    // toggles 단계는 늘 「모두 접힌」 상태에서 시작한다 (먼저 펼쳐 둔 것은 접고, 단계를 떠날 때 다시 펼친다)
    const reopen = toggles ? Array.from(findTarget(step.target)?.querySelectorAll<HTMLButtonElement>('button[aria-expanded="true"]') ?? []) : []
    reopen.forEach((b) => b.click())
    let locking = toggles
    const unlift = (step.also ?? []).flatMap((t) => { const x = findTarget(t); const undo = x ? liftSticky(x) : null; return undo ? [undo] : [] })
    const go = () => {
      const el = findTarget(step.target)
      if (el && locking) {  // toggles 단계: 보이지 않게 잠깐 열어 열린 크기를 재고 닫는다 → 강조 영역을 처음부터 그 크기로 고정
        // 화면이 그려지기 전(마이크로태스크)에 열고 재고 닫아, 열린 모습이 한 번 번쩍이거나 스크롤이 두 번 튀지 않게 한다
        locking = false
        const b = revealButton(step.reveal!)
        if (b?.getAttribute("aria-expanded") === "false") {
          el.setAttribute("data-tour-measuring", "")
          b.click()
          void Promise.resolve().then(() => Promise.resolve()).then(() => {
            if (cancelled) return
            const o = boxOf(el, false), r = el.getBoundingClientRect()
            lockBox.current = o ? { top: o.top - r.top, left: o.left - r.left, width: o.width, height: o.height } : null
            if (b.getAttribute("aria-expanded") === "true") b.click()
            el.removeAttribute("data-tour-measuring")
            go()
          })
          return
        }
      }
      if (el) {
        if (!revealed) {  // 접이식·도움말을 먼저 펼치고, 펼친 뒤의 크기로 위치를 잰다
          revealed = true
          const b = revealButton(step.reveal!)
          if (b?.getAttribute("aria-expanded") === "false") { b.click(); opened = true; measure(); timer = window.setTimeout(go, 80); return }
        }
        // 화면보다 긴 대상은 위쪽(고정 탭 아래)에, 나머지는 화면 가운데에 맞춘다
        const er = el.getBoundingClientRect()
        const tall = er.height > window.innerHeight * 0.6
        const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
        const toY = Math.min(maxY, Math.max(0, window.scrollY + (tall ? er.top - TOP_GAP : er.top + er.height / 2 - window.innerHeight / 2)))
        const dy = toY - window.scrollY
        if (smooth && Math.abs(dy) > 1) {
          // 부드러운 이동: 테두리는 도착할 자리(dy 만큼 스크롤한 뒤)로 바로 보내 CSS 전환으로 미끄러지게 하고, 화면은 같은 시간 동안 스크롤한다
          glideUntil.current = Date.now() + GLIDE_MS + 60
          setGliding(true)
          measure(dy)
          stopGlide = glideScroll(toY)
          timer = window.setTimeout(() => { glideUntil.current = 0; setGliding(false); measure() }, GLIDE_MS + 60)
        } else {
          // 즉시 이동 (index.css 의 scroll-behavior: smooth 를 따르면 움직이는 도중에 위치를 재게 된다)
          if (tall) window.scrollTo?.({ top: toY, behavior: "instant" })
          else el.scrollIntoView?.({ block: "center", behavior: "instant" })
          measure(); timer = window.setTimeout(measure, 120)
        }
        // 탭이 바뀌며 대상 크기가 달라지는 경우(홈 오른쪽 탭): 정해진 시간을 기다리지 않고 크기가 바뀌는 즉시 다시 잰다
        if (typeof ResizeObserver !== "undefined") { ro?.disconnect(); ro = new ResizeObserver(() => measure()); ro.observe(el) }
        if (toggles) startCycle()
      }
      // 대상이 아직 없으면(홈 오른쪽 탭이 바뀌는 중) 한 프레임 뒤 다시 찾는다 (예전 150ms 간격은 탭 전환보다 강조가 늦게 따라와 보였다)
      else if (tries++ < 190) timer = window.setTimeout(go, 16)
      else setBox(null)
    }
    let ro: ResizeObserver | null = null
    let stopGlide: (() => void) | null = null
    let cancelled = false
    go()
    return () => {
      cancelled = true
      ro?.disconnect()
      window.clearTimeout(timer)
      stopGlide?.()  // 옮기는 도중에 단계를 또 넘기면 다음 단계가 지금 스크롤 위치에서 다시 출발한다
      glideUntil.current = 0
      setGliding(false)
      findTarget(step.target)?.removeAttribute("data-tour-measuring")
      lockBox.current = null
      cycle.forEach((t) => { window.clearTimeout(t); window.clearInterval(t) })
      unlift.forEach((undo) => undo())
      const b = opened && step.reveal ? revealButton(step.reveal) : null  // 이 단계에서 펼친 것만 원래대로 접는다
      if (b?.getAttribute("aria-expanded") === "true") b.click()
      reopen.forEach((x) => { if (x.isConnected && x.getAttribute("aria-expanded") === "false") x.click() })
    }
  }, [step.target, step.reveal, step.also, step.demo, measure, smooth])

  useEffect(() => {  // 창 크기가 바뀌거나 코드로 스크롤된 뒤에 위치를 다시 잰다 (사용자 스크롤은 잠겨 있어 이 경우만 생긴다)
    const on = () => measure()
    window.addEventListener("resize", on); window.addEventListener("scroll", on, { passive: true })
    return () => { window.removeEventListener("resize", on); window.removeEventListener("scroll", on) }
  }, [measure])

  useLayoutEffect(() => { primary.current?.focus() }, [index])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return }
      if (e.key !== "Tab" || !pop.current) return
      const f = Array.from(pop.current.querySelectorAll<HTMLElement>("button:not([disabled])"))
      if (!f.length) return
      const i = f.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus() }
      else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus() }
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [onClose])

  // 카드 높이 재기: 모든 단계의 카드를 보이지 않게 같은 폭으로 그려, 가장 긴 것의 높이를 쓴다 (글자 수 어림은 아래 빈 곳이 생겼다)
  const ghosts = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null)
  const guess = dockStyle(steps, null, room ?? 300)
  const dockW = guess ? Number(guess.css.width) : 0
  useLayoutEffect(() => {
    const g = ghosts.current
    if (!g || !dockW) return
    const h = Math.max(...Array.from(g.children).map((c) => (c as HTMLElement).offsetHeight))
    if (h > 0 && (fit?.w !== dockW || fit?.h !== h)) setFit({ w: dockW, h })
  }, [dockW, steps, fit])
  const docked = guess && fit?.w === dockW ? dockStyle(steps, fit.h, room ?? 300) : guess
  const style = docked ?? popoverStyle(box, step.placement, window.innerWidth, window.innerHeight)

  return (
    // onPointerDown: 열어 둔 예시 도움말이 「바깥 누르기」로 닫히지 않게 한다 (단계를 떠날 때 닫는다)
    <div className="fixed inset-0 z-[60]" data-testid="coachmark" onPointerDown={(e) => e.stopPropagation()}>
      {/* 스포트라이트: 대상 자리만 뚫린 어두운 막(여러 곳을 함께 비출 수 있다). 클릭은 아래 막이 받는다 (튜토리얼 중 화면 조작 방지) */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} aria-hidden />
      {box
        ? <>
            <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
              <defs><mask id="tour-holes"><rect width="100%" height="100%" fill="white" />{[box, ...extra].map((b, i) => <rect key={i} x={b.left} y={b.top} width={b.width} height={b.height} rx={16} fill="black"
                {...(smooth ? { style: { x: b.left, y: b.top, width: b.width, height: b.height, transition: glideTransition } as React.CSSProperties } : {})} />)}</mask></defs>
              <rect width="100%" height="100%" fill="rgba(15, 23, 42, 0.55)" mask="url(#tour-holes)" />
            </svg>
            {[box, ...extra].map((b, i) => <div key={i} aria-hidden className={`pointer-events-none absolute rounded-2xl ${docked ? "ring-4 ring-blue-500 shadow-[0_0_0_8px_rgba(59,130,246,0.25)]" : "ring-2 ring-blue-400"}`} style={smooth ? { ...b, transition: glideTransition } : b} />)}
          </>
        : <div aria-hidden className="pointer-events-none absolute inset-0 bg-slate-900/55" />}
      <style>{TOUR_CSS}</style>
      {!gliding && <Demo step={step} box={box} />}{/* 시연 커서는 테두리가 도착한 뒤에 (옮기는 중에는 대상이 아직 제자리에 없다) */}
      {guess && (
        <div ref={ghosts} aria-hidden className="pointer-events-none invisible absolute left-0 top-0">
          {steps.map((s, i) => (
            <div key={i} className="rounded-2xl border border-slate-200 p-5" style={{ width: dockW }}>
              <div className="flex items-start justify-between gap-3"><p className="text-xs font-bold tracking-wider">{i + 1}/{steps.length}</p><span className="-m-1 p-1"><X className="size-4" /></span></div>
              <h2 className="mt-1 text-base font-bold">{s.title}</h2>
              <p className="mt-2 text-justify text-sm leading-6 [word-break:break-all]">{s.body}</p>
              <div className="flex items-center justify-between gap-2 pt-4"><span className="rounded-lg px-1.5 py-1.5 text-sm font-semibold">건너뛰기</span><span className="rounded-lg border px-3 py-1.5 text-sm font-semibold">이전</span></div>
            </div>
          ))}
        </div>
      )}
      <div ref={pop} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" data-placement={style.side} className={`absolute rounded-2xl border border-slate-200 bg-white p-5 ${docked ? "flex flex-col shadow-2xl" : "shadow-xl"}`} style={{ ...style.css, maxWidth: "calc(100vw - 32px)" }}>
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-bold tracking-wider text-blue-700"><span className="sr-only">단계 </span>{index + 1}/{steps.length}</p>
          <button type="button" onClick={onClose} aria-label="둘러보기 닫기" className="-m-1 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"><X className="size-4" /></button>
        </div>
        <h2 key={`t${index}`} id="tour-title" className={`mt-1 text-base font-bold text-slate-950 ${smooth ? "tour-fade" : ""}`}>{step.title}</h2>
        <p key={`b${index}`} id="tour-body" className={`mt-2 text-justify text-sm leading-6 text-slate-700 [word-break:break-all] ${smooth ? "tour-fade" : ""}`}>{step.body}</p>
        <div className={`flex items-center justify-between gap-2 ${docked ? "mt-auto pt-4" : "mt-4"}`}>
          {last && choice
            ? <>
                {/* 갈림 단계: 「마치기」(여기서 끝) 와 choice(이어서 둘러보기) 중 고른다. 건너뛰기는 마치기와 같아 두지 않는다 */}
                <button type="button" onClick={onPrev} className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500">이전</button>
                <div className="flex gap-1.5">
                  <button type="button" onClick={onNext} className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500">마치기</button>
                  <button ref={primary} type="button" onClick={choice.onClick} className="whitespace-nowrap rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500">{choice.label}</button>
                </div>
              </>
            : <>
                <button type="button" onClick={onClose} className="whitespace-nowrap rounded-lg px-1.5 py-1.5 text-sm font-semibold text-slate-500 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500">건너뛰기</button>
                <div className="flex gap-1.5">
                  <button type="button" onClick={onPrev} disabled={index === 0} className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-blue-500">이전</button>
                  <button ref={primary} type="button" onClick={onNext} className="whitespace-nowrap rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500">{last ? "마치기" : "다음"}</button>
                </div>
              </>}
        </div>
      </div>
    </div>
  )
}
