"""머신러닝 선정 점수 (Ridge · LightGBM). 기준일 이전 자료만으로 학습하고, 기준일의 종목 점수를 낸다.

점수 = 다음 1개월 '후보 평균 대비' 예상 수익률 (예: +0.012 = 후보 평균보다 1.2%p 더 오를 것으로 예측).

- 입력 지표 (월말마다, 그날 기준 view 로 계산): 12-1개월 모멘텀, 직전 1개월 수익률, 60일 변동성, 이익수익률(1/PER), ROE, 배당수익률.
  각 날짜 안에서 순위(0~1)로 바꾼다 → 시장·시기마다 값의 크기가 달라도 같은 눈금. 자료가 없으면 중간(0.5).
- 정답: 그 월말부터 다음 월말까지 수익률에서 그날 후보 평균을 뺀 값 (위아래 2.5% 는 잘라 극단값의 영향을 줄임).
- 학습 기간: 기준일 직전 월말부터 거꾸로 최대 train_months 개월. 정답 구간의 끝도 기준일 이전이라 앞날 자료를 보지 않는다.
- 학습 표본이 너무 적으면 (min_rows) 모델 대신 모멘텀 순위로 대신하고 그렇게 했다고 남긴다.
"""

from __future__ import annotations

import datetime as dt
import logging
from collections.abc import Sequence
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from backend.analysis.m2_data.market_data import MarketDataView

log = logging.getLogger(__name__)

FEATURES = ("mom_12_1", "ret_1m", "vol_60d", "earn_yield", "roe", "div_yield")
FEATURE_KO = {"mom_12_1": "12개월 모멘텀", "ret_1m": "최근 1개월 수익률", "vol_60d": "60일 변동성", "earn_yield": "이익수익률(1/PER)",
              "roe": "ROE", "div_yield": "배당수익률"}  # fmt: skip
MODELS = ("ridge", "lightgbm")
METRIC_OF = {"ridge": "ml_ridge", "lightgbm": "ml_lgbm"}


@dataclass
class MlConfig:
    train_months: int = 36
    min_rows: int = 120
    ridge_alpha: float = 10.0
    lgbm_params: dict = field(default_factory=lambda: {"n_estimators": 200, "learning_rate": 0.03, "num_leaves": 15, "min_child_samples": 20,
                                                        "subsample": 0.8, "subsample_freq": 1, "colsample_bytree": 0.8,
                                                        "random_state": 7, "verbose": -1, "n_jobs": 1, "deterministic": True})  # fmt: skip


@dataclass
class MlResult:
    model: str
    scores: pd.Series  # ticker -> 예상 초과수익률 (월)
    importance: dict[str, float]  # 지표 -> 중요도 (합 1)
    n_rows: int
    n_months: int
    fallback: bool
    as_of: dt.date


_CACHE: dict[tuple, MlResult] = {}
CONFIG = MlConfig()


def _features(view: MarketDataView, tickers: Sequence[str]) -> pd.DataFrame:
    """view 기준일의 원래 지표 (순위 변환 전). index=ticker."""
    from backend.analysis.m2_data import metrics as M  # 순환 import 를 피해 여기서

    df = pd.DataFrame(index=list(tickers), columns=list(FEATURES), dtype=float)
    try:
        df["mom_12_1"] = M.return_12m_1m(view, tickers)[0]
    except Exception as e:  # noqa: BLE001 — 지표 하나가 비어도 나머지로 학습한다
        log.debug("mom_12_1 %s: %s", view.as_of, e)
    try:
        df["vol_60d"] = M.vol_60d(view, tickers)[0]
    except Exception as e:  # noqa: BLE001
        log.debug("vol_60d %s: %s", view.as_of, e)
    try:
        px = view.adj_close(tickers, view.as_of - dt.timedelta(days=45), fill=False)
        r1 = {}
        for t in tickers:
            a = px[t].dropna().to_numpy() if t in px else np.array([])
            if len(a) >= 22:
                r1[t] = a[-1] / a[-22] - 1
        df["ret_1m"] = pd.Series(r1, dtype=float)
    except Exception as e:  # noqa: BLE001
        log.debug("ret_1m %s: %s", view.as_of, e)
    try:
        v = view.valuation(tickers)
        per = pd.to_numeric(v["per"], errors="coerce")
        df["earn_yield"] = np.where(per > 0, 1.0 / per, np.nan)
        df["roe"] = pd.to_numeric(v["roe_ttm"], errors="coerce").clip(-2, 10)
        df["div_yield"] = pd.to_numeric(v["dividend_yield"], errors="coerce").clip(0, 0.3)
    except Exception as e:  # noqa: BLE001
        log.debug("valuation %s: %s", view.as_of, e)
    return df.astype(float)


def _rank(df: pd.DataFrame) -> pd.DataFrame:
    """날짜 안 순위 (0~1). 자료 없음 → 0.5."""
    return df.rank(pct=True).fillna(0.5)


