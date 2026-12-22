const SPLIT_RE = /决定|采用|使用|讨论|的|了|和|与|是|在|用|怎么|如何|什么|请|告诉|之前|上次|我们|那个|这个/;
const DECISION_RE = /决定|确认|结论|采用|方案|约束|必须|不要|优先|定为|改为|上线|架构|分工|负责/;
const SUMMARY_KEY = (roomId) => `room_summary:${roomId}`;

function cleanQueryText(text) {
  let s = String(text || '');
  s = s.replace(/^\s*[\s\S]*?在群里说[：:]\s*/, '');
  s = s.replace(/https?:\/\/\S+|www\.\S+/gi, ' ');
  s = s.replace(/@[^\s@，。！？、：；,.!?;:（）()\[\]【】]+/g, ' ');
  // Strip leading instruction wrappers/tags and labels while keeping the actual topic.
  s = s.replace(/^\s*(?:【[^】]{1,40}】\s*)+/gm, '');
  s = s.replace(/(?:^|\n)\s*(?:议题|任务说明|问题|提问|用户|指令|背景)[：:]\s*/g, '\n');
  s = s.replace(/请给出[^。\n]*[。\n]?/g, ' ');
  return s;
}

export function extractTerms(text) {
  const cleaned = cleanQueryText(text);
  const primary = [];
  const secondary = [];
  const pushUnique = (arr, val) => {
    if (val && !primary.includes(val) && !secondary.includes(val)) arr.push(val);
  };

  for (const match of cleaned.matchAll(/[a-zA-Z][a-zA-Z0-9_+-]{2,}/g)) {
    pushUnique(primary, match[0].toLowerCase());
  }

  for (const run of cleaned.match(/[\u3400-\u9fff]+/g) || []) {
    for (const rawSeg of run.split(SPLIT_RE)) {
      const seg = rawSeg.replace(/^[吗呢啊呀吧嘛]+|[吗呢啊呀吧嘛]+$/g, '');
      if (seg.length < 2) continue;
      if (seg.length >= 4 && seg.length <= 10) pushUnique(primary, seg);
      else if (seg.length >= 2 && seg.length < 4) pushUnique(primary, seg);
      if (seg.length >= 4) {
        for (let i = 0; i < seg.length - 1; i++) {
          pushUnique(secondary, seg.slice(i, i + 2));
        }
      }
    }
  }

  return [...primary, ...secondary].slice(0, 20);
}

function chineseBigrams(str) {
  const han = String(str || '').replace(/[^\u3400-\u9fff]/g, '');
  const set = new Set();
  for (let i = 0; i < han.length - 1; i++) set.add(han.slice(i, i + 2));
  return set;
}

export function scoreMessageRelevance(content, terms) {
  const text = String(content || '');
  if (!text || !Array.isArray(terms) || !terms.length) return 0;
  let score = 0;
  let hits = 0;
  const seen = new Set();
  for (const raw of terms) {
    const term = typeof raw === 'string' ? raw : '';
    if (!term || seen.has(term)) continue;
    seen.add(term);
    if (text.includes(term)) {
      hits++;
      score += term.length >= 4 ? 4 : term.length === 3 ? 2.5 : 1.2;
    }
  }
  if (hits === 0) return 0;

  const queryBigrams = chineseBigrams(terms.filter((t) => typeof t === 'string').join(''));
  if (queryBigrams.size > 0) {
    const contentBigrams = chineseBigrams(text);
    let overlap = 0;
    for (const bg of queryBigrams) if (contentBigrams.has(bg)) overlap++;
    score += Math.min(3, (overlap / queryBigrams.size) * 3);
  }
  return score;
}

