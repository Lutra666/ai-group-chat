import { getAdminToken } from './utils/http';

async function request<T = any>(url: string, method = 'GET', body?: any, headers: Record<string, string> = {}): Promise<T> {
  const adminToken = getAdminToken();
  const res = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(adminToken ? { 'X-Admin-Token': adminToken } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  bootstrap: () => request('/api/bootstrap'),
  network: () => request('/api/network'),
  localAgents: () => request('/api/local-agents'),
  updateRoom: (id: string, patch: any) => request(`/api/rooms/${id}`, 'PATCH', patch),
  createRoom: (data: any) => request('/api/rooms', 'POST', data),
  createChannel: (roomId: string, data: any) => request(`/api/rooms/${roomId}/channels`, 'POST', data),
  createMember: (roomId: string, data: any) => request(`/api/rooms/${roomId}/members`, 'POST', data),
  updateMember: (id: string, patch: any) => request(`/api/members/${id}`, 'PATCH', patch),
  deleteMember: (id: string) => request(`/api/members/${id}`, 'DELETE'),
  testOpenAI: (config: any) => request('/api/agents/test-openai', 'POST', config),
  sendMessage: (channelId: string, data: any, actorId?: string) =>
    request(`/api/channels/${channelId}/messages`, 'POST', data, actorId ? { 'X-Actor-Id': actorId } : {}),
  replyMessage: (messageId: string, data: any) => request(`/api/messages/${messageId}/replies`, 'POST', data),
  updateMessage: (id: string, patch: any) => request(`/api/messages/${id}`, 'PATCH', patch),
  react: (id: string, emoji: string, memberId: string) => request(`/api/messages/${id}/reactions`, 'POST', { emoji, memberId }),
  messageToTask: (id: string, data: any) => request(`/api/messages/${id}/to-task`, 'POST', data),
  createTask: (roomId: string, data: any) => request(`/api/rooms/${roomId}/tasks`, 'POST', data),
  updateTask: (id: string, patch: any) => request(`/api/tasks/${id}`, 'PATCH', patch),
  roundtableStart: (roomId: string, data: any) => request(`/api/rooms/${roomId}/roundtable/start`, 'POST', data),
  roundtableAction: (roomId: string, data: any) => request(`/api/rooms/${roomId}/roundtable/action`, 'POST', data),
  joinByInvite: (code: string, data: any) => request(`/api/invite/${encodeURIComponent(code)}/join`, 'POST', data),
  previewInvite: (code: string) => request(`/api/invite/${encodeURIComponent(code)}`),
  packageUrl: (code: string, params: Record<string, string>) =>
    `/api/invite/${encodeURIComponent(code)}/package?` + new URLSearchParams(params).toString(),
};
