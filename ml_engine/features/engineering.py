"""
Feature engineering pipeline.

This v2 emphasizes:
  - Relative strength versus the market / sector, not just absolute moves.
  - Higher-signal fundamentals already available in the data fetcher.
  - Cleaner target construction by dropping near-zero relative outcomes.
  - No look-ahead: every row uses only information available as of date T.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Optional

import numpy as np
import pandas as pd
from scipy.stats import median_abs_deviation

from ..config import (
    BETA_WINDOW,
    MOMENTUM_WINDOWS,
    RISK_VOL_WINDOW,
    ROBUST_ZSCORE_CLIP,
    VOLUME_LONG_WIN,
    VOLUME_SHORT_WIN,
)
from ..data.fetcher import Fundamentals, PriceData

log = logging.getLogger(__name__)


ALL_FEATURES: list[str] = [
    "mom_1m", "mom_3m", "mom_6m", "mom_12_1",
    "rel_strength_1m", "rel_strength_3m", "rel_strength_6m",
    "dist_52w_high", "trend_accel",
    "earnings_yield", "book_to_market", "fcf_yield", "sales_yield",
    "roe", "debt_to_equity", "operating_margin", "profit_margin",
    "revenue_growth", "earnings_growth",
    "vol_60d", "downside_vol_60d", "max_drawdown_1y", "beta",
    "abnormal_volume", "earnings_gap_1d",
    "spy_trend", "market_vol",
]


@dataclass
class FeatureRow:
    mom_1m: float = np.nan
    mom_3m: float = np.nan
    mom_6m: float = np.nan
    mom_12_1: float = np.nan
    rel_strength_1m: float = np.nan
    rel_strength_3m: float = np.nan
    rel_strength_6m: float = np.nan
    dist_52w_high: float = np.nan
    trend_accel: float = np.nan
    earnings_yield: float = np.nan
    book_to_market: float = np.nan
    fcf_yield: float = np.nan
    sales_yield: float = np.nan
    roe: float = np.nan
    debt_to_equity: float = np.nan
    operating_margin: float = np.nan
    profit_margin: float = np.nan
    revenue_growth: float = np.nan
    earnings_growth: float = np.nan
    vol_60d: float = np.nan
    downside_vol_60d: float = np.nan
    max_drawdown_1y: float = np.nan
    beta: float = np.nan
    abnormal_volume: float = np.nan
    earnings_gap_1d: float = np.nan
    spy_trend: float = np.nan
    market_vol: float = np.nan
    ticker: str = ""
    date: str = ""
    completeness: float = 0.0

    def to_array(self) -> np.ndarray:
        return np.array([getattr(self, f) for f in ALL_FEATURES], dtype=np.float64)

    def to_dict(self) -> dict:
        return {f: getattr(self, f) for f in ALL_FEATURES}


def robust_zscore(series: pd.Series, clip: float = ROBUST_ZSCORE_CLIP) -> pd.Series:
    med = series.median()
    mad = float(median_abs_deviation(series.dropna(), scale=1.4826))
    if mad < 1e-12:
        return pd.Series(0.0, index=series.index)
    z = (series - med) / mad
    return z.clip(-clip, clip)


def normalize_feature_matrix(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    for col in ALL_FEATURES:
        if col in out.columns:
            out[col] = robust_zscore(out[col])
        else:
            out[col] = 0.0
    return out


def _pct_change_over(series: pd.Series, lookback: int) -> Optional[float]:
    if len(series) <= lookback:
        return np.nan
    start = float(series.iloc[-lookback - 1])
    end = float(series.iloc[-1])
    if start <= 0:
        return np.nan
    return float(end / start - 1.0)


def _momentum(prices: pd.Series) -> dict[str, Optional[float]]:
    n = len(prices)
    mom_12_1 = np.nan
    if n > MOMENTUM_WINDOWS["mom_12_1"][0]:
        p_252 = float(prices.iloc[-MOMENTUM_WINDOWS["mom_12_1"][0] - 1])
        p_21 = float(prices.iloc[-MOMENTUM_WINDOWS["mom_12_1"][1] - 1])
        if p_252 > 0:
            mom_12_1 = float(p_21 / p_252 - 1.0)
    return {
        "mom_1m": _pct_change_over(prices, MOMENTUM_WINDOWS["mom_1m"]),
        "mom_3m": _pct_change_over(prices, MOMENTUM_WINDOWS["mom_3m"]),
        "mom_6m": _pct_change_over(prices, MOMENTUM_WINDOWS["mom_6m"]),
        "mom_12_1": mom_12_1,
    }


def _relative_strength_features(
    prices: pd.Series,
    benchmark_prices: pd.Series,
    sector_prices: Optional[pd.Series],
) -> dict[str, Optional[float]]:
    base = sector_prices if sector_prices is not None and len(sector_prices) >= 127 else benchmark_prices
    out: dict[str, Optional[float]] = {}
    for label, lookback in (("rel_strength_1m", 21), ("rel_strength_3m", 63), ("rel_strength_6m", 126)):
        stock_ret = _pct_change_over(prices, lookback)
        base_ret = _pct_change_over(base, lookback)
        if stock_ret is None or base_ret is None or np.isnan(stock_ret) or np.isnan(base_ret):
            out[label] = np.nan
        else:
            out[label] = float(stock_ret - base_ret)
    return out


def _price_structure_features(prices: pd.Series, returns: pd.Series) -> dict[str, Optional[float]]:
    dist_52w_high = np.nan
    if len(prices) >= 63:
        trailing = prices.iloc[-252:] if len(prices) >= 252 else prices
        peak = float(trailing.max()) if not trailing.empty else np.nan
        last_price = float(prices.iloc[-1]) if len(prices) else np.nan
        if peak and peak > 0 and last_price == last_price:
            dist_52w_high = float(last_price / peak - 1.0)

    downside_vol = np.nan
    if len(returns) >= RISK_VOL_WINDOW:
        tail = returns.iloc[-RISK_VOL_WINDOW:]
        downside = tail[tail < 0]
        if len(downside) >= 5:
            downside_vol = float(downside.std() * np.sqrt(252))

    mom_1m = _pct_change_over(prices, MOMENTUM_WINDOWS["mom_1m"])
    mom_3m = _pct_change_over(prices, MOMENTUM_WINDOWS["mom_3m"])
    trend_accel = np.nan
    if mom_1m == mom_1m and mom_3m == mom_3m:
        trend_accel = float(mom_1m - (mom_3m / 3.0))

    return {
        "dist_52w_high": dist_52w_high,
        "downside_vol_60d": downside_vol,
        "trend_accel": trend_accel,
    }


def _risk_features(
    prices: pd.Series,
    returns: pd.Series,
    benchmark_returns: pd.Series,
) -> dict[str, Optional[float]]:
    n = len(returns)

    vol_60d = np.nan
    if n >= RISK_VOL_WINDOW:
        vol_60d = float(returns.iloc[-RISK_VOL_WINDOW:].std() * np.sqrt(252))

    max_dd = np.nan
    trailing = prices.iloc[-252:] if len(prices) >= 252 else prices
    if len(trailing) > 1:
        roll_max = trailing.cummax()
        dd_series = trailing / roll_max - 1.0
        max_dd = float(dd_series.min())

    beta = np.nan
    if n >= BETA_WINDOW:
        stock_ret = returns.iloc[-BETA_WINDOW:]
        bench_idx = benchmark_returns.index.intersection(stock_ret.index)
        if len(bench_idx) >= 30:
            sr = stock_ret.reindex(bench_idx).dropna()
            br = benchmark_returns.reindex(bench_idx).dropna()
            common = sr.index.intersection(br.index)
            if len(common) >= 30:
                sr_c = sr.reindex(common)
                br_c = br.reindex(common)
                var_bench = br_c.var()
                if var_bench > 1e-10:
                    beta = float(np.cov(sr_c, br_c)[0, 1] / var_bench)

    return {
        "vol_60d": vol_60d,
        "max_drawdown_1y": max_dd,
        "beta": beta,
    }


def _flow_features(volume: pd.Series, fund: Fundamentals) -> dict[str, Optional[float]]:
    abnormal = np.nan
    if len(volume) >= VOLUME_LONG_WIN:
        recent = volume.iloc[-VOLUME_SHORT_WIN:].mean()
        base = volume.iloc[-VOLUME_LONG_WIN:].mean()
        if base > 0:
            abnormal = float(recent / base)
    return {
        "abnormal_volume": abnormal,
        "earnings_gap_1d": 0.0 if fund.earnings_gap_1d is None or np.isnan(fund.earnings_gap_1d) else fund.earnings_gap_1d,
    }


def _value_features(fund: Fundamentals, prices: pd.Series) -> dict[str, Optional[float]]:
    last_price = float(prices.iloc[-1]) if len(prices) else np.nan

    earnings_yield = np.nan
    if fund.eps_trailing and last_price and last_price > 0:
        earnings_yield = float(fund.eps_trailing / last_price)
    elif fund.trailing_pe and fund.trailing_pe > 0:
        earnings_yield = float(1.0 / fund.trailing_pe)

    book_to_market = np.nan
    if fund.book_value and last_price and last_price > 0:
        book_to_market = float(fund.book_value / last_price)
    elif fund.price_to_book and fund.price_to_book > 0:
        book_to_market = float(1.0 / fund.price_to_book)

    fcf_yield = np.nan
    if fund.free_cashflow and fund.market_cap and fund.market_cap > 0:
        fcf_yield = float(fund.free_cashflow / fund.market_cap)

    sales_yield = np.nan
    if fund.price_to_sales and fund.price_to_sales > 0:
        sales_yield = float(1.0 / fund.price_to_sales)

    return {
        "earnings_yield": earnings_yield,
        "book_to_market": book_to_market,
        "fcf_yield": fcf_yield,
        "sales_yield": sales_yield,
    }


def _quality_features(fund: Fundamentals) -> dict[str, Optional[float]]:
    dte = fund.debt_to_equity
    if dte is not None and abs(dte) > 20:
        dte = dte / 100.0

    return {
        "roe": fund.roe,
        "debt_to_equity": dte,
        "operating_margin": fund.operating_margin,
        "profit_margin": fund.profit_margin,
        "revenue_growth": fund.revenue_growth,
        "earnings_growth": fund.earnings_growth,
    }


def _macro_features(benchmark_prices: pd.Series) -> dict[str, Optional[float]]:
    spy_trend = np.nan
    market_vol = np.nan

    if len(benchmark_prices) >= 200:
        sma50 = float(benchmark_prices.iloc[-50:].mean())
        sma200 = float(benchmark_prices.iloc[-200:].mean())
        if sma200 > 0:
            spy_trend = float(sma50 / sma200 - 1.0)

    bench_ret = benchmark_prices.pct_change().dropna()
    if len(bench_ret) >= 20:
        market_vol = float(bench_ret.iloc[-20:].std() * np.sqrt(252))

    return {"spy_trend": spy_trend, "market_vol": market_vol}


def _coalesce_numeric(*values: Optional[float]) -> Optional[float]:
    for value in values:
        if value is None:
            continue
        try:
            numeric = float(value)
        except (TypeError, ValueError):
            continue
        if not np.isnan(numeric):
            return numeric
    return None


def _fundamentals_as_of(
    fundamentals: Fundamentals,
    as_of_date: pd.Timestamp,
    price_at_date: Optional[float] = None,
) -> Fundamentals:
    history = fundamentals.history
    if history is None or history.empty:
        return fundamentals

    eligible = history[history["available_date"] <= as_of_date]
    if eligible.empty:
        return Fundamentals(
            ticker=fundamentals.ticker,
            sector=fundamentals.sector,
            industry=fundamentals.industry,
            quote_type=fundamentals.quote_type,
            earnings_gap_history=fundamentals.earnings_gap_history,
        )

    snap = eligible.iloc[-1]
    shares_outstanding = _coalesce_numeric(snap.get("shares_outstanding"), fundamentals.shares_outstanding)
    market_cap = _coalesce_numeric(snap.get("market_cap"), fundamentals.market_cap)
    if market_cap is None and price_at_date is not None and shares_outstanding is not None and shares_outstanding > 0:
        market_cap = float(price_at_date * shares_outstanding)

    return Fundamentals(
        ticker=fundamentals.ticker,
        sector=fundamentals.sector,
        industry=fundamentals.industry,
        quote_type=fundamentals.quote_type,
        trailing_pe=_coalesce_numeric(snap.get("trailing_pe"), fundamentals.trailing_pe),
        forward_pe=fundamentals.forward_pe,
        peg_ratio=fundamentals.peg_ratio,
        price_to_book=_coalesce_numeric(snap.get("price_to_book"), fundamentals.price_to_book),
        price_to_sales=_coalesce_numeric(snap.get("price_to_sales"), fundamentals.price_to_sales),
        roe=_coalesce_numeric(snap.get("roe"), fundamentals.roe),
        debt_to_equity=_coalesce_numeric(snap.get("debt_to_equity"), fundamentals.debt_to_equity),
        operating_margin=_coalesce_numeric(snap.get("operating_margin"), fundamentals.operating_margin),
        profit_margin=_coalesce_numeric(snap.get("profit_margin"), fundamentals.profit_margin),
        revenue_growth=_coalesce_numeric(snap.get("revenue_growth"), fundamentals.revenue_growth),
        earnings_growth=_coalesce_numeric(snap.get("earnings_growth"), fundamentals.earnings_growth),
        free_cashflow=_coalesce_numeric(snap.get("free_cashflow"), fundamentals.free_cashflow),
        market_cap=market_cap,
        shares_outstanding=shares_outstanding,
        eps_trailing=_coalesce_numeric(snap.get("eps_trailing"), fundamentals.eps_trailing),
        book_value=_coalesce_numeric(snap.get("book_value"), fundamentals.book_value),
        earnings_gap_1d=_earnings_gap_as_of(fundamentals, as_of_date),
        history=fundamentals.history,
        earnings_gap_history=fundamentals.earnings_gap_history,
        ok=True,
    )


def _earnings_gap_as_of(
    fundamentals: Fundamentals,
    as_of_date: pd.Timestamp,
    max_age_days: int = 120,
) -> Optional[float]:
    history = fundamentals.earnings_gap_history
    if history is None or history.empty:
        return _coalesce_numeric(fundamentals.earnings_gap_1d, 0.0)

    eligible = history[history.index <= as_of_date]
    if eligible.empty:
        return 0.0

    last_date = eligible.index[-1]
    if (as_of_date - last_date).days > max_age_days:
        return 0.0
    return _coalesce_numeric(eligible.iloc[-1], 0.0)


class FeatureEngineer:
    def compute_current(
        self,
        ticker: str,
        price_data: PriceData,
        fundamentals: Fundamentals,
        benchmark_data: PriceData,
        sector_data: Optional[PriceData] = None,
    ) -> FeatureRow:
        if not price_data.ok or len(price_data.prices) < 63:
            log.warning("Insufficient price data for %s", ticker)
            return FeatureRow(ticker=ticker)

        sector_prices = sector_data.prices if sector_data is not None and sector_data.ok else benchmark_data.prices
        mom = _momentum(price_data.prices)
        rel = _relative_strength_features(price_data.prices, benchmark_data.prices, sector_prices)
        structure = _price_structure_features(price_data.prices, price_data.returns)
        risk = _risk_features(price_data.prices, price_data.returns, benchmark_data.returns)
        flow = _flow_features(price_data.volume, fundamentals)
        value = _value_features(fundamentals, price_data.prices)
        qual = _quality_features(fundamentals)
        macro = _macro_features(benchmark_data.prices)

        all_vals = {**mom, **rel, **structure, **risk, **flow, **value, **qual, **macro}
        non_nan = sum(1 for v in all_vals.values() if v is not None and not np.isnan(v))
        completeness = non_nan / len(ALL_FEATURES)

        row = FeatureRow(ticker=ticker, completeness=completeness)
        for feat, val in all_vals.items():
            if hasattr(row, feat):
                setattr(row, feat, float(val) if val is not None else np.nan)
        return row

    def build_training_matrix(
        self,
        price_data: PriceData,
        fundamentals: Fundamentals,
        benchmark_data: PriceData,
        horizon: int,
        sector_data: Optional[PriceData] = None,
        target_buffer: float = 0.0,
    ) -> pd.DataFrame:
        prices = price_data.prices
        volume = price_data.volume
        returns = price_data.returns
        bench_p = benchmark_data.prices
        bench_r = benchmark_data.returns
        sector_p = sector_data.prices if sector_data is not None and sector_data.ok else bench_p

        n_rows = len(prices)
        min_idx = 252
        if fundamentals.history is not None and not fundamentals.history.empty:
            first_available_date = pd.Timestamp(fundamentals.history["available_date"].min())
            first_available_idx = int(prices.index.searchsorted(first_available_date))
            min_idx = max(min_idx, first_available_idx)
        max_idx = n_rows - horizon - 1
        if max_idx < min_idx + 50:
            return pd.DataFrame()

        rows = []
        for i in range(min_idx, max_idx, 5):
            as_of_date = pd.Timestamp(prices.index[i]).tz_localize(None) if getattr(prices.index[i], "tzinfo", None) else pd.Timestamp(prices.index[i])
            t_prices = prices.iloc[: i + 1]
            t_volume = volume.iloc[: i + 1]
            t_returns = returns.iloc[:i]
            bench_sub = bench_p.iloc[: i + 1]
            bench_r_sub = bench_r.reindex(t_returns.index)
            sector_sub = sector_p.iloc[: i + 1] if len(sector_p) >= i + 1 else bench_sub
            as_of_fundamentals = _fundamentals_as_of(fundamentals, as_of_date, float(prices.iloc[i]))

            mom = _momentum(t_prices)
            rel = _relative_strength_features(t_prices, bench_sub, sector_sub)
            structure = _price_structure_features(t_prices, t_returns)
            risk = _risk_features(t_prices, t_returns, bench_r_sub)
            flow = _flow_features(t_volume, as_of_fundamentals)
            value = _value_features(as_of_fundamentals, t_prices)
            qual = _quality_features(as_of_fundamentals)
            macro = _macro_features(bench_sub)

            all_f = {**mom, **rel, **structure, **risk, **flow, **value, **qual, **macro}

            p0 = float(prices.iloc[i])
            p_fwd = float(prices.iloc[i + horizon])
            stock_ret = (p_fwd / p0 - 1.0) if p0 > 0 else np.nan

            bench_aligned = bench_p.reindex(prices.index)
            b0 = float(bench_aligned.iloc[i]) if i < len(bench_aligned) else np.nan
            b_fwd = float(bench_aligned.iloc[i + horizon]) if (i + horizon) < len(bench_aligned) else np.nan
            bench_ret = (b_fwd / b0 - 1.0) if (b0 is not None and b0 > 0 and b_fwd is not None) else np.nan

            sector_aligned = sector_p.reindex(prices.index)
            s0 = float(sector_aligned.iloc[i]) if i < len(sector_aligned) else np.nan
            s_fwd = float(sector_aligned.iloc[i + horizon]) if (i + horizon) < len(sector_aligned) else np.nan
            sector_ret = (s_fwd / s0 - 1.0) if (s0 is not None and s0 > 0 and s_fwd is not None) else np.nan

            if np.isnan(stock_ret) or np.isnan(bench_ret):
                continue

            excess_ret = stock_ret - bench_ret
            if abs(excess_ret) < target_buffer:
                continue

            target = int(excess_ret > 0)
            conviction = 1.0 + min(3.0, abs(excess_ret) / max(target_buffer, 1e-4))

            row = {f: all_f.get(f, np.nan) for f in ALL_FEATURES}
            row["target"] = target
            row["date"] = prices.index[i]
            row["ticker"] = price_data.ticker
            row["return_fwd"] = stock_ret
            row["benchmark_return_fwd"] = bench_ret
            row["sector_return_fwd"] = sector_ret
            row["excess_return_fwd"] = excess_ret
            row["sample_weight"] = conviction
            rows.append(row)

        if not rows:
            return pd.DataFrame()
        return pd.DataFrame(rows)
