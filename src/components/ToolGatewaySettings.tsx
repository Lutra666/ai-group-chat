import React, { useCallback, useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useStore } from '../store';
import { apiFetch } from '../utils/http';

interface ToolSettingsForm {
  enabled: boolean;
  autoRead: boolean;
  autoWriteDraft: boolean;
  allowTestCommands: boolean;
  workspaceDir: string;
}

export function ToolGatewaySettings({ onClose }: { onClose: () => void }) {
  const { activeRoomId, activeRoom, toast } = useStore();
  const [form, setForm] = useState<ToolSettingsForm>({
    enabled: false,
    autoRead: true,
    autoWriteDraft: false,
    allowTestCommands: false,
    workspaceDir: '',
  });
  const [mcpText, setMcpText] = useState('{}');
  const [mcpError, setMcpError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const handleClose = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    let cancelled = false;
    if (!activeRoomId) { setLoading(false); return; }
    setLoading(true);
    apiFetch('/api/rooms/' + activeRoomId + '/tools')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.ok && data.settings) {
          const s = data.settings;
          setForm({
            enabled: !!s.enabled,
            autoRead: s.autoRead !== false,
            autoWriteDraft: !!s.autoWriteDraft,
            allowTestCommands: !!s.allowTestCommands,
            workspaceDir: s.workspaceDir || '',
          });
          setMcpText(JSON.stringify(s.mcpServers || {}, null, 2));
        } else {
          setError(data.error || '加载工具设置失败');
        }
      })
      .catch((err) => { if (!cancelled) setError(err?.message || '加载工具设置失败'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [activeRoomId]);

  const handleSave = async () => {
    if (busy || !activeRoomId) return;
    setError('');
    setMcpError('');
    let mcpServers: Record<string, any>;
    try {
      const parsed = JSON.parse(mcpText || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('MCP 配置必须是 JSON 对象');
      }
      mcpServers = parsed;
    } catch (err: any) {
      setMcpError('JSON 格式错误：' + (err?.message || String(err)));
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/rooms/${activeRoomId}/tools`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: form.enabled,
          autoRead: form.autoRead,
          autoWriteDraft: form.autoWriteDraft,
          allowTestCommands: form.allowTestCommands,
          mcpServers,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        setError(data.error || '保存失败');
        return;
      }
      toast('工具沙箱设置已保存');
      onClose();
    } catch (err: any) {
      setError(err?.message || '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const toggleRow = (
    key: 'enabled' | 'autoRead' | 'autoWriteDraft' | 'allowTestCommands',
    label: string,
  ) => (
    <label className={`flex items-start gap-2.5 text-sm ${key !== 'enabled' && !form.enabled ? 'opacity-50' : ''}`} style={{ color: 'var(--text)', cursor: key !== 'enabled' && !form.enabled ? 'not-allowed' : 'pointer' }}>
      <input
        type="checkbox"
        className="mt-1"
        checked={form[key]}
        disabled={key !== 'enabled' && !form.enabled}
        onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <Modal
      title="工具调用与 MCP 沙箱设置"
      subtitle={activeRoom?.name || activeRoomId}
      maxWidth={620}
      onClose={handleClose}
      footer={
        <>
          <button type="button" className="btn" onClick={handleClose} disabled={busy}>取消</button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={busy || loading}>
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4">
        {loading ? (
          <div className="text-sm" style={{ color: 'var(--muted)' }}>加载中…</div>
        ) : (
          <>
            <div className="space-y-2.5">
              {toggleRow('enabled', '允许本群智能体请求调用工具（默认关闭）')}
              <div className="pl-6 space-y-2">
                {toggleRow('autoRead', '自动允许只读工具（列出文件、读取非密钥文件）')}
                {toggleRow('autoWriteDraft', '自动允许写入草稿（仅限工作区 drafts 目录下的 .md/.txt 文件）')}
                {toggleRow('allowTestCommands', '自动允许固定检查命令（仅限 npm test、npm run build、git status 与 node 版本查询，不接受任意命令字符串）')}
              </div>
            </div>

            <div className="text-xs space-y-1" style={{ color: 'var(--muted)' }}>
              <div>工作区目录：<span style={{ fontFamily: 'monospace' }}>{form.workspaceDir || '-'}</span></div>
              <div>文件读写均被限制在此目录内，禁止读取 .env 与密钥文件</div>
            </div>

            <div className="space-y-2">
              <div className="text-sm font-medium" style={{ color: 'var(--text)' }}>外部 MCP 服务（高级 JSON 配置）</div>
              <textarea
                rows={5}
                className="input font-mono text-xs"
                value={mcpText}
                onChange={(e) => { setMcpText(e.target.value); if (mcpError) setMcpError(''); }}
                spellCheck={false}
              />
              {mcpError && <div className="text-xs" style={{ color: 'var(--danger)' }}>{mcpError}</div>}
              <div className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                <div>示例：<code>{'{"local-fs": {"command": "node", "args": ["D:/mcp/server.js"]}}'}</code></div>
                <div>外部 MCP 调用一律需人工在消息下方点击「批准执行」后才会运行</div>
              </div>
            </div>

            {error && <div className="text-xs" style={{ color: 'var(--danger)' }}>{error}</div>}
          </>
        )}
      </div>
    </Modal>
  );
}
