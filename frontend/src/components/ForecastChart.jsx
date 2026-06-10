function buildChartGeometry(points, width, height, padding) {
  if (!points.length) {
    return { historicalPath: "", forecastPath: "", minValue: 0, maxValue: 0 };
  }

  const values = points.map((point) => Number(point.value) || 0);
  const lowers = points
    .filter((point) => point.series === "forecast")
    .map((point) => Number(point.lower_bound))
    .filter((value) => Number.isFinite(value));
  const uppers = points
    .filter((point) => point.series === "forecast")
    .map((point) => Number(point.upper_bound))
    .filter((value) => Number.isFinite(value));

  const minValue = Math.min(...values, ...(lowers.length ? lowers : values));
  const maxValue = Math.max(...values, ...(uppers.length ? uppers : values));
  const valueRange = maxValue - minValue || 1;
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;

  const coordinates = points.map((point, index) => {
    const x = padding + (index / Math.max(points.length - 1, 1)) * innerWidth;
    const y =
      padding + innerHeight - ((Number(point.value) - minValue) / valueRange) * innerHeight;
    return { ...point, x, y };
  });

  const toPath = (items) =>
    items.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");

  const historical = coordinates.filter((point) => point.series === "historical");
  const forecast = coordinates.filter((point) => point.series === "forecast");
  const bridge =
    historical.length && forecast.length
      ? [historical[historical.length - 1], forecast[0]]
      : [];

  return {
    historicalPath: toPath(historical),
    forecastPath: toPath([...bridge, ...forecast]),
    minValue,
    maxValue,
    coordinates,
  };
}

export default function ForecastChart({ chartData = [], metricLabel = "Value", compact = false }) {
  const points = Array.isArray(chartData) ? chartData : [];
  const width = 720;
  const height = 240;
  const padding = 28;
  const { historicalPath, forecastPath, minValue, maxValue, coordinates } = buildChartGeometry(
    points,
    width,
    height,
    padding,
  );

  if (!points.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        No chart data available for this forecast.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-700">{metricLabel}</p>
        <div className="flex items-center gap-4 text-xs text-slate-500">
          <span className="inline-flex items-center gap-2">
            <span className="h-0.5 w-5 bg-indigo-600" />
            Historical
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-emerald-500" />
            Forecast
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full">
        <line
          x1={padding}
          y1={height - padding}
          x2={width - padding}
          y2={height - padding}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <line
          x1={padding}
          y1={padding}
          x2={padding}
          y2={height - padding}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <text x={padding} y={padding - 8} fill="#64748b" fontSize="11">
          {maxValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}
        </text>
        <text
          x={padding}
          y={height - padding + 16}
          fill="#64748b"
          fontSize="11"
        >
          {minValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}
        </text>

        <defs>
          <linearGradient id="historicalFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#4f46e5" stopOpacity="0" />
          </linearGradient>
        </defs>
        {historicalPath ? (
          <path d={historicalPath} fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinecap="round" />
        ) : null}
        {forecastPath ? (
          <path
            d={forecastPath}
            fill="none"
            stroke="#10b981"
            strokeWidth="3"
            strokeDasharray="7 5"
            strokeLinecap="round"
          />
        ) : null}

        {coordinates.map((point) => (
          <circle
            key={`${point.period}-${point.series}`}
            cx={point.x}
            cy={point.y}
            r="3.5"
            fill={point.series === "forecast" ? "#10b981" : "#4f46e5"}
          />
        ))}
      </svg>

      {!compact ? (
        <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-2 lg:grid-cols-3">
          {points.map((point) => (
            <div
              key={`${point.period}-${point.series}-label`}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2"
            >
              <p className="font-medium text-slate-700">{point.period}</p>
              <p className="mt-1 text-slate-500">
                {point.series === "forecast" ? "Forecast" : "Historical"}:{" "}
                {Number(point.value).toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
