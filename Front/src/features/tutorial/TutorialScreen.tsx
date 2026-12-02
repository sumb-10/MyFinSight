import { useCallback, useEffect, useMemo, useState } from "react"
import { Compass, FileText, Home, Pencil, Trash2 } from "lucide-react"
import { ServiceContext } from "../../app/providers"
import { navigate } from "../../app/router"
import type { ReportDoc } from "../../api/types"
import { Button, ErrorState, Loading, NOTICE_BOX, NOTICE_ICON } from "../../ui"
import { ReportDetail } from "../report/ReportDetail"
import { Coachmark } from "./Coachmark"
import { DeleteExampleDialog, RenameExampleDialog } from "./ExampleReportParts"
import { useExample } from "./exampleReport"
import type { GuideDestination } from "./GuidePrompt"
import { recordGuide } from "./guideRecord"
import { BEGINNER_TOUR_STEPS, TOUR_STEPS } from "./steps"
import type { ReportViewMode } from "../report/beginner/BeginnerReport"
import { createTutorialService, loadTutorialDoc, TUTORIAL_REPORT_ID } from "./tutorialService"

/** 왼쪽 설명 카드 폭: 236px 에서는 한 줄에 열다섯 자 남짓이라 글이 위아래로 길어졌다 (2026-12-01 사용자 지적) */
const TOUR_CARD_W = 340

/** 예시 리포트 화면. 두 가지로 연다.
 *  - 「예시 리포트 둘러보기」(#/tutorial, startTour): 코치마크로 단계별로 안내한다.
 *  - 목록의 「[예시]」 리포트(#/reports/example): 실제 리포트처럼 열고, 띠의 버튼으로 둘러보기를 시작할 수 있다. 더보기에서 목록에서 지울 수 있다.
 *  실제 서버·목업 서비스와 상관없이 예시 데이터만 쓰고, 쓰기 동작은 모두 막는다. */
export function TutorialScreen({ load = loadTutorialDoc, startTour = true, after = null }: { load?: () => Promise<ReportDoc>; startTour?: boolean; after?: GuideDestination | null }) {
  const [doc, setDoc] = useState<ReportDoc | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const [touring, setTouring] = useState(startTour)
  const [done, setDone] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [renaming, setRenaming] = useState(false)
  // 둘러보기는 간편 리포트부터 (2026-12-01 사용자 요청). 간편 리포트 마지막 단계에서 「상세 리포트 둘러보기」를 고르면 화면을 바꿔 상세 리포트 둘러보기로 이어진다.
  // 지금 보이는 화면(ReportDetail 이 알려 줌)에 맞는 단계를 쓰고, 화면이 바뀌면 그 둘러보기의 1단계부터.
  const [view, setView] = useState<ReportViewMode | null>(null)
  const [request, setRequest] = useState<{ view: ReportViewMode; seq: number } | null>(startTour ? { view: "easy", seq: 1 } : null)
  const ask = (v: ReportViewMode) => setRequest((r) => ({ view: v, seq: (r?.seq ?? 0) + 1 }))
  const steps = view === "easy" ? BEGINNER_TOUR_STEPS : TOUR_STEPS
  useEffect(() => { setStep(0) }, [view])
  const ex = useExample()
  useEffect(() => {
    let alive = true
    load().then((d) => { if (alive) setDoc(d) }, (e) => { if (alive) setErr(e instanceof Error ? e.message : String(e)) })
    return () => { alive = false }
  }, [load])
  const svc = useMemo(() => (doc ? createTutorialService(doc) : null), [doc])
  useEffect(() => { if (startTour) recordGuide("seen") }, [startTour])  // 둘러보기를 시작하면 「본 것」: 안내 창을 다시 띄우지 않는다
  const close = useCallback(() => { setTouring(false); setDone(true); if (after) navigate(after) }, [after])  // 마치기·건너뛰기·Esc 모두. 돌아갈 곳이 있으면 바로 이동
  const next = useCallback(() => { if (step >= steps.length - 1) close(); else setStep((s) => s + 1) }, [step, steps, close])
  const prev = useCallback(() => setStep((s) => Math.max(0, s - 1)), [])
  const restart = () => { recordGuide("seen"); ask("easy"); setStep(0); setDone(false); setTouring(true); window.scrollTo?.({ top: 0 }) }
  // 바꿔 달라고 한 화면이 실제로 보일 때까지는 말풍선을 띄우지 않는다 (다른 화면의 단계가 한 번 번쩍이지 않게)
  const ready = !!view && (!request || view === request.view)
  const extraMenu = useMemo(() => (startTour ? [] : [{ label: "이름 바꾸기", icon: Pencil, onClick: () => setRenaming(true) }, { label: "리포트 삭제", icon: Trash2, onClick: () => setRemoving(true), danger: true }]), [startTour])

  if (err) return <ErrorState title="예시 리포트를 열지 못했습니다" message={err} retry={() => window.location.reload()} />
  if (!doc || !svc) return <Loading label="예시 리포트를 준비하는 중…" />
  return (
    <div className="space-y-5">
      <div role="note" className={`flex flex-wrap items-center justify-between gap-3 rounded-box px-4 py-3 text-14 text-main ${NOTICE_BOX.info}`}>
        <p className="flex items-center gap-2 font-semibold"><Compass className={`size-4 shrink-0 ${NOTICE_ICON.info}`} aria-hidden />{startTour ? "예시 데이터로 보는 화면입니다. 실제 분석 결과가 아니며, 버튼을 눌러도 아무것도 실행되지 않습니다." : "예시 리포트입니다. 실제 분석 결과가 아니며, 모의투자 시작 같은 버튼은 실행되지 않습니다."}</p>
        <div className="flex gap-2">
          {!touring && <Button variant="soft" onClick={restart}>{startTour ? "처음부터 다시 보기" : "단계별로 둘러보기"}</Button>}
          {after
            ? <Button onClick={() => navigate(after)}><FileText className="size-4" />{after.page === "report" ? "내 리포트 보기" : "리포트 목록으로"}</Button>
            : <Button onClick={() => navigate({ page: "home" })}><Home className="size-4" />내 분석 시작하기</Button>}
        </div>
      </div>
      {done && (
        <div className="rounded-box bg-sunken px-4 py-3 text-14 text-body">
          둘러보기를 마쳤습니다. 아래 예시 리포트는 자유롭게 펼쳐 볼 수 있습니다. 준비가 되면 「내 분석 시작하기」로 내 투자 아이디어를 분석해 보세요.
        </div>
      )}
      <ServiceContext.Provider value={svc}>
        <ReportDetail reportId={TUTORIAL_REPORT_ID} readOnly extraMenu={extraMenu} title={ex.name} onViewChange={setView} viewRequest={request} />
      </ServiceContext.Provider>
      {touring && ready && (
        <Coachmark key={view} steps={steps} index={Math.min(step, steps.length - 1)} onPrev={prev} onNext={next} onClose={close} room={TOUR_CARD_W} glide tight
          choice={view === "easy" ? { label: "상세 리포트 둘러보기", onClick: () => ask("full") } : undefined} />
      )}
      {renaming && <RenameExampleDialog close={() => setRenaming(false)} />}
      {removing && <DeleteExampleDialog close={() => setRemoving(false)} onDeleted={() => navigate({ page: "reports" })} />}
    </div>
  )
}
