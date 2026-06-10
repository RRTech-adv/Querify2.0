import { LineChart, MessageSquareText } from "lucide-react";

const MODES = [
  {
    id: "query",
    label: "SQL Query",
    description: "Ask questions and get SQL results",
    icon: MessageSquareText,
  },
  {
    id: "forecast",
    label: "Predictive Analysis",
    description: "Forecast trends from your data",
    icon: LineChart,
  },
];

export default function ChatModeToggle({ value, onChange, disabled = false }) {
  return (
    <div className="flex flex-wrap gap-2">
      {MODES.map((mode) => {
        const Icon = mode.icon;
        const isActive = value === mode.id;
        return (
          <button
            key={mode.id}
            type="button"
            disabled={disabled}
            onClick={() => onChange(mode.id)}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition ${
              isActive
                ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                : "border-slate-300 bg-white text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
            } disabled:cursor-not-allowed disabled:opacity-60`}
            title={mode.description}
          >
            <Icon className="h-4 w-4" />
            {mode.label}
          </button>
        );
      })}
    </div>
  );
}
