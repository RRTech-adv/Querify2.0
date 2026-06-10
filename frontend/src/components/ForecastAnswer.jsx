import { motion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Code2,
  LineChart,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import ForecastChart from "./ForecastChart";

function formatForecastValue(value) {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatPeriodLabel(period) {
  if (!period) return "Period";
  const parsed = new Date(period);
  if (Number.isNaN(parsed.getTime())) return period;
  return parsed.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function getTrendMeta(direction) {
  if (direction === "increasing") {
    return {
      label: "Uptrend",
      icon: ArrowUpRight,
      badgeClass: "bg-emerald-100 text-emerald-700 ring-emerald-200",
      cardClass: "from-emerald-50 to-white border-emerald-100",
      accent: "text-emerald-600",
    };
  }
  if (direction === "decreasing") {
    return {
      label: "Downtrend",
      icon: ArrowDownRight,
      badgeClass: "bg-rose-100 text-rose-700 ring-rose-200",
      cardClass: "from-rose-50 to-white border-rose-100",
      accent: "text-rose-600",
    };
  }
  return {
    label: "Stable",
    icon: ArrowRight,
    badgeClass: "bg-slate-100 text-slate-700 ring-slate-200",
    cardClass: "from-slate-50 to-white border-slate-200",
    accent: "text-slate-600",
  };
}

export default function ForecastAnswer({ item }) {
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const forecastPayload = item.forecast_payload || item;
  const forecastPoints = Array.isArray(forecastPayload.forecast) ? forecastPayload.forecast : [];
  const evidence = forecastPayload.evidence || item.evidence;
  const chartData = Array.isArray(forecastPayload.chart_data)
    ? forecastPayload.chart_data
    : [
        ...(Array.isArray(forecastPayload.historical) ? forecastPayload.historical : []),
        ...forecastPoints,
      ];
  const trend = getTrendMeta(evidence?.trend_direction);
  const TrendIcon = trend.icon;
  const metricLabel = evidence?.metric_label || "Forecast";

  return (
    <div className="grid gap-5">
      <div className="relative overflow-hidden rounded-[28px] border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-emerald-50 p-5">
        <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-indigo-200/30 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-10 left-8 h-28 w-28 rounded-full bg-emerald-200/30 blur-2xl" />

        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-indigo-700 ring-1 ring-indigo-100">
              <Sparkles className="h-3.5 w-3.5" />
              Prediction
            </div>
            <h3 className="mt-3 text-2xl font-semibold text-slate-900">{metricLabel}</h3>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              {item.explanation || "Forecast generated from your database trend."}
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${trend.badgeClass}`}
          >
            <TrendIcon className="h-4 w-4" />
            {trend.label}
          </span>
        </div>

        {forecastPoints.length > 0 ? (
          <motion.div
            initial="hidden"
            animate="show"
            variants={{
              hidden: {},
              show: { transition: { staggerChildren: 0.08 } },
            }}
            className="relative mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            {forecastPoints.map((point, index) => (
              <motion.div
                key={`${point.period}-${point.value}`}
                variants={{
                  hidden: { opacity: 0, y: 12 },
                  show: { opacity: 1, y: 0 },
                }}
                whileHover={{ y: -4, scale: 1.01 }}
                className={`rounded-2xl border bg-gradient-to-br p-4 shadow-sm transition-shadow hover:shadow-md ${trend.cardClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    {formatPeriodLabel(point.period)}
                  </p>
                  <span className={`text-xs font-medium ${trend.accent}`}>#{index + 1}</span>
                </div>
                <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
                  {formatForecastValue(point.value)}
                </p>
                {point.lower_bound != null && point.upper_bound != null ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Likely range {formatForecastValue(point.lower_bound)} –{" "}
                    {formatForecastValue(point.upper_bound)}
                  </p>
                ) : null}
              </motion.div>
            ))}
          </motion.div>
        ) : (
          <p className="relative mt-4 text-sm text-slate-500">No predicted values available.</p>
        )}
      </div>

      <button
        type="button"
        onClick={() => setAnalysisOpen((current) => !current)}
        className="inline-flex items-center gap-2 self-start rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-slate-300/40 transition hover:bg-indigo-600"
      >
        <LineChart className="h-4 w-4" />
        {analysisOpen ? "Hide Analysis" : "View Analysis"}
        <ChevronDown
          className={`h-4 w-4 transition-transform ${analysisOpen ? "rotate-180" : ""}`}
        />
      </button>

      {analysisOpen ? (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="grid gap-5 rounded-[28px] border border-slate-200 bg-slate-50/80 p-5"
        >
          {evidence?.trend_analysis_summary ? (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                How we calculated this
              </p>
              <div className="rounded-2xl border border-white bg-white px-4 py-4 shadow-sm">
                <p className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">
                  {evidence.trend_analysis_summary}
                </p>
              </div>
            </div>
          ) : null}

          {evidence ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["History", `${evidence.data_points} periods`],
                ["Trend", evidence.trend_direction],
                ["Latest", formatForecastValue(evidence.latest_value)],
                ["Change", `${evidence.projected_change_pct}%`],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-2xl border border-white bg-white px-4 py-3 shadow-sm"
                >
                  <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                    {label}
                  </p>
                  <p className="mt-1 text-sm font-semibold capitalize text-slate-800">{value}</p>
                </div>
              ))}
            </div>
          ) : null}

          {chartData.length > 0 ? (
            <ForecastChart chartData={chartData} metricLabel={metricLabel} compact />
          ) : null}

          <div>
            <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
              <Code2 className="h-4 w-4" />
              Source SQL
            </p>
            <pre className="max-w-full overflow-x-auto rounded-2xl bg-slate-950 p-4 text-sm leading-7 text-slate-100">
              <code>{item.sql_query || "-- No SQL generated --"}</code>
            </pre>
          </div>
        </motion.div>
      ) : null}

      {item.error ? (
        <div className="break-words rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {item.error}
        </div>
      ) : null}
    </div>
  );
}
