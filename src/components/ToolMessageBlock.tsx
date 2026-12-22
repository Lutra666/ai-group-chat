import React, { useState } from 'react';
import { useStore } from '../store';
import { apiFetch } from '../utils/http';
import type { Message } from '../types';

const TOOL_LABELS: Record<string, string> = {
  list_files: '列出目录文件',
  read_file: '读取文件',
  write_draft: '写入草稿文件',
  run_check: '运行检查命令',
  mcp_call: '调用外部 MCP 工具',
};

const STATUS_META: Record<string, { label: string; color: string }> = {
  done: { label: '已执行', color: 'var(--accent2)' },
  pending_approval: { label: '待人工批准', color: 'var(--warn)' },
  rejected: { label: '已拒绝', color: 'var(--danger)' },
  error: { label: '执行失败', color: 'var(--danger)' },
};

function summarizeArgs(args: Record<string, any> | undefined): string {
  if (!args || typeof args !== 'object') return '';
  const v = args.path ?? args.check ?? args.server ?? args.tool;
  const raw = v !== undefined ? String(v) : JSON.stringify(args);
  return raw.length > 60 ? raw.slice(0, 60) + '…' : raw;
}

export function ToolMessageBlock({ message }: { message: Message }) {
  const { toast } = useStore();
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});

  const results = message.metadata?.toolResults;
  if (!results || !Array.isArray(results) || results.length === 0) return null;

  const handleAction = async (requestId: string, action: 'approve' | 'reject') => {
    if (busyIds[requestId]) return;
    setBusyIds((prev) => ({ ...prev, [requestId]: true }));
    try {
      const res = await apiFetch(`/api/tool-calls/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        toast(data.error || (action === 'approve' ? '批准执行失败' : '拒绝操作失败'), 'error');
      }
    } catch (err: any) {
      toast(err?.message || '网络请求失败', 'error');
    } finally {
      setBusyIds((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
    }
  };

  return (
    <div className="mt-2.5 space-y-2">
      {results.map((r: any) => {
        const meta = STATUS_META[r.status] || { label: String(r.status || '未知'), color: 'var(--muted)' };
        const busy = !!busyIds[r.id];
        return (
          <div
            key={r.id}
            className="rounded-lg px-2.5 py-2 text-xs"
            style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="font-medium" style={{ color: 'var(--text)' }}>
                  {TOOL_LABELS[r.tool] || r.tool}
                </span>
                {summarizeArgs(r.args) && (
                  <span className="truncate" style={{ color: 'var(--muted)', fontFamily: 'monospace' }}>
                    {summarizeArgs(r.args)}
                  </span>
                )}
                <span
                  className="px-1.5 py-0.5 rounded text-[11px]"
                  style={{ color: meta.color, background: 'var(--input-bg)' }}
                >
                  {meta.label}
                </span>
              </div>
              {r.status === 'pending_approval' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction(r.id, 'approve')}
                    className="btn btn-primary btn-sm"
                  >
                    {busy ? '处理中…' : '批准执行'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction(r.id, 'reject')}
                    className="btn btn-sm"
                  >
                    拒绝
                  </button>
                </div>
              )}
            </div>
            {r.output && r.status !== 'pending_approval' && (
              <details className="mt-1.5">
                <summary className="text-xs cursor-pointer" style={{ color: 'var(--muted)' }}>
                  查看执行输出
                </summary>
                <pre
                  className="mt-1.5 mb-0"
                  style={{
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    maxHeight: 220,
                    overflowY: 'auto',
                    background: 'var(--code-bg)',
                    color: 'var(--code-text)',
                    fontSize: 12,
                    padding: 10,
                    borderRadius: 6,
                  }}
                >
                  {r.output}
                </pre>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
