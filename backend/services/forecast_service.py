"""
Time-series forecasting helpers for predictive analysis chat mode.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

DATE_KEYWORDS = ("date", "time", "month", "year", "week", "day", "period", "timestamp", "created")
VALUE_KEYWORDS = ("sales", "revenue", "amount", "total", "count", "value", "sum", "qty", "quantity")


class ForecastServiceError(Exception):
    """Raised when forecasting cannot be completed with the available data."""


class ForecastService:
    """Compute forecasts and supporting evidence from historical query results."""

    def __init__(self, min_data_points: int = 2):
        self.min_data_points = max(2, min_data_points)

    def compute_forecast(
        self,
        rows: List[Dict[str, Any]],
        *,
        date_column: Optional[str] = None,
        value_column: Optional[str] = None,
        horizon_periods: int = 2,
        period_unit: str = "month",
        metric_label: str = "value",
    ) -> Dict[str, Any]:
        """Build a forecast from tabular historical data."""
        if not rows:
            raise ForecastServiceError("No historical data was returned from the database.")

        frame = pd.DataFrame(rows)
        if frame.empty:
            raise ForecastServiceError("Historical data is empty.")

        resolved_date, resolved_value = self._resolve_columns(
            frame, date_column, value_column
        )
        horizon_periods = max(1, min(int(horizon_periods or 1), 24))
        period_unit = self._normalize_period_unit(period_unit)

        series = self._prepare_series(frame, resolved_date, resolved_value, period_unit)
        if len(series) < self.min_data_points:
            raise ForecastServiceError(
                f"Not enough historical data to run trend analysis. "
                f"Found {len(series)} period(s) but at least {self.min_data_points} are required. "
                "Try widening the date range or using a coarser time bucket."
            )

        forecast_points, evidence = self._project_series(
            series,
            horizon_periods=horizon_periods,
            period_unit=period_unit,
            metric_label=metric_label,
            date_column=resolved_date,
            value_column=resolved_value,
        )

        historical_points = [
            {
                "period": idx.strftime("%Y-%m-%d"),
                "value": round(float(value), 4),
                "series": "historical",
            }
            for idx, value in series.items()
        ]

        return {
            "metric_label": metric_label,
            "date_column": resolved_date,
            "value_column": resolved_value,
            "period_unit": period_unit,
            "horizon_periods": horizon_periods,
            "historical": historical_points,
            "forecast": forecast_points,
            "evidence": evidence,
            "chart_data": historical_points + forecast_points,
        }

    def _resolve_columns(
        self,
        frame: pd.DataFrame,
        date_column: Optional[str],
        value_column: Optional[str],
    ) -> Tuple[str, str]:
        columns = list(frame.columns)
        if not columns:
            raise ForecastServiceError("Query results do not contain any columns.")

        resolved_date = date_column if date_column in columns else None
        resolved_value = value_column if value_column in columns else None

        if not resolved_date:
            resolved_date = self._find_column(columns, DATE_KEYWORDS, prefer_datetime=True, frame=frame)
        if not resolved_value:
            resolved_value = self._find_column(
                columns,
                VALUE_KEYWORDS,
                prefer_numeric=True,
                frame=frame,
                exclude={resolved_date},
            )

        if not resolved_date or not resolved_value:
            raise ForecastServiceError(
                "Could not identify date and value columns in the query results. "
                "Ensure the SQL returns a time bucket column and a numeric metric column."
            )
        if resolved_date == resolved_value:
            raise ForecastServiceError(
                "Date and value columns must be different fields in the query results."
            )
        return resolved_date, resolved_value

    def _find_column(
        self,
        columns: List[str],
        keywords: Tuple[str, ...],
        *,
        prefer_datetime: bool = False,
        prefer_numeric: bool = False,
        frame: Optional[pd.DataFrame] = None,
        exclude: Optional[set[str]] = None,
    ) -> Optional[str]:
        exclude = exclude or set()
        candidates = [column for column in columns if column not in exclude]

        for keyword in keywords:
            for column in candidates:
                if keyword in column.lower():
                    return column

        if frame is not None and prefer_datetime:
            for column in candidates:
                parsed = pd.to_datetime(frame[column], errors="coerce")
                if parsed.notna().sum() >= max(1, len(frame) // 2):
                    return column

        if frame is not None and prefer_numeric:
            for column in candidates:
                numeric = pd.to_numeric(frame[column], errors="coerce")
                if numeric.notna().sum() >= max(1, len(frame) // 2):
                    return column

        return candidates[0] if candidates else None

    def _prepare_series(
        self,
        frame: pd.DataFrame,
        date_column: str,
        value_column: str,
        period_unit: str,
    ) -> pd.Series:
        working = frame[[date_column, value_column]].copy()
        working[date_column] = pd.to_datetime(working[date_column], errors="coerce")
        working[value_column] = pd.to_numeric(working[value_column], errors="coerce")
        working = working.dropna()
        if working.empty:
            raise ForecastServiceError(
                "Historical rows could not be parsed into valid dates and numeric values."
            )

        freq = self._pandas_frequency(period_unit)
        working = working.sort_values(date_column)
        working = working.set_index(date_column)
        aggregated = working[value_column].resample(freq).sum()
        aggregated = aggregated.dropna()
        if aggregated.empty:
            raise ForecastServiceError("No usable time buckets were produced from the historical data.")
        return aggregated

    def _project_series(
        self,
        series: pd.Series,
        *,
        horizon_periods: int,
        period_unit: str,
        metric_label: str,
        date_column: str,
        value_column: str,
    ) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
        values = series.astype(float).values
        time_index = np.arange(len(values), dtype=float)

        slope, intercept = np.polyfit(time_index, values, 1)
        predictions = slope * time_index + intercept
        ss_res = float(np.sum((values - predictions) ** 2))
        ss_tot = float(np.sum((values - np.mean(values)) ** 2))
        r_squared = 1.0 - (ss_res / ss_tot) if ss_tot else 0.0

        freq = self._pandas_frequency(period_unit)
        last_period = series.index[-1]
        future_index = pd.date_range(
            start=last_period,
            periods=horizon_periods + 1,
            freq=freq,
        )[1:]

        forecast_values: List[Dict[str, Any]] = []
        residual_std = float(np.std(values - predictions)) if len(values) > 1 else 0.0
        for offset, period in enumerate(future_index, start=1):
            projected = float(slope * (len(values) - 1 + offset) + intercept)
            lower = projected - residual_std
            upper = projected + residual_std
            forecast_values.append(
                {
                    "period": period.strftime("%Y-%m-%d"),
                    "value": round(projected, 4),
                    "lower_bound": round(lower, 4),
                    "upper_bound": round(upper, 4),
                    "series": "forecast",
                }
            )

        historical_mean = float(np.mean(values))
        historical_std = float(np.std(values))
        first_value = float(values[0])
        last_value = float(values[-1])
        overall_growth_pct = (
            ((last_value - first_value) / abs(first_value)) * 100 if first_value else 0.0
        )

        recent_window = min(3, len(values))
        prior_window = min(3, max(0, len(values) - recent_window))
        recent_avg = float(np.mean(values[-recent_window:])) if recent_window else last_value
        prior_avg = (
            float(np.mean(values[-(recent_window + prior_window) : -recent_window]))
            if prior_window
            else recent_avg
        )
        recent_growth_pct = (
            ((recent_avg - prior_avg) / abs(prior_avg)) * 100 if prior_avg else 0.0
        )

        trend_direction = "increasing" if slope > 0 else "decreasing" if slope < 0 else "flat"
        projected_end = forecast_values[-1]["value"] if forecast_values else last_value
        projected_change_pct = (
            ((projected_end - last_value) / abs(last_value)) * 100 if last_value else 0.0
        )
        trend_analysis_summary = self._build_trend_analysis_summary(
            values=values,
            series=series,
            slope=float(slope),
            intercept=float(intercept),
            period_unit=period_unit,
            metric_label=metric_label,
            horizon_periods=horizon_periods,
            forecast_values=forecast_values,
            trend_direction=trend_direction,
            residual_std=residual_std,
            r_squared=float(r_squared),
        )

        evidence = {
            "metric_label": metric_label,
            "date_column": date_column,
            "value_column": value_column,
            "data_points": len(values),
            "min_required": self.min_data_points,
            "threshold_met": len(values) >= self.min_data_points,
            "date_range": {
                "start": series.index[0].strftime("%Y-%m-%d"),
                "end": series.index[-1].strftime("%Y-%m-%d"),
            },
            "historical_mean": round(historical_mean, 4),
            "historical_std": round(historical_std, 4),
            "first_value": round(first_value, 4),
            "latest_value": round(last_value, 4),
            "trend_direction": trend_direction,
            "trend_slope_per_period": round(float(slope), 4),
            "trend_intercept": round(float(intercept), 4),
            "overall_growth_pct": round(overall_growth_pct, 2),
            "recent_growth_pct": round(recent_growth_pct, 2),
            "projected_change_pct": round(projected_change_pct, 2),
            "r_squared": round(float(r_squared), 4),
            "method": "linear_trend_analysis",
            "trend_analysis_summary": trend_analysis_summary,
            "generated_at": datetime.utcnow().isoformat() + "Z",
        }
        return forecast_values, evidence

    def _build_trend_analysis_summary(
        self,
        *,
        values: np.ndarray,
        series: pd.Series,
        slope: float,
        intercept: float,
        period_unit: str,
        metric_label: str,
        horizon_periods: int,
        forecast_values: List[Dict[str, Any]],
        trend_direction: str,
        residual_std: float,
        r_squared: float,
    ) -> str:
        """Explain how the forecast was produced using trend analysis."""
        period_label = {
            "day": "day",
            "week": "week",
            "month": "month",
            "quarter": "quarter",
            "year": "year",
        }.get(period_unit, "period")

        historical_lines = [
            f"  - {index.strftime('%Y-%m-%d')}: {float(value):,.2f}"
            for index, value in series.items()
        ]
        forecast_lines = [
            f"  - {point['period']}: {float(point['value']):,.2f} "
            f"(range {float(point['lower_bound']):,.2f} to {float(point['upper_bound']):,.2f})"
            for point in forecast_values
        ]

        data_point_note = (
            "Because only two historical periods are available, the trend line is fitted "
            "directly through both observations. This gives a clear direction but limited "
            "confidence compared with longer histories."
            if len(values) == 2
            else (
                f"Using {len(values)} historical {period_label}s provides enough points to estimate "
                "a stable trend rather than reacting to a single spike."
            )
        )

        return (
            "Method\n"
            "Linear trend analysis on historical data from your database.\n\n"
            "Historical data\n"
            f"{len(values)} {period_label}(s) of {metric_label} "
            f"from {series.index[0].strftime('%Y-%m-%d')} to {series.index[-1].strftime('%Y-%m-%d')}.\n"
            + "\n".join(historical_lines)
            + "\n\nTrend\n"
            f"Direction: {trend_direction}\n"
            f"Change per {period_label}: {slope:+,.2f}\n"
            f"Formula: value = {intercept:,.2f} + ({slope:,.2f} × period)\n"
            f"Fit score (R²): {r_squared:.2f}\n"
            f"{data_point_note}\n\n"
            "Projected values\n"
            + "\n".join(forecast_lines)
            + "\n\nUncertainty\n"
            f"Each projection includes a range of ±{residual_std:,.2f} based on past variation "
            "from the trend line.\n\n"
            "Assumption\n"
            f"The recent {trend_direction} pattern is assumed to continue in a straight line. "
            "Seasonality and sudden changes are not modeled separately."
        )

    @staticmethod
    def build_forecast_answer(forecast_payload: Dict[str, Any]) -> str:
        """Build a single-line forecast takeaway (values are shown separately in the UI)."""
        evidence = forecast_payload.get("evidence") or {}
        forecast = forecast_payload.get("forecast") or []
        metric_label = evidence.get("metric_label") or forecast_payload.get("metric_label") or "Value"

        if not forecast:
            return "Not enough data to produce a forecast."

        trend = evidence.get("trend_direction", "flat")
        change = abs(float(evidence.get("projected_change_pct", 0)))
        horizon = len(forecast)
        period_unit = forecast_payload.get("period_unit", "month")
        period_label = {
            "day": "day",
            "week": "week",
            "month": "month",
            "quarter": "quarter",
            "year": "year",
        }.get(period_unit, "period")
        horizon_label = f"{horizon} {period_label}{'' if horizon == 1 else 's'}"

        if trend == "flat":
            return f"{metric_label} is expected to stay steady over the next {horizon_label}."

        direction = "rise" if trend == "increasing" else "fall"
        return (
            f"{metric_label} is projected to {direction} ~{change:.1f}% over the next "
            f"{horizon_label} based on the current trend."
        )

    @staticmethod
    def _normalize_period_unit(period_unit: str) -> str:
        normalized = (period_unit or "month").strip().lower()
        aliases = {
            "daily": "day",
            "weekly": "week",
            "monthly": "month",
            "quarterly": "quarter",
            "yearly": "year",
            "annual": "year",
            "months": "month",
            "weeks": "week",
            "days": "day",
            "years": "year",
        }
        return aliases.get(normalized, normalized)

    @staticmethod
    def _pandas_frequency(period_unit: str) -> str:
        mapping = {
            "day": "D",
            "week": "W-MON",
            "month": "MS",
            "quarter": "QS",
            "year": "YS",
        }
        return mapping.get(period_unit, "MS")

    @staticmethod
    def infer_horizon_from_text(user_input: str) -> Tuple[int, str]:
        """Infer forecast horizon and period unit from natural language."""
        text = user_input.lower()
        unit = "month"
        if re.search(r"\b(day|daily)\b", text):
            unit = "day"
        elif re.search(r"\b(week|weekly)\b", text):
            unit = "week"
        elif re.search(r"\b(quarter|quarterly)\b", text):
            unit = "quarter"
        elif re.search(r"\b(year|annual|yearly)\b", text):
            unit = "year"

        match = re.search(
            r"\b(?:next|for|over|in)\s+(\d+)\s+(day|days|week|weeks|month|months|quarter|quarters|year|years)\b",
            text,
        )
        if match:
            count = int(match.group(1))
            unit_token = match.group(2)
            if unit_token.startswith("day"):
                unit = "day"
            elif unit_token.startswith("week"):
                unit = "week"
            elif unit_token.startswith("quarter"):
                unit = "quarter"
            elif unit_token.startswith("year"):
                unit = "year"
            else:
                unit = "month"
            return count, unit

        word_map = {
            "one": 1,
            "two": 2,
            "three": 3,
            "four": 4,
            "five": 5,
            "six": 6,
        }
        for word, count in word_map.items():
            if re.search(rf"\b{word}\s+(day|days|week|weeks|month|months|quarter|quarters|year|years)\b", text):
                return count, unit

        if re.search(r"\bnext\s+(month|week|quarter|year)\b", text):
            return 1, unit

        return 2, unit
