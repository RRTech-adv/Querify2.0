import api from "./api";

export async function getLlmProviders(config) {
  const { data } = await api.get("/llm/providers", config);
  return data;
}

export async function getKpis(payload, config) {
  const { data } = await api.post("/kpis", payload, config);
  return data;
}

export async function runQuery(payload) {
  const { data } = await api.post("/query", payload);
  return data;
}

export async function runForecast(payload) {
  const { data } = await api.post("/forecast", payload);
  return data;
}
