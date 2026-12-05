"""단계 레지스트리 (M0-05). 이름 = run_step.step. 다섯 묶음(bucket)은 화면 진행 표시용 (Module7 §3).

각 단계 함수는 ctx 를 받아 ctx.outputs[이름] 에 JSON 직렬화 가능한 dict 를 넣고, 요약 문자열을 돌려준다.
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import pandas as pd

from backend.analysis.executor.context import RunContext
from backend.analysis.executor.parallel import run_ordered, wait_cancellable
from backend.analysis.m1_request.derive import derive
from backend.analysis.m2_data import descriptor as D
from backend.analysis.m3_selection.classify import classify, is_broad_theme
from backend.analysis.m3_selection.explain import explain
from backend.analysis.m3_selection.intent import broaden_industry_agnostic, clean_exclude_rules, idea_screen_guards, interpret
from backend.analysis.m3_selection.retrieve import retrieve
from backend.analysis.m3_selection.screen import screen
from backend.analysis.m4_portfolio.construct import construct
from backend.analysis.m4_portfolio.spec import build_backtest_spec
from backend.analysis.m5_backtest_report.backtest import run_backtest, trade_schedule
from backend.analysis.m5_backtest_report.collect import build_results
from backend.analysis.m5_backtest_report.report import generate_report
from backend.analysis.m5_backtest_report.validate import validate
from backend.analysis.schemas import Candidates, Selection, Tagging
from backend.analysis.schemas.portfolio import Portfolio, TargetPortfolios, Views


@dataclass(frozen=True)
class Stage:
    name: str
    label_ko: str
    bucket: str
    fn: Callable[[RunContext], str]
    when: Callable[[RunContext], bool] = lambda ctx: True
    deps: tuple[str, ...] | None = None  # 선행 단계. None 이면 "목록상 바로 앞 단계" (순차). 러너가 의존이 끝난 단계를 묶어(웨이브) 동시에 돈다


# ───────────────────────── bucket 1: 조건·자료 확인 ─────────────────────────
def st_request(ctx: RunContext) -> str:
    req = ctx.request
    if "derived" not in req:
        req = derive(req, ctx.md, ctx.settings).model_dump(mode="json")
        ctx.request = req
    d = req["derived"]
    ms = ctx.settings.market
    ctx.desc, ctx.desc_info, warns = D.load_for(dt.date.fromisoformat(str(d["as_of"])), req["constraints"]["universe"], ms.markets,
                                                processed_dir=ms.descriptor_dir or D.PROCESSED, universe_file=ms.descriptor_universe)  # fmt: skip
    ctx.desc_info["warnings"] = warns
    ctx.warn_all("01_request", [*warns, *d.get("warnings", [])])
    # 가격·환율 선적재: 유니버스 전체 + 비교지수, 백테스트 시작 − 추정 창 ~ 기준일
    start = dt.date.fromisoformat(str(d["backtest_start"])) - dt.timedelta(days=int(ctx.settings.portfolio.lookback_days * 1.6) + 60)
    # 서버를 켠 뒤 첫 실행이면 DB 한 번에 수십 초 걸린다 — 기다리는 동안에도 취소를 본다 (취소해도 적재는 뒤에서 끝나 캐시에 남음)
    wait_cancellable(lambda: ctx.md.prefetch(D.tickers(ctx.desc), start, dt.date.fromisoformat(str(d["as_of"]))), ctx.cancel_check, name="prefetch")
    ctx.outputs["01_request"] = req
    return f"기준일 {d['as_of']}, 유니버스 {ctx.desc_info['n_stocks']}종목, 백테스트 {d['backtest_start']}~{d['backtest_end']}"


TEMPLATE_KO = {"low_per": "저PER", "quality": "퀄리티(ROE)", "momentum": "모멘텀", "low_volatility": "저변동성", "high_dividend": "고배당", "ridge": "Ridge 모델", "lightgbm": "LightGBM 모델"}


def _drop_answered_conflicts(ctx: RunContext) -> None:
    """대화에서 사용자가 직접 답한 필드의 '필드로 표현할 수 없는 의도'(idea_value 없음) 충돌은 뺀다 — 답으로 이미 정해졌다
    (039: '시작 때 6종목·투자 60%' 를 골라 그대로 적용됐는데, 의도 해석이 이를 충돌로 적어 카드가 '별도로 반영하지 않습니다' 라고 했다)."""
    answered_fields = getattr(ctx, "answered_fields", ())
    if not answered_fields or not ctx.intent:
        return
    interp = ctx.intent.get("interpretation") or {}

    def answered(f: str) -> bool:
        return any(f == a or f.startswith(a + ".") or a.startswith(f + ".") for a in answered_fields)

    keep = [c for c in interp.get("conflicts") or [] if not (c.get("idea_value") is None and answered(str(c.get("field") or "")))]
    if len(keep) != len(interp.get("conflicts") or []):
        interp["conflicts"] = keep


def st_intent(ctx: RunContext) -> str:
    if ctx.intent is not None:
        # 대화에서 확정된 의도를 다시 쓰되, 코드 규칙(제외 테마의 GICS 정리)은 지금 규칙으로 다시 적용한다 — 예전 의도면 '성인 산업' 이 미디어 업종 전체를 뺐다 (013)
        ctx.outputs["02_intent"] = ctx.intent
        req = getattr(ctx, "request", None)  # 선정 보조 조건도 지금 규칙으로 (예전 의도에는 미국 법인 조건이 없다). 시험용 가짜 문맥에는 요청이 없다
        ctx.warn_all("02_intent", clean_exclude_rules(ctx.intent.get("exclude_theme_rules") or [])
                     + broaden_industry_agnostic((ctx.intent.get("interpretation") or {}).get("themes") or [])  # fmt: skip  (037)
                     + (idea_screen_guards(req, ctx.intent.setdefault("screen", {}), ctx.settings) if req else []))
        _drop_answered_conflicts(ctx)
        return "대화에서 확정된 의도 재사용 (LLM 호출 없음)"
    spec, warns, _ = interpret(ctx.request, ctx.desc, ctx.llm, ctx.settings)
    out = spec.model_dump(mode="json")
    out["questions"] = []  # 실행 단계에서는 질문을 쓰지 않음
    ctx.outputs["02_intent"] = out
    ctx.warn_all("02_intent", list(warns))
    return f"테마 {len(spec.interpretation.themes)}개, 선정 기준 {TEMPLATE_KO.get(spec.screen.template, spec.screen.template)}"


# ───────────────────────── bucket 2: 후보 선정·구성 ─────────────────────────
def _as_of(ctx: RunContext) -> dt.date:
    return dt.date.fromisoformat(str(ctx.request["derived"]["as_of"]))


def st_candidates(ctx: RunContext) -> str:
    view = ctx.md.view(_as_of(ctx))
    ss = ctx.settings.selection
    cand = retrieve(view, ctx.desc, ctx.out("02_intent"), ctx.request["constraints"], request_id=ctx.request_id,
                    descriptor_version=ctx.desc_info.get("file"), max_candidates=ss.max_candidates, broad_min_sectors=ss.broad_theme_min_sectors,
                    metric_prefilter=ss.metric_prefilter)  # fmt: skip
    ctx.outputs["03_candidates"] = cand.model_dump(mode="json")
    ctx.warn_all("03_candidates", list(cand.warnings))
    return f"후보 {len(cand.candidates)}개 (제외 {len(cand.filtered_out)})"


def st_tagging(ctx: RunContext) -> str:
    broad = is_broad_theme(ctx.out("02_intent")["interpretation"]["themes"], ctx.settings.selection.broad_theme_min_sectors)  # 넓은 테마: 지표 순위에 맡긴다
    tag = classify(Candidates.model_validate(ctx.out("03_candidates")), ctx.out("02_intent"), ctx.llm,
                   max_workers=ctx.settings.executor.classify_workers or ctx.settings.llm.max_concurrency, cancel_check=ctx.cancel_check,
                   broad=broad)  # fmt: skip
    ctx.outputs["04_tagging"] = tag.model_dump(mode="json")
    ctx.warn_all("04_tagging", list(tag.warnings))
    return f"테마 통과 {len(tag.passed_tickers)}개 / 배치 {tag.batches}"


def st_selection(ctx: RunContext) -> str:
    view = ctx.md.view(_as_of(ctx))
    sel, facts = screen(view, ctx.desc, Tagging.model_validate(ctx.out("04_tagging")), ctx.out("02_intent"), ctx.request["constraints"], request_id=ctx.request_id)
    sel.warnings += _forced_filter_notes(ctx.outputs.get("03_candidates"), ctx.request["constraints"], {s.ticker for s in sel.selected})  # 018
    ctx.outputs["05_selection"] = sel.model_dump(mode="json")
    ctx.facts += facts
    ctx.outputs["_facts_05"] = list(facts)  # 06 이 쓰는 스냅샷 (07 이 같은 웨이브에서 백테스트 시작일 지표를 덧붙이므로)
    ctx.warn_all("05_selection", list(sel.warnings))
    if not sel.selected:
        raise ValueError("no ticker selected: cannot continue")
    from backend.analysis.m2_data.metrics import METRIC_SHORT_KO

    return f"선정 {len(sel.selected)}개 ({METRIC_SHORT_KO.get(sel.summary['metric'], sel.summary['metric'])} 순)"  # 실행 기록에 'roe_ttm' 이 보였다 (072)


def st_explain(ctx: RunContext) -> str:
    """기업별 근거: 실제로 담는 종목 = 백테스트 시작일에 고른 종목(2026-11-19 사용자 결정, 분석 기준일까지 유지)으로 쓴다.
    선정 지표 값은 그 종목을 고른 날(시작일) 값, 뉴스·공시는 분석 기준일까지. 시작일에 다시 고르지 않은 실행(대화에서 '지금 목록') 은 분석 기준일 선정 그대로."""
    view = ctx.md.view(_as_of(ctx))
    held = ctx.outputs.get("07_selection_bt")
    sel = Selection.model_validate(held or ctx.out("05_selection"))
    ds = ctx.settings.disclosures
    win = view.news_window([s.ticker for s in sel.selected], dc_days=(ds.summary_days if ds.enabled else 0),
                           dc_event_types=[*ds.event_types, *ds.summary_extra_event_types])  # 기업 근거용: 90일 사건 요약 (정기 보고 포함)
    ctx.add_news_window("06_explain", win.to_dict())
    from backend.analysis.common.warnings import merge as _merge, render as _render

    notes_ko = [_render(w) for w in _merge(ctx.warnings_of("05_selection") + ctx.warnings_of("03_candidates")) if w.level == "user"]
    facts05 = ctx.outputs.get("_facts_07") if held and ctx.outputs.get("_facts_07") is not None else ctx.outputs.get("_facts_05", ctx.facts)
    out = explain(sel, Tagging.model_validate(ctx.out("04_tagging")), ctx.out("02_intent"), ctx.llm,
                  facts=[f for f in facts05 if f["ticker"] in {s.ticker for s in sel.selected}], news=win, warnings_ko=notes_ko,
                  summaries={c["ticker"]: c.get("company_summary") or "" for c in (ctx.outputs.get("03_candidates") or {}).get("candidates") or []})  # fmt: skip
    ctx.outputs["06_selection_explained"] = out
    return f"기업별 근거 {len(out.get('per_ticker', []))}개"


def st_backtest_spec(ctx: RunContext) -> str:
    spec, extras = build_backtest_spec(ctx.md, ctx.request, ctx.out("02_intent"), Tagging.model_validate(ctx.out("04_tagging")),
                                       Selection.model_validate(ctx.out("05_selection")), ctx.desc, ctx.settings, bt_req=ctx.bt_req,
                                       allow_fewer_at_start=ctx.allow_fewer_at_start, start_shift_ok=ctx.start_shift_ok,
                                       no_reselect=getattr(ctx, "no_reselect", False), shift_cannot_help=getattr(ctx, "shift_cannot_help", False))  # fmt: skip
    if extras.get("candidates_bt"):  # 시작일 재선정 후보에서도 필수 포함이 건너뛴 후보 조건을 알린다 (018: 033780.KS 는 기준일엔 통과, 시작일엔 시가총액 미달)
        notes = _forced_filter_notes(extras["candidates_bt"], ctx.request["constraints"], set(spec["selection"]["tickers"]))
        spec["warnings"] += [f"screen@{spec['period']['as_of']}: {w}" for w in notes]
    ctx.outputs["07_backtest_spec"] = spec
    for k, v in extras.items():
        if k == "facts_bt":
            ctx.facts += v
            ctx.outputs["_facts_07"] = list(v)  # 06 기업별 근거가 쓰는 시작일 지표 (2026-11-19: 보유 종목 = 시작일 종목)
        else:
            ctx.outputs[f"07_{k}"] = v
    ctx.warn_all("07_backtest_spec", list(spec["warnings"]))
    return f"창 {spec['period']['start']}~{spec['period']['end']}, 종목 {len(spec['selection']['tickers'])}개, 비교지수 {spec['benchmark']}"


def st_targets(ctx: RunContext) -> str:
    """백테스트 시작일 구성: 시장모형 + 템플릿 4 + 뉴스 뷰 BL (construct mode=start)."""
    spec = ctx.out("07_backtest_spec")
    as_of = dt.date.fromisoformat(str(spec["period"]["as_of"]))
    # construct 는 ctx 를 건드리지 않는 순수 함수 → 뉴스 조회(DB)·최적화 중에도 취소를 보며 기다린다 (취소면 뒤에서 끝나고 버려짐)
    res = wait_cancellable(lambda: construct(ctx.md.view(as_of), list(spec["selection"]["tickers"]), ctx.request, ctx.out("02_intent"), ctx.settings, ctx.llm, ctx.desc,
                                             mode="start", stage_tag=f"09_views_news_{as_of}_start"), ctx.cancel_check, name="construct_start")  # fmt: skip  (10w 첫날과 단계명이 겹치면 프롬프트·응답 기록이 서로 덮어쓴다)
    ctx.outputs["08_market_model"] = res.market_model
    ctx.outputs["08_baseline_portfolios"] = res.baselines
    views = Views(request_id=ctx.request_id, as_of=as_of, window=res.evidence.summary() if res.evidence else None,
                  max_view_confidence=ctx.out("02_intent")["news_tilt"]["max_view_confidence"], sets=res.view_sets, fallback=res.fallback,
                  fallback_reason_ko=res.fallback_reason_ko, warnings=res.warnings)  # fmt: skip
    ctx.outputs["09_views"] = views.model_dump(mode="json")
    if res.evidence:
        ctx.add_news_window("10_targets", res.evidence.to_dict())
    bl_ok = res.applied_bl  # 최적화가 실패해 기준 비중과 같은 세트는 후보에서 뺀다 (동점이면 '뉴스 뷰' 이름으로 먼저 추천되던 문제)
    if len(bl_ok) < len(res.bl_portfolios):
        res.warnings.append(f"BL sets without applied views excluded: {[p['id'] for p in res.bl_portfolios if not p.get('views_applied')]}")
    notes = ["BL prior = 기준 비중의 역최적화 수익률; 뷰 신뢰도가 0 에 가까우면 기준 비중으로 수렴.",
             "구성일 d 의 추정은 d 이전 자료만 쓰고(정보 마감 t−1), 체결은 d 종가 (D4).",
             (f"종목별 비중 이동 한도 |w − w_baseline| ≤ {res.params['max_tilt_per_stock']}" if res.params else "뉴스 뷰 없음: BL 타겟 없이 템플릿만 백테스트")]  # fmt: skip
    targets = TargetPortfolios(request_id=ctx.request_id, as_of=as_of,
                               backtest_spec={k: spec[k] for k in ["period", "capital", "rebalance_rule", "benchmark", "extra_benchmarks", "selection", "execution_rule"]},
                               parameters=res.params or {}, baseline={"id": res.baselines["chosen_baseline"], "weights": res.baseline_weights},
                               portfolios=[Portfolio(**p) for p in bl_ok], templates=[Portfolio(**p) for p in res.baselines["portfolios"]],
                               notes_ko=notes, warnings=res.warnings)  # fmt: skip
    ctx.outputs["10_target_portfolios"] = targets.model_dump(mode="json")
    # 10 단계 구성은 백테스트 시작일의 것 → 사용자 공지에 시점을 붙인다 (예전에는 '현금 50%' 공지가 날짜 없이 나와 지금 구성 얘기로 읽혔다, 002)
    ctx.warn_all("10_targets", [f"start@{as_of}: {w}" for w in res.warnings])
    _warn_optimizer(ctx, "10_targets", res.bl_portfolios)
    return f"비중 규칙 {len(res.baselines['portfolios'])}개 + 뉴스 반영 구성 {len(bl_ok)}개 ({_news_effect_ko(bl_ok, res.baseline_weights)})"


def st_walkforward(ctx: RunContext) -> str:
    """리밸런싱일마다 construct(mode=rebalance): 시장모형·뉴스 뷰·BL 재계산, 종목 고정 (K8)."""
    spec, intent = ctx.out("07_backtest_spec"), ctx.out("02_intent")
    tickers = list(spec["selection"]["tickers"])
    # 백테스트(prepare)와 같은 함수로 날짜를 정한다: 따로 계산하면 날짜가 어긋나 체크포인트의 '리밸런싱 직후 비중'이 드리프트된 값으로 잡혀
    # 내부 점검(R4)이 틀리게 실패한다 (라운드 5 재실행에서 발견). 날짜는 보유 종목 시장이 모두 연 날 (시나리오 QA 002)
    dates = [d.date() for d in trade_schedule(ctx.md, spec, ctx.settings)["rb"]]
    ps = ctx.settings.portfolio
    tmpl = {t: {"id": f"wf_{t}", "kind": "template", "name_ko": f"{ps.template_names_ko[t][0]} (walk-forward)", "rule_ko": ps.template_names_ko[t][1],
                "weights_by_date": {}} for t in ps.templates}  # fmt: skip
    # title_ko 를 두지 않는다: 표 라벨(pf_label)이 title_ko 가 있으면 '뉴스 뷰: {title_ko}' 라 '뉴스 뷰: 뉴스 근거 뷰' 가 시작일 시나리오처럼 읽혔다 (021).
    # 없으면 다른 wf_ 안과 같이 name_ko('… (walk-forward)') 를 쓴다
    bl: dict[str, Any] = {"id": "wf_bl_news", "kind": "black_litterman", "name_ko": "뉴스 뷰 Black-Litterman (walk-forward)", "title_ko": None,
                          "rule_ko": "리밸런싱마다 직전 뉴스 헤드라인으로 뷰를 새로 만들어 기준 비중을 조정", "weights_by_date": {}, "views_by_date": {},
                          "fallback_dates": [], "narrative_by_date": {}}  # fmt: skip
    models, news_summary, warnings, fallback_reasons = {}, {}, [], {}

    def per_date(d: dt.date):  # 순수 함수: 날짜 하나의 구성 (공유 상태를 건드리지 않음 → 병렬 가능)
        return wait_cancellable(lambda: construct(ctx.md.view(d), tickers, ctx.request, intent, ctx.settings, ctx.llm, ctx.desc, mode="rebalance",
                                                  stage_tag=f"09_views_news_{d}_wf", id_prefix=f"wf_bl_{d}", name_prefix="뉴스 뷰 BL"),
                                ctx.cancel_check, name=f"construct_{d}")  # fmt: skip  (날짜 하나 안의 뉴스 조회·최적화 중에도 취소)

    workers = ctx.settings.executor.walkforward_workers or ctx.settings.llm.max_concurrency
    results = run_ordered(ctx, "10w_paths", dates, per_date, max_workers=workers)  # 날짜 순서대로 돌아온다 (라운드 4 S2)
    base_by_date: dict[str, dict[str, float]] = {}  # 날짜별 기준 비중 (뉴스 뷰가 비중을 실제로 바꾼 날을 세는 데 쓴다)
    for d, res in zip(dates, results, strict=True):  # 조립은 날짜순 → 경고·근거 색인 순서가 순차 실행과 같다
        key = str(d)
        models[key] = {k: res.market_model[k] for k in ["delta", "delta_source", "lookback", "implied_returns"]}
        for p in res.baselines["portfolios"]:
            tmpl[p["id"]]["weights_by_date"][key] = p["weights"]
        news_summary[key] = res.evidence_summary() or {"enough": False, "n_articles": 0, "n_tickers_with_news": 0, "n_disclosures": 0}
        if res.evidence:
            ctx.add_news_window("10w_paths", res.evidence.to_dict())
        warnings += [f"{key}: {w}" for w in res.warnings]
        # 종목·상한이 고정이라 배분 가능 비율 경고는 날짜마다 시작일 공지(10 단계)와 같은 내용 → 파일에만 남기고 공지는 한 번만
        ctx.warn_all("10w_paths", [w for w in res.warnings if not str(w).startswith("caps allow at most")], dates=[key])
        _warn_optimizer(ctx, "10w_paths", res.bl_portfolios, dates=[key])
        applied = res.applied_bl
        base_by_date[key] = res.baseline_weights
        if applied:
            p0 = applied[0]
            bl["weights_by_date"][key] = p0["weights"]
            bl["views_by_date"][key] = p0["views_applied"]
            # 그날 '뷰 방향 유지' 로 기준 비중에 고정된 종목 — 비중을 못 바꾼 뷰의 이유를 상한 탓으로 쓰지 않게 (065: Visa 는 상한과 멀었다)
            holds_ = [str(a).split(":", 1)[1] for a in p0.get("active_constraints", []) if str(a).startswith("view_direction_hold:")]
            if holds_:
                bl.setdefault("holds_by_date", {})[key] = holds_
            i0 = res.bl_portfolios.index(p0)
            bl["narrative_by_date"][key] = res.view_sets[i0].get("narrative_ko", "") if i0 < len(res.view_sets) else ""
        else:
            bl["weights_by_date"][key] = res.baseline_weights
            bl["views_by_date"][key] = []
        failed = [a for p in res.bl_portfolios for a in p.get("active_constraints", []) if str(a).startswith("optimizer_failed")]
        if failed:  # 감사용: 그날 최적화가 왜 실패했는지 (10w 에 남기지 않으면 기준 비중으로 돌아간 이유를 알 수 없다)
            bl.setdefault("optimizer_notes", {})[key] = failed[0]
        if res.fallback:
            bl["fallback_dates"].append(key)
            fallback_reasons[key] = res.fallback_reason_ko or ""
    # 뉴스 반영 구성은 뉴스를 켰고 실제로 뷰가 반영된 날이 하나라도 있을 때만 후보로 둔다 (F15: 뉴스를 꺼도 'wf_bl_news' 가 생겼다).
    # 모든 날짜가 기준 비중이면 기준 비중 구성과 똑같은 후보가 '뉴스 뷰' 이름으로 순위에 들어가 소수점 잡음으로 추천될 수 있다 (라운드 2: 002·003).
    news_on = bool((intent.get("news_tilt") or {}).get("enabled"))
    keep_bl = news_on and any(bl["views_by_date"].get(k) for k in bl["views_by_date"])
    omitted = None
    if not keep_bl:
        reasons = sorted({r for r in fallback_reasons.values() if r})
        omitted = {"reason": "news_off" if not news_on else "no_views", "n_dates": len(dates),
                   "reason_ko": ("뉴스 반영을 끈 분석입니다" if not news_on
                                 else f"리밸런싱 {len(dates)}회 모두 뉴스 뷰를 만들지 못해 뉴스 반영 구성을 따로 만들지 않았습니다"
                                 + (f" ({reasons[0]})" if len(reasons) == 1 else ""))}  # fmt: skip
    out = {"request_id": ctx.request_id, "stage": "10w_target_paths", "dates": [str(d) for d in dates], "tickers": tickers,
           "portfolios": [*tmpl.values(), *([bl] if keep_bl else [])], "bl_omitted": omitted, "market_models_by_date": models, "news_summary": news_summary,
           "parameters": {"view_sets": ctx.settings.news.view_sets_at_rebalance, "views_per_set": ctx.settings.news.views_per_set,
                          "news_window_days": ctx.settings.news.window_days, "min_news_tickers": ctx.settings.news.min_tickers,
                          "disclosure_window_days": (ctx.settings.disclosures.window_days if ctx.settings.disclosures.enabled else 0)},
           "warnings": warnings}  # fmt: skip
    ctx.outputs["10w_target_paths"] = out
    # '뉴스 뷰 적용' 은 뷰가 비중을 실제로 바꾼 날만 (018: 모든 종목이 종목당 상한에 걸려 37일 모두 기준 비중과 같았는데 '적용 36회' 라고 했다)
    moved = sum(1 for k, w in bl["weights_by_date"].items() if bl["views_by_date"].get(k) and k in base_by_date
                and max((abs(w.get(t, 0.0) - base_by_date[k].get(t, 0.0)) for t in {*w, *base_by_date[k]}), default=0.0) > 1e-4)  # fmt: skip
    return f"리밸런싱 {len(dates)}회, 뉴스 뷰가 비중을 바꾼 날 {moved}회" + ("" if keep_bl else " (뉴스 반영 구성 없음)")


def st_forward(ctx: RunContext) -> str:
    """분석 기준일 구성 (2026-11-19 사용자 결정): 종목·비중을 분석 기준일에 새로 계산하지 않고 백테스트에서 그대로 꺼낸다.
    백테스트 시작일에 고른 종목을 유지하고, 비중은 직전 리밸런싱의 목표 비중(분석 기준일이 리밸런싱일이면 그날 비중) — holdings_now.
    분석 기준일 뉴스로 투자 의견을 다시 만들지 않는다(AI 호출 없음). 예상 연변동성만 분석 기준일까지의 주가 기록(시장모형)으로 계산한다.
    출력 모양은 예전 10f 와 같게 두고(templates·portfolios·chosen_weights·market_model), 구성 id 별 비중은 holdings_now 에 둔다."""
    import numpy as np

    from backend.analysis.m4_portfolio import math as P
    from backend.analysis.m4_portfolio.holdings_now import holdings_now
    from backend.analysis.m4_portfolio.market_model import build_market_model

    spec, bt, tg = ctx.out("07_backtest_spec"), ctx.out("11_backtest_results"), ctx.out("10_target_portfolios")
    as_of = _as_of(ctx)
    tickers = list(spec["selection"]["tickers"])
    model, _base = build_market_model(ctx.md.view(as_of), tickers, ctx.request, ctx.desc, ctx.settings, request_id=ctx.request_id)
    tk = list(model["tickers"])
    cov, pi = np.asarray(model["cov"], float), np.asarray([model["implied_returns"].get(t, 0.0) for t in tk], float)

    def ex_ante(w: dict[str, float]) -> dict[str, float]:
        return P.ex_ante_stats(np.asarray([float(w.get(t, 0.0)) for t in tk], float), pi, cov)

    d = ctx.request["derived"]
    init, fx = d["initial_amount_usd"], d["fx_rate"]
    amt = init or d.get("monthly_contribution_usd") or 0.0  # 0원 시작(이슈 #14 의 3번)이면 배분 금액은 첫 적립금 기준 (report_blocks.basis_amount 와 같은 규칙)

    def alloc(w: dict[str, float]) -> list[dict[str, Any]]:
        return [{"ticker": t, "weight": w_, "usd": round(amt * w_, 2), "krw": round(amt * w_ * fx)} for t, w_ in sorted(w.items(), key=lambda x: -x[1])]

    hn = holdings_now(bt["portfolios"], as_of, spec["period"]["as_of"])
    for h in hn.values():
        h["ex_ante"], h["allocation"] = ex_ante(h["weights"]), alloc(h["weights"])
    # 시작일 비중으로 되돌리는 규칙 4개(시작일 목표 비중 = 분석 기준일 비중): 화면·모의투자의 예전 읽는 자리(templates)와 같은 모양
    templates = [{**t, "weights": hn.get(t["id"], {}).get("weights") or t["weights"], "ex_ante": ex_ante(hn.get(t["id"], {}).get("weights") or t["weights"]),
                  "allocation": alloc(hn.get(t["id"], {}).get("weights") or t["weights"])} for t in tg.get("templates") or []]  # fmt: skip
    bl_ids = [pid for pid, h in hn.items() if h.get("kind") == "black_litterman"]
    chosen_bl = "wf_bl_news" if "wf_bl_news" in hn else (bl_ids[0] if bl_ids else None)
    out = {"request_id": ctx.request_id, "stage": "10f_forward_portfolios", "as_of": str(as_of), "news_window": None, "evidence": {},
           "derived_from_backtest": True,
           "rule_ko": "백테스트 시작일에 고른 종목을 유지하고, 직전 리밸런싱일(분석 기준일이 리밸런싱일이면 그날)의 목표 비중을 그대로 씁니다.",
           "market_model": {**{k: model[k] for k in ["as_of", "lookback", "tickers", "ann_vol", "cap_weights", "delta", "delta_source", "tau", "implied_returns"]},
                            "delta_capped": bool(model.get("delta_capped")),
                            **{k: model.get(k) for k in ["delta_market", "delta_base", "delta_multiplier", "delta_dd_multiplier"]}},
           "baseline": {"id": tg["baseline"]["id"] if isinstance(tg.get("baseline"), dict) and tg["baseline"].get("id") else None,
                        "weights": (tg.get("baseline") or {}).get("weights") if isinstance(tg.get("baseline"), dict) else None},
           "templates": templates, "views_sets": [], "portfolios": [],
           "chosen_weights": (hn[chosen_bl]["weights"] if chosen_bl else {}), "holdings_now": hn,
           "fallback": True, "fallback_reason_ko": "분석 기준일에는 뉴스로 투자 의견을 다시 만들지 않고 백테스트의 직전 리밸런싱 비중을 그대로 씀",
           "parameters": {}, "capital": {"initial_amount_usd": init, "fx_rate": fx, "fx_date": str(ctx.request["derived"]["fx_date"])},
           "warnings": [n for n in model.get("notes", []) if n.startswith("dropped")]}  # fmt: skip
    ctx.outputs["10f_forward_portfolios"] = out
    days = sorted({h["rebalance_date"] for h in hn.values()})
    return f"기준일 {as_of} 구성: 백테스트 시작일 종목 {len(tickers)}개 유지, 직전 리밸런싱 비중 사용 ({', '.join(days[-2:])})"


# ───────────────────────── bucket 3·4: 백테스트·검증 ─────────────────────────
def st_backtest(ctx: RunContext) -> str:
    bt, bt_ctx, daily = run_backtest(ctx.md, ctx.out("10_target_portfolios"), ctx.request, ctx.out("02_intent"), ctx.out("08_market_model"), ctx.desc,
                                     ctx.settings, walkforward=ctx.outputs.get("10w_target_paths"), cancel_check=ctx.cancel_check)  # fmt: skip
    ctx.outputs["11_backtest_results"] = bt
    ctx.outputs["_bt_ctx"] = bt_ctx
    ctx.outputs["_daily_panel"] = daily
    ctx.warn_all("11_backtest", list(bt["warnings"]))
    _warn_data_quality(ctx, bt.get("data_quality") or {})
    return f"포트폴리오 {len(bt['portfolios'])}개 + 비교지수 {len(bt['benchmarks'])}개, {bt['period']['trading_days']}거래일"


def st_validation(ctx: RunContext) -> str:
    bt_ctx = ctx.out("_bt_ctx")
    sectors = bt_ctx["sectors"]
    val = validate(ctx.out("11_backtest_results"), ctx.out("10_target_portfolios"), ctx.out("02_intent"), ctx.request, bt_ctx,
                   lambda t: sectors.get(t, t), ctx.settings)  # fmt: skip
    ctx.outputs["12_validation"] = val
    ctx.warn_all("12_validation", list(val["warnings"]))
    s = val["summary"]
    rec = val.get("recommended") or {}
    vd = rec.get("verdict") or {}
    head = vd.get("head_ko") or ("추천" if rec else "추천 없음")
    name = next((p.get("name_ko") for p in ctx.out("11_backtest_results")["portfolios"] if p["id"] == rec.get("id")), rec.get("id") or "-")
    return f"후보 {s.get('n_candidates', len(val['results']))}개 비교 · {head}: {name}" + (f" · 주의 {s['n_warn']}개" if s.get("n_warn") else "")


# ───────────────────────── bucket 5: 리포트 ─────────────────────────
def st_results(ctx: RunContext) -> str:
    o = ctx.outputs
    sel = o["05_selection"]
    held = o.get("07_selection_bt")
    if held and (o.get("10f_forward_portfolios") or {}).get("derived_from_backtest"):  # 2026-11-19: 담는 종목 = 백테스트 시작일에 고른 종목(분석 기준일까지 유지)
        sel = {**sel, "selected": held["selected"],
               "summary": {**sel["summary"], "n_selected": len(held["selected"]), "n_forced": sum(1 for x in held["selected"] if x.get("forced"))}}  # fmt: skip
    bundle = build_results(run_id=ctx.run_id, req=ctx.request, intent=o["02_intent"], cand=o["03_candidates"], tag=o["04_tagging"], sel=sel,
                           expl=o.get("06_selection_explained"), spec=o["07_backtest_spec"], mm=o["08_market_model"], base=o["08_baseline_portfolios"],
                           views=o["09_views"], targets=o["10_target_portfolios"], bt=o["11_backtest_results"], val=o["12_validation"], desc=ctx.desc,
                           descriptor_info=ctx.desc_info, settings=ctx.settings, facts=ctx.facts, news_windows=ctx.news_windows,
                           walkforward=o.get("10w_target_paths"), forward=o.get("10f_forward_portfolios"), llm_usage=ctx.llm.usage_summary(),
                           extra_warnings=ctx.warnings)  # fmt: skip
    bundle["dialog"] = list(ctx.dialog)  # 리포트 머리말 요약(14d)용 확인 질문·답
    ctx.outputs["13_results"] = bundle
    # '경고 3건' 이 사용자 공지 0건인 실행에도 나왔다 (참고·개발용 기록까지 셈, 003) → 사용자에게 보이는 공지 수
    return f"결과 통합: 포트폴리오 {len(bundle['backtest']['portfolios'])}개, 인용 색인 {len(bundle['evidence_index'])}건, 알림 {len(bundle.get('notices') or [])}건"


def st_report(ctx: RunContext) -> str:
    summaries = {st.name: ctx.step_summaries[st.name] for st in STAGES if st.name in ctx.step_summaries}  # 완료 순서가 아니라 단계 순서로
    doc, warns = generate_report(ctx.out("13_results"), ctx.llm, ctx.settings, step_summaries=summaries)
    ctx.outputs["14_report"] = doc
    ctx.warn_all("14_report", list(warns))  # 숫자 대조·개발 용어 = debug (파일에만)
    return f"리포트 7섹션, KPI {len(doc['kpis'])}개, 근거 {len(doc['evidence'])}건" + (f" · 문장 검증 메모 {len(warns)}건" if warns else "")


def _forced_filter_notes(cand: dict[str, Any], cons: dict[str, Any], keep: set[str]) -> list[str]:
    """필수 포함 종목은 후보 단계(retrieve)의 최소 시가총액·거래대금 필터를 건너뛴다(정책) → 그 조건에 못 미친 선정 종목을 원문 경고로.
    후보 단계가 계산한 값(market_cap_usd·adv_usd)을 그대로 쓴다. 018: 시작일에 033780.KS 시가총액이 76억 달러로 최소 100억 달러보다 작았는데 공지가 없었다."""
    min_mc, min_adv = float(cons.get("min_market_cap_usd") or 0), float(cons.get("min_avg_daily_volume_usd") or 0)
    out = []
    for c in (cand or {}).get("candidates") or []:
        if not c.get("forced") or c["ticker"] not in keep:
            continue
        mc, adv = c.get("market_cap_usd"), c.get("adv_usd")
        parts = []
        if min_mc > 0 and (mc is None or mc < min_mc):
            parts.append(f"market cap {'n/a' if mc is None else f'{mc:.0f}'} < {min_mc:.0f} USD")
        if min_adv > 0 and (adv is None or adv < min_adv):
            parts.append(f"avg daily volume {'n/a' if adv is None else f'{adv:.0f}'} < {min_adv:.0f} USD")
        if parts:
            out.append(f"must_include {c['ticker']}: below candidate filters ({'; '.join(parts)}), kept")
    return out


def _news_effect_ko(ports: list[dict[str, Any]], base: dict[str, float]) -> str:
    """구성 요약의 뉴스 뷰 효과. '뉴스 뷰 적용' 은 어느 세트든 기준 비중에서 1e-4 넘게 움직였을 때만
    (029: 모든 종목이 상한 10% 라 다섯 세트 모두 기준 비중과 같았는데(차이 최대 1e-6) '뉴스 뷰 적용' 이라고 했다). 10w 의 '비중을 바꾼 날' 과 같은 기준."""
    if not ports:
        return "뉴스 뷰 없음 — 비중 규칙만"  # 069: '기준 비중 유지' 는 추천이 다른 규칙(동일비중)이어도 기준 비중만 쓴 것처럼 읽혔다

    def moved(p: dict[str, Any]) -> bool:
        w = p.get("weights") or {}
        return max((abs(float(w.get(t, 0.0)) - float(base.get(t, 0.0))) for t in {*w, *base}), default=0.0) > 1e-4

    if any(moved(p) for p in ports):
        return "뉴스 뷰 적용"
    # 상한에 묶였다는 말은 최적화가 상한에 걸렸다고 기록한 때만 (그 밖의 이유로 안 움직였으면 이유를 지어내지 않는다)
    caps = any(str(a).startswith(("tilt_or_stock_cap:", "sector_cap:")) for p in ports for a in p.get("active_constraints") or [])
    return "뉴스 뷰는 있었지만 " + ("상한에 묶여 " if caps else "") + "기준 비중과 같음"


def _warn_optimizer(ctx: RunContext, stage: str, ports: list[dict[str, Any]], *, dates: list[str] | None = None) -> None:
    """BL 효용 최적화 실패(기준 비중 유지)는 지금까지 침묵했다 → user 경고."""
    if any(str(a).startswith("optimizer_failed") for p in ports or [] for a in p.get("active_constraints", [])):
        ctx.warn(stage, "optimizer_failed_no_tilt", dates=dates or [])


def _warn_data_quality(ctx: RunContext, dq: dict[str, Any]) -> None:
    """품질 판정 결과(제외·채움·메모)를 경고 계약으로 올린다 (지금까지는 결과 묶음에만 있었음)."""
    if dq.get("filled"):
        ctx.warn("11_backtest", "data_quality_filled", tickers=sorted(dq["filled"]))
    for w in dq.get("warnings", []) or []:
        ctx.warn("11_backtest", "data_quality_note", text=str(w))


# deps: 러너가 의존이 끝난 단계를 묶어 동시에 돈다 (웨이브). 06·07·10f 는 05 뒤에 함께, 10·10w 는 07 뒤에 함께.
STAGES: list[Stage] = [
    Stage("01_request", "요청 확정과 자료 준비", "conditions", st_request, deps=()),
    Stage("02_intent", "의도 해석", "conditions", st_intent, deps=("01_request",)),
    Stage("03_candidates", "후보 검색", "candidates", st_candidates, deps=("02_intent",)),
    Stage("04_tagging", "테마 분류", "candidates", st_tagging, deps=("03_candidates",)),
    Stage("05_selection", "정량 선정", "candidates", st_selection, deps=("04_tagging",)),
    Stage("06_explain", "기업별 근거", "candidates", st_explain, deps=("07_backtest_spec",)),  # 2026-11-19: 시작일에 고른(보유) 종목으로
    Stage("07_backtest_spec", "백테스트 사양·시작일 재선정", "candidates", st_backtest_spec, deps=("05_selection",)),
    Stage("10f_current", "현재 구성", "candidates", st_forward, deps=("11_backtest",)),  # 2026-11-19: 백테스트에서 분석 기준일 비중을 꺼낸다
    Stage("10_targets", "시작일 포트폴리오 구성", "candidates", st_targets, deps=("07_backtest_spec",)),
    Stage("10w_paths", "리밸런싱일별 재구성 (walk-forward)", "candidates", st_walkforward, deps=("07_backtest_spec",)),
    Stage("11_backtest", "백테스트", "backtest", st_backtest, deps=("10_targets", "10w_paths")),
    Stage("12_validation", "사용자 조건 검증", "validation", st_validation, deps=("11_backtest",)),
    Stage("13_results", "결과 통합", "report", st_results, deps=("06_explain", "10f_current", "12_validation")),
    Stage("14_report", "리포트 문서 생성·검증", "report", st_report, deps=("13_results",)),
]

OUTPUT_FILES: dict[str, str] = {
    "01_request": "01_request.json", "02_intent": "02_intent.json", "03_candidates": "03_candidates.json", "04_tagging": "04_tagging.json",
    "05_selection": "05_selection.json", "06_selection_explained": "06_selection_explained.json", "07_backtest_spec": "07_backtest_spec.json",
    "07_candidates_bt": "07_candidates_bt.json", "07_tagging_bt": "07_tagging_bt.json", "07_selection_bt": "07_selection_bt.json",
    "08_market_model": "08_market_model.json", "08_baseline_portfolios": "08_baseline_portfolios.json", "09_views": "09_views.json",
    "10_target_portfolios": "10_target_portfolios.json", "10w_target_paths": "10w_target_paths.json", "10f_forward_portfolios": "10f_forward_portfolios.json",
    "11_backtest_results": "11_backtest_results.json", "12_validation": "12_validation.json", "13_results": "13_results.json", "14_report": "14_report.json",
}  # fmt: skip


def stage_by_name(name: str) -> Stage:
    return next(s for s in STAGES if s.name == name)


def to_pandas_panel(obj: Any) -> pd.DataFrame | None:
    return obj if isinstance(obj, pd.DataFrame) else None