function cleanSnippet(content, maxLen = 56) {
  return String(content || '')
    .replace(/[#>*`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
    .trim();
}

function pickDecisionSentence(content) {
  const parts = String(content || '')
    .split(/[\n。！？!?；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.find((p) => DECISION_RE.test(p)) || '';
}

export function buildRollingSummary(prevSummary, olderMessages) {
  const list = Array.isArray(olderMessages) ? olderMessages : [];
  const lines = [];
  const usedIdx = new Set();

  for (let i = 0; i < list.length && lines.length < 8; i++) {
    const msg = list[i];
    if (!msg || !msg.content) continue;
    const sentence = pickDecisionSentence(msg.content);
    const point = cleanSnippet(sentence || msg.content, 56);
    if (!point) continue;
    const speaker = msg.name || msg.authorName || '成员';
    lines.push(`- ${speaker}：${point}`);
    usedIdx.add(i);
  }

  if (lines.length < 5) {
    const chosen = [...lines];
    for (let i = list.length - 1; i >= 0 && chosen.length < 5; i--) {
      if (usedIdx.has(i)) continue;
      const msg = list[i];
      const point = cleanSnippet(msg?.content, 56);
      if (!point || point.length < 8) continue;
      if (/^(你好|您好|大家好|收到|好的|哈哈|谢谢)/.test(point) && point.length < 12) continue;
      const speaker = msg.name || msg.authorName || '成员';
      chosen.push(`- ${speaker}：${point}`);
      usedIdx.add(i);
    }
    // Keep newest representative supplements after the decision lines, capped at 8.
    lines.length = 0;
    lines.push(...chosen.slice(0, 8));
  }

  const prevLines = String(prevSummary || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const coreOld = [
    ...prevLines.filter((l) => DECISION_RE.test(l)),
    ...prevLines.filter((l) => !DECISION_RE.test(l)),
  ].filter((l, idx, arr) => arr.indexOf(l) === idx).slice(0, 3);

  const merged = [];
  for (const line of [...coreOld, ...lines]) {
    const normalized = line.startsWith('- ') ? line : `- ${line.replace(/^[-•]\s*/, '')}`;
    if (!merged.includes(normalized)) merged.push(normalized);
  }
  return merged.join('\n').slice(0, 1000);
}

export function createRagContext({ store }) {
  let ftsInitialized = false;
  let ftsEnabled = false;

  function ensureFts() {
    if (ftsInitialized) return ftsEnabled;
    ftsInitialized = true;
    try {
      store.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS nexus_rag_fts USING fts5(message_id UNINDEXED, room_id UNINDEXED, content, tokenize='trigram')");
      ftsEnabled = true;
    } catch {
      try {
        store.db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS nexus_rag_fts USING fts5(message_id UNINDEXED, room_id UNINDEXED, content)');
        ftsEnabled = true;
      } catch {
        ftsEnabled = false;
      }
    }
    return ftsEnabled;
  }

  function syncFts() {
    try {
      if (!ensureFts()) return false;
      const lastRowid = Number(store.getSetting('rag_fts_last_rowid') || 0) || 0;
      const rows = store.db.prepare(
        "SELECT rowid as r, id, room_id, content FROM messages WHERE rowid > ? AND content != '' ORDER BY rowid ASC LIMIT 1000",
      ).all(lastRowid);
      if (!rows.length) return true;

      const delStmt = store.db.prepare('DELETE FROM nexus_rag_fts WHERE message_id = ?');
      const insStmt = store.db.prepare('INSERT INTO nexus_rag_fts (message_id, room_id, content) VALUES (?, ?, ?)');
      store.db.exec('BEGIN');
      try {
        for (const row of rows) {
          delStmt.run(row.id);
          insStmt.run(row.id, row.room_id, row.content);
        }
        store.db.exec('COMMIT');
      } catch (err) {
        try { store.db.exec('ROLLBACK'); } catch {}
        throw err;
      }
      store.setSetting('rag_fts_last_rowid', rows[rows.length - 1].r);
      return true;
    } catch {
      ftsEnabled = false;
      return false;
    }
  }

  function getRecentIds(roomId) {
    const rows = store.db.prepare(
      "SELECT id FROM messages WHERE room_id = ? AND kind != 'system' ORDER BY created_at DESC, rowid DESC LIMIT 22",
    ).all(roomId);
    return new Set(rows.map((r) => r.id));
  }

  function searchRelevant(roomId, promptText, limit = 5) {
    try {
      const max = Math.max(1, Math.min(20, Number(limit) || 5));
      syncFts();
      const terms = extractTerms(promptText);
      if (!terms.length) return [];
      const recentIds = getRecentIds(roomId);
      const rawPrompt = String(promptText || '').trim();
      const candidates = new Map();

      // Optional FTS candidate pass (trigram phrases >= 3 chars), guarded against syntax errors.
      if (ftsEnabled) {
        try {
          const phrases = terms
            .filter((t) => t.length >= 3)
            .map((t) => t.replace(/"/g, '').trim())
            .filter((t) => t.length >= 3)
            .slice(0, 8)
            .map((t) => `"${t}"`);
          if (phrases.length) {
            const matchQuery = phrases.join(' OR ');
            const ftsRows = store.db.prepare(
              "SELECT message_id, snippet(nexus_rag_fts, 2, '', '', '', 0, 80) as snip FROM nexus_rag_fts WHERE room_id = ? AND nexus_rag_fts MATCH ? LIMIT 40",
            ).all(roomId, matchQuery);
            const ids = ftsRows.map((r) => r.message_id).filter(Boolean);
            if (ids.length) {
              const placeholders = ids.map(() => '?').join(',');
              const fullRows = store.db.prepare(
                `SELECT m.id, m.content, m.created_at, m.author_member_id, m.kind, m.title, mem.name as author_name
                 FROM messages m LEFT JOIN members mem ON mem.id = m.author_member_id
                 WHERE m.room_id = ? AND m.kind NOT IN ('system','task_event') AND m.id IN (${placeholders})`,
              ).all(roomId, ...ids);
              for (const r of fullRows) candidates.set(r.id, r);
            }
          }
        } catch {}
      }

      const pool = store.db.prepare(
        `SELECT m.id, m.content, m.created_at, m.author_member_id, m.kind, m.title, mem.name as author_name
         FROM messages m LEFT JOIN members mem ON mem.id = m.author_member_id
         WHERE m.room_id = ? AND m.kind NOT IN ('system','task_event')
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT 500`,
      ).all(roomId);
      for (const r of pool) if (!candidates.has(r.id)) candidates.set(r.id, r);

      const scored = [];
      for (const row of candidates.values()) {
        if (!row || recentIds.has(row.id)) continue;
        const content = String(row.content || '').trim();
        if (content.length < 4) continue;
        if (content === rawPrompt) continue;
        if (content.length < 10 && /^(你好|您好|大家好|收到|好的|嗯嗯|哈哈|谢谢|感谢|ok|okay|hello|hi)/i.test(content)) continue;
        const score = scoreMessageRelevance(content, terms);
        if (score >= 2) scored.push({ row, content, score });
      }

      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return String(b.row.created_at || '').localeCompare(String(a.row.created_at || ''));
      });

      return scored.slice(0, max).map(({ row, content, score }) => ({
        id: row.id,
        authorName: row.author_name || '成员',
        content: content.slice(0, 220),
        createdAt: row.created_at,
        score,
      }));
    } catch {
      return [];
    }
  }

  function updateRollingSummary(roomId) {
    const key = SUMMARY_KEY(roomId);
    const cached = store.getSetting(key);
    const prevText = cached && typeof cached === 'object' && typeof cached.text === 'string' ? cached.text : '';
    const descRows = store.db.prepare(
      `SELECT m.id, m.content, m.created_at, mem.name as author_name
       FROM messages m LEFT JOIN members mem ON mem.id = m.author_member_id
       WHERE m.room_id = ? AND m.kind NOT IN ('system','task_event')
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT 200`,
    ).all(roomId);
    const msgs = descRows.reverse();
    if (msgs.length <= 30) return prevText;

    const olderSlice = msgs.slice(0, Math.max(0, msgs.length - 30));
    if (!olderSlice.length) return prevText;
    const lastCoveredId = olderSlice[olderSlice.length - 1].id;
    if (cached && typeof cached === 'object' && cached.lastCoveredId === lastCoveredId && typeof cached.text === 'string') {
      return cached.text;
    }

    const text = buildRollingSummary(prevText, olderSlice.map((m) => ({
      name: m.author_name || '成员',
      content: m.content,
    })));
    store.setSetting(key, { text, lastCoveredId, updatedAt: new Date().toISOString() });
    return text;
  }

  function getExtraPromptBlock(roomId, promptText) {
    try {
      const parts = [];
      const summary = updateRollingSummary(roomId);
      if (summary) {
        parts.push(`\n【早期讨论滚动摘要（背景参考，非本轮问题）】\n${summary.slice(0, 1000)}`);
      }
      const hits = searchRelevant(roomId, promptText, 5);
      if (hits.length) {
        const lines = hits.map((h) => `- ${h.authorName}：${h.content}`).join('\n');
        const block = `\n【与本条问题相关历史消息检索（可参考但优先回应本轮问题）】\n${lines}`;
        parts.push(block.slice(0, 1600));
      }
      return parts.join('\n');
    } catch {
      return '';
    }
  }

  return {
    syncFts,
    searchRelevant,
    updateRollingSummary,
    getExtraPromptBlock,
    get isFtsEnabled() {
      return ensureFts();
    },
  };
}