def _month_ends(view: MarketDataView, months: int) -> list[dt.date]:
    """기준일 이전 거래일 중 월말들 (오래된 순), 마지막은 기준일 직전 월말."""
    start = view.as_of - dt.timedelta(days=31 * (months + 2))
    cal = view.trading_days(start, view.as_of - dt.timedelta(days=1))
    if len(cal) == 0:
        return []
    s = pd.Series(cal, index=cal)
    ends = s.groupby([cal.year, cal.month]).max().tolist()
    return [d.date() for d in ends][-(months + 1):]


def _training_set(view: MarketDataView, tickers: list[str], months: int) -> tuple[pd.DataFrame, pd.Series, int]:
    ends = _month_ends(view, months)
    if len(ends) < 2:
        return pd.DataFrame(columns=list(FEATURES)), pd.Series(dtype=float), 0
    px = view.adj_close(tickers, ends[0] - dt.timedelta(days=7), fill=True)
    X, y, used = [], [], 0
    for t0, t1 in zip(ends[:-1], ends[1:]):
        try:
            p0 = px.loc[:pd.Timestamp(t0)].iloc[-1]
            p1 = px.loc[:pd.Timestamp(t1)].iloc[-1]
        except IndexError:
            continue
        fwd = (p1 / p0 - 1).replace([np.inf, -np.inf], np.nan).dropna()
        if len(fwd) < 5:
            continue
        lo, hi = fwd.quantile(0.025), fwd.quantile(0.975)
        fwd = fwd.clip(lo, hi)
        fwd = fwd - fwd.mean()
        f = _rank(_features(view.md.view(t0), list(fwd.index)))
        X.append(f.loc[fwd.index])
        y.append(fwd)
        used += 1
    if not X:
        return pd.DataFrame(columns=list(FEATURES)), pd.Series(dtype=float), 0
    return pd.concat(X), pd.concat(y), used


def score(view: MarketDataView, tickers: Sequence[str], model: str, cfg: MlConfig | None = None) -> MlResult:
    cfg = cfg or CONFIG
    tickers = list(dict.fromkeys(tickers))
    key = (model, view.as_of, frozenset(tickers), id(view.md))
    if key in _CACHE:
        return _CACHE[key]
    now = _rank(_features(view, tickers))
    X, y, n_months = _training_set(view, tickers, cfg.train_months)
    fallback = len(y) < cfg.min_rows
    if fallback:
        pred = (now["mom_12_1"] - 0.5) * 0.02  # 모델 대신 모멘텀 순위 (눈금만 비슷하게)
        imp = {f: (1.0 if f == "mom_12_1" else 0.0) for f in FEATURES}
    elif model == "ridge":
        from sklearn.linear_model import Ridge

        m = Ridge(alpha=cfg.ridge_alpha).fit(X[list(FEATURES)].to_numpy(), y.to_numpy())
        pred = pd.Series(m.predict(now[list(FEATURES)].to_numpy()), index=now.index)
        coef = np.abs(m.coef_)
        imp = {f: float(c / coef.sum()) if coef.sum() else 0.0 for f, c in zip(FEATURES, coef)}
        imp = {f: imp[f] * (1 if m.coef_[i] >= 0 else -1) for i, f in enumerate(FEATURES)}  # 부호: + 높을수록 좋게 봄
    elif model == "lightgbm":
        import lightgbm as lgb

        m = lgb.LGBMRegressor(**cfg.lgbm_params).fit(X[list(FEATURES)], y.to_numpy())
        pred = pd.Series(m.predict(now[list(FEATURES)]), index=now.index)
        gain = m.booster_.feature_importance(importance_type="gain").astype(float)
        imp = {f: float(g / gain.sum()) if gain.sum() else 0.0 for f, g in zip(FEATURES, gain)}
    else:
        raise ValueError(f"unknown model {model}")
    res = MlResult(model=model, scores=pred.astype(float).rename(METRIC_OF[model]), importance=imp, n_rows=int(len(y)), n_months=n_months,
                   fallback=fallback, as_of=view.as_of)  # fmt: skip
    _CACHE[key] = res
    log.info("ml %s as_of=%s rows=%d months=%d fallback=%s importance=%s", model, view.as_of, res.n_rows, n_months, fallback,
             {k: round(v, 3) for k, v in imp.items()})  # fmt: skip
    return res


def importance_ko(res: MlResult, top: int = 3) -> str:
    """'12개월 모멘텀(+38%) · ROE(+21%) · 60일 변동성(−15%)' — Ridge 는 부호(높을수록 좋게/나쁘게 봄)를 붙인다."""
    items = sorted(res.importance.items(), key=lambda kv: -abs(kv[1]))[:top]
    if res.model == "ridge":
        return " · ".join(f"{FEATURE_KO[k]}({'높을수록 +' if v >= 0 else '낮을수록 +'}{abs(v):.0%})" for k, v in items)
    return " · ".join(f"{FEATURE_KO[k]}({v:.0%})" for k, v in items)
