import api from "./api";

export async function createChat(payload) {
  const { data } = await api.post("/chats", payload);
  return data;
}

export async function getChats() {
  const { data } = await api.get("/chats");
  return data;
}

export async function getChatHistory(chatId, config) {
  const { data } = await api.get(`/chats/${chatId}/history`, config);
  return data;
}

export async function getChatStatus(chatId, config) {
  const { data } = await api.get(`/chats/${chatId}/status`, config);
  return data;
}

export async function deleteChat(chatId) {
  const { data } = await api.delete(`/chats/${chatId}`);
  return data;
}

export async function getSchema(sessionId) {
  const { data } = await api.get("/schema", { params: { session_id: sessionId } });
  return data;
}
