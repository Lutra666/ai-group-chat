export async function callOpenAI(config, messages, onToken) {
  const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = config.model || 'gpt-4o-mini';
  const url = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs || 90000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({ model, messages, temperature: config.temperature ?? 0.7, stream: !!onToken }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 400);
      throw new Error(`HTTP ${res.status}: ${body}`);
    }
    if (!onToken) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content || '';
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const payload = t.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const delta = JSON.parse(payload).choices?.[0]?.delta?.content || '';
          if (delta) { full += delta; onToken(delta); }
        } catch {}
      }
    }
    return full;
  } finally {
    clearTimeout(timer);
  }
}

export async function runOpenAI(member, prompt, context = {}, onToken) {
  const system = context.systemPrompt || `你是「${member.name}」，角色是${member.roleTitle || 'AI 协作成员'}。请在群聊中简明、专业地发言，直接给出观点与可执行建议。`;
  const msgs = [
    { role: 'system', content: system },
    ...(context.messages || []),
    { role: 'user', content: prompt },
  ];
  try {
    const text = await callOpenAI(member.config || {}, msgs, onToken);
    return { text, meta: { adapter: 'openai', ok: true, model: member.config?.model } };
  } catch (e) {
    return { text: `模型调用失败：${e.message}`, meta: { adapter: 'openai', ok: false, error: e.message } };
  }
}

export async function testOpenAIConnection(config) {
  const text = await callOpenAI({ ...config, timeoutMs: 20000 }, [{ role: 'user', content: '只回复两个字：在线' }]);
  return { ok: true, reply: text.slice(0, 80) };
}
