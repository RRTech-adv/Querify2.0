import { motion } from "framer-motion";
import { Bot, DatabaseZap, Layers3, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import ChatComposer from "../components/ChatComposer";
import ChatModeToggle from "../components/ChatModeToggle";
import QueryCard from "../components/QueryCard";
import SuggestionChips from "../components/SuggestionChips";
import { useToast } from "../hooks/useToast";
import axios from "axios";
import { getErrorMessage, getFriendlyQueryError, fetchReports, addReportItem } from "../services/api";
import { getChatHistory, getChatStatus, getSchema } from "../services/chats";
import { getKpis, getLlmProviders, runForecast, runQuery } from "../services/query";

const FALLBACK_LLM_OPTIONS = [
  { id: "sarvam", label: "Sarvam AI", configured: true, is_default: true },
  { id: "gemini", label: "Gemini", configured: true, is_default: false },
];
const PREFERRED_MODEL_STORAGE_KEY = "querify_preferred_model";
const CHAT_MODE_STORAGE_KEY = "querify_chat_mode";

function buildChatTitleFromQuery(userInput) {
  const words = userInput.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "New chat";
  const title = words.slice(0, 4).join(" ");
  return words.length > 4 ? `${title}...` : title;
}

function persistChatTitle(chatId, title) {
  if (!chatId || !title) return;
  const savedTitles = JSON.parse(localStorage.getItem("querify_chat_titles") || "{}");
  localStorage.setItem(
    "querify_chat_titles",
    JSON.stringify({ ...savedTitles, [chatId]: title }),
  );
  window.dispatchEvent(new Event("querify:chat-titles"));
}

function getInlineErrorMessage(error) {
  return error?.response?.data?.detail || getErrorMessage(error);
}

function getStoredPreferredModel() {
  return localStorage.getItem(PREFERRED_MODEL_STORAGE_KEY) || "sarvam";
}

function persistPreferredModel(modelId) {
  if (!modelId) return;
  localStorage.setItem(PREFERRED_MODEL_STORAGE_KEY, modelId);
}

function getStoredChatMode() {
  return localStorage.getItem(CHAT_MODE_STORAGE_KEY) || "query";
}

function persistChatMode(mode) {
  if (!mode) return;
  localStorage.setItem(CHAT_MODE_STORAGE_KEY, mode);
}

function isRequestCancelled(error) {
  return axios.isCancel(error) || error?.code === "ERR_CANCELED";
}

export default function ChatPage() {
  const { chatId } = useParams();
  const { showToast } = useToast();
  const [historyTitle, setHistoryTitle] = useState("Chat");
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState(null);
  const [schema, setSchema] = useState("");
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [kpis, setKpis] = useState([]);
  const [kpiLoading, setKpiLoading] = useState(true);
  const [kpiError, setKpiError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [workspaceRefreshing, setWorkspaceRefreshing] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [availableModels, setAvailableModels] = useState(FALLBACK_LLM_OPTIONS);
  const [selectedModel, setSelectedModel] = useState(getStoredPreferredModel);
  const [chatMode, setChatMode] = useState(getStoredChatMode);
  const bottomRef = useRef(null);
  const [reports, setReports] = useState([]);

  function normalizeMessage(message, index = 0) {
    return {
      ...message,
      id: message.id || message.created_at || `message-${index}`,
      pending: Boolean(message.pending),
      error: typeof message.error === "string" ? message.error : null,
      results: Array.isArray(message.results)
        ? message.results.filter((row) => row && typeof row === "object" && !Array.isArray(row))
        : [],
      message_type: message.message_type || "query",
      forecast_payload: message.forecast_payload || null,
      historical: message.historical,
      forecast: message.forecast,
      chart_data: message.chart_data,
      evidence: message.evidence,
    };
  }

  function normalizeMessages(nextMessages) {
    if (!Array.isArray(nextMessages)) return [];
    return nextMessages.map((message, index) => normalizeMessage(message, index));
  }
  
  async function loadChatWorkspace({ silent = false, signal } = {}) {
    if (silent) {
      setWorkspaceRefreshing(true);
    } else {
      setHistoryLoading(true);
    }
    setStatus(null);

    const requestConfig = signal ? { signal } : undefined;

    try {
      const [historyData, statusData] = await Promise.all([
        getChatHistory(chatId, requestConfig),
        getChatStatus(chatId, requestConfig),
      ]);
      setHistoryTitle(historyData.title);
      persistChatTitle(chatId, historyData.title);
      setMessages(normalizeMessages(historyData.messages));
      setStatus(statusData);
    } catch (error) {
      if (isRequestCancelled(error)) {
        return;
      }
      if (!silent) {
        showToast({
          variant: "error",
          title: "Workspace load failed",
          description: getErrorMessage(error),
        });
      }
      setStatus({
        reachable: false,
        message: getInlineErrorMessage(error),
      });
    } finally {
      setHistoryLoading(false);
      if (silent) {
        setWorkspaceRefreshing(false);
      }
    }
  }

  async function loadKpiSuggestions({ signal } = {}) {
    if (chatMode !== "query") {
      setKpis([]);
      setKpiLoading(false);
      setKpiError("");
      return;
    }

    setKpiLoading(true);
    setKpiError("");
    const requestConfig = signal ? { signal } : undefined;

    try {
      const kpiData = await getKpis(
        { session_id: chatId, preferred_model: selectedModel },
        requestConfig,
      );
      setKpis(Array.isArray(kpiData?.kpis) ? kpiData.kpis : []);
    } catch (error) {
      if (isRequestCancelled(error)) {
        return;
      }
      setKpis([]);
      setKpiError(getInlineErrorMessage(error));
    } finally {
      setKpiLoading(false);
    }
  }

  async function loadWorkspace({ silent = false } = {}) {
    await Promise.allSettled([
      loadChatWorkspace({ silent }),
      loadKpiSuggestions(),
    ]);
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchReports({ signal: controller.signal })
      .then(setReports)
      .catch((error) => {
        if (!isRequestCancelled(error)) {
          setReports([]);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadProviderOptions() {
      try {
        const data = await getLlmProviders({ signal: controller.signal });
        const providerOptions = Array.isArray(data?.providers) && data.providers.length
          ? data.providers
          : FALLBACK_LLM_OPTIONS;
        const configuredProviders = Array.isArray(data?.providers)
          ? data.providers.filter((provider) => provider?.configured)
          : [];

        const selectableProviders = configuredProviders.length
          ? configuredProviders
          : providerOptions;

        setAvailableModels(providerOptions);
        const savedModel = getStoredPreferredModel();
        const resolvedModel = selectableProviders.some((provider) => provider.id === savedModel)
          ? savedModel
          : data?.default_provider || selectableProviders[0]?.id || "sarvam";
        persistPreferredModel(resolvedModel);
        setSelectedModel((current) => (current === resolvedModel ? current : resolvedModel));
      } catch (error) {
        if (isRequestCancelled(error)) {
          return;
        }
        setAvailableModels(FALLBACK_LLM_OPTIONS);
      }
    }

    loadProviderOptions();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadChatWorkspace({ signal: controller.signal });
    return () => controller.abort();
  }, [chatId]);

  useEffect(() => {
    const controller = new AbortController();
    loadKpiSuggestions({ signal: controller.signal });
    return () => controller.abort();
  }, [chatId, selectedModel, chatMode]);

  const headerCopy = useMemo(() => {
    if (status?.reachable) {
      return "Connected and ready for follow-up questions.";
    }
    if (status && !status.reachable) {
      return status.message;
    }
    return "Checking database reachability...";
  }, [status]);

  const selectedProviderLabel = useMemo(
    () =>
      availableModels.find((provider) => provider.id === selectedModel)?.label ||
      "The selected model",
    [availableModels, selectedModel],
  );

  function handleModelChange(event) {
    const nextModel = event.target.value;
    persistPreferredModel(nextModel);
    setSelectedModel(nextModel);
  }

  function handleChatModeChange(nextMode) {
    persistChatMode(nextMode);
    setChatMode(nextMode);
  }

  async function submitMessage(rawInput, mode = chatMode) {
    const userInput = rawInput.trim();
    if (!userInput || submitting) return;

    const optimisticId = crypto.randomUUID();
    const isFirstMessage = messages.length === 0;
    const optimisticTitle = isFirstMessage
      ? buildChatTitleFromQuery(userInput)
      : historyTitle;
    const isForecast = mode === "forecast";

    setPrompt("");
    setMessages((current) => [
      ...current,
      normalizeMessage({
        id: optimisticId,
        user_input: userInput,
        pending: true,
        message_type: isForecast ? "forecast" : "query",
        sql_query: "",
        explanation: "",
        results: [],
        error: null,
      }),
    ]);
    if (isFirstMessage) {
      setHistoryTitle(optimisticTitle);
      persistChatTitle(chatId, optimisticTitle);
    }
    setSubmitting(true);

    try {
      const response = isForecast
        ? await runForecast({
            session_id: chatId,
            user_input: userInput,
            preferred_model: selectedModel,
          })
        : await runQuery({
            session_id: chatId,
            user_input: userInput,
            preferred_model: selectedModel,
          });

      const resolvedTitle = response?.title || optimisticTitle;
      const responseError = response?.error || null;
      const forecastPayload = isForecast
        ? {
            historical: response.historical,
            forecast: response.forecast,
            chart_data: response.chart_data,
            evidence: response.evidence,
          }
        : null;

      setMessages((current) =>
        current.map((message) =>
          message.id === optimisticId
            ? normalizeMessage({
                ...response,
                id: optimisticId,
                user_input: userInput,
                pending: false,
                message_type: isForecast ? "forecast" : "query",
                forecast_payload: forecastPayload,
                error: responseError,
              })
            : message,
        ),
      );
      setHistoryTitle(resolvedTitle);
      persistChatTitle(chatId, resolvedTitle);
    } catch (error) {
      const friendlyError = getFriendlyQueryError(error);
      setMessages((current) =>
        current.map((message) =>
          message.id === optimisticId
            ? normalizeMessage({
                id: optimisticId,
                user_input: userInput,
                pending: false,
                message_type: isForecast ? "forecast" : "query",
                sql_query: "",
                explanation: friendlyError,
                results: [],
                error: friendlyError,
              })
            : message,
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function submitQuery(rawInput) {
    await submitMessage(rawInput, "query");
  }

  async function handleAddToReport(reportId, item) {
    if (!reportId) return;
    try {
      await addReportItem(reportId, {
        query_text: item.user_input,
        sql_query: item.sql_query,
        explanation: item.explanation,
        data_snapshot: item.results,
      });
      showToast({ variant: 'success', title: 'Added to report successfully' });
    } catch (e) {
      showToast({ variant: 'error', title: 'Failed to add to report' });
    }
  }

  async function handleQuerySubmit(event) {
    event?.preventDefault();
    await submitMessage(prompt, chatMode);
  }

  async function handleSchemaToggle() {
    if (schema) {
      setSchemaOpen((current) => !current);
      return;
    }

    try {
      const data = await getSchema(chatId);
      setSchema(data.schema);
      setSchemaOpen(true);
    } catch (error) {
      showToast({
        variant: "error",
        title: "Schema load failed",
        description: getErrorMessage(error),
      });
    }
  }

  if (historyLoading) {
    return (
      <div className="grid gap-6">
        <div className="animate-pulse rounded-[32px] border border-slate-200 bg-white p-8 shadow-soft">
          <div className="h-5 w-40 rounded bg-slate-100" />
          <div className="mt-4 h-4 w-2/3 rounded bg-slate-100" />
        </div>
        <div className="animate-pulse rounded-[32px] border border-slate-200 bg-white p-8 shadow-soft">
          <div className="h-48 rounded bg-slate-100" />
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-panel rounded-[32px] border border-slate-200 p-6 shadow-soft"
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-indigo-600">
              Active Chat
            </p>
            <h1 className="mt-2 text-3xl font-semibold text-slate-900">{historyTitle}</h1>
            <p className="mt-2 text-sm text-slate-500">{headerCopy}</p>
            <p className="mt-1 text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
              Using {selectedProviderLabel} for KPI generation, SQL queries, and forecasting
            </p>
            <div className="mt-4">
              <ChatModeToggle
                value={chatMode}
                onChange={handleChatModeChange}
                disabled={submitting}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700">
              <Bot className="h-4 w-4 text-slate-500" />
              <span className="font-medium">Model</span>
              <select
                value={selectedModel}
                onChange={handleModelChange}
                disabled={!availableModels.some((provider) => provider.configured)}
                className="bg-transparent text-sm font-medium text-slate-700 outline-none"
              >
                {availableModels.map((provider) => (
                  <option
                    key={provider.id}
                    value={provider.id}
                    disabled={!provider.configured}
                  >
                    {provider.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleSchemaToggle}
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700"
            >
              <Layers3 className="h-4 w-4" />
              {schemaOpen ? "Hide Schema" : "View Schema"}
            </button>
            <button
              type="button"
              onClick={() => loadWorkspace({ silent: true })}
              disabled={workspaceRefreshing}
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700"
            >
              <RefreshCw className={`h-4 w-4 ${workspaceRefreshing ? "animate-spin" : ""}`} />
              {workspaceRefreshing ? "Refreshing" : "Refresh"}
            </button>
          </div>
        </div>

        {schemaOpen ? (
          <div className="mt-5 rounded-3xl border border-slate-200 bg-slate-950 p-5">
            <pre className="overflow-x-auto whitespace-pre-wrap text-sm leading-7 text-slate-100">
              <code>{schema}</code>
            </pre>
          </div>
        ) : null}
      </motion.section>

      {chatMode === "query" ? (
        <SuggestionChips
          items={kpis}
          error={kpiError}
          loading={kpiLoading}
          providerLabel={selectedProviderLabel}
          onSelect={submitQuery}
        />
      ) : null}

      <section className="glass-panel rounded-[32px] border border-slate-200 p-5 shadow-soft">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <DatabaseZap className="h-4 w-4 text-emerald-500" />
          Conversation
        </div>

        <div className="mt-5 grid gap-6">
          {messages.length ? (
            messages.map((item) => (
              <QueryCard 
                key={item.id || item.created_at} 
                item={item} 
                reports={reports}
                onAddToReport={(reportId) => handleAddToReport(reportId, item)}
              />
            ))
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">
              {chatMode === "forecast"
                ? "Ask for a prediction, such as “Predict sales for the next 2 months”."
                : "Ask a question or use a KPI suggestion to start the conversation."}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </section>

      <ChatComposer
        value={prompt}
        onChange={setPrompt}
        onSubmit={handleQuerySubmit}
        disabled={submitting}
        placeholder={
          chatMode === "forecast"
            ? "Predict sales for the next 2 months..."
            : "Ask about your PostgreSQL data..."
        }
      />
    </div>
  );
}
