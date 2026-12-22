import React, { useEffect, useRef, useState } from 'react';
import { Database, Download, ShieldCheck, Upload, X } from 'lucide-react';
import { useStore } from '../store';
import { apiFetch } from '../utils/http';

export function BackupModal({ onClose }: { onClose: () => void }) {
  const { activeRoom, activeRoomId, channels, members, messages, tasks, toast } = useStore();
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const roomId = activeRoom?.id || activeRoomId;
  const roomChannelIds = new Set(channels.filter((c) => c.roomId === roomId).map((c) => c.id));
  const memberCount = members.filter((m) => m.roomId === roomId).length;
  const messageCount = messages.filter((m) => m.roomId === roomId || roomChannelIds.has(m.channelId)).length;
  const taskCount = tasks.filter((t) => t.roomId === roomId || (t.channelId && roomChannelIds.has(t.channelId))).length;

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await apiFetch('/api/backup');
      if (!res.ok) throw new Error(`导出接口返回 ${res.status}`);
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `nexus-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('备份文件已导出');
    } catch (err: any) {
      toast(`导出备份失败：${err?.message || '网络错误'}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || importing) return;

    let parsed: any;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch {
      toast('文件解析失败，请选择有效的 JSON 备份文件', 'error');
      return;
    }

    setImporting(true);
    try {
      const res = await apiFetch('/api/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || `导入接口返回 ${res.status}`);
      }
      toast('已作为新空间恢复，即将刷新页面…');
      setTimeout(() => window.location.reload(), 600);
    } catch (err: any) {
      toast(`导入恢复失败：${err?.message || '未知错误'}`, 'error');
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div className="px-5 pt-4 pb-3 border-b flex items-start justify-between gap-4" style={{ borderColor: 'var(--line)' }}>
          <div>
            <div className="font-bold text-base flex items-center gap-2">
              <Database size={18} color="var(--accent)" />
              备份与恢复
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
              导出完整空间快照，或将备份恢复为全新工作空间
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-sm" title="关闭" type="button">
            <X size={17} />
          </button>
        </div>

        {/* 内容区 */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* 版本与统计卡片 */}
          <div className="card-elev p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="chip chip-lime font-mono">NEXUS V3.1.0</span>
              <span className="text-xs" style={{ color: 'var(--dim)' }}>本地持久化数据</span>
            </div>
            <div className="text-sm font-semibold mb-3">
              当前空间：{activeRoom?.name || '未命名空间'}
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="surface p-3 text-center">
                <div className="text-lg font-bold" style={{ color: 'var(--accent)' }}>{memberCount}</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>成员</div>
              </div>
              <div className="surface p-3 text-center">
                <div className="text-lg font-bold" style={{ color: 'var(--accent2)' }}>{messageCount}</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>消息</div>
              </div>
              <div className="surface p-3 text-center">
                <div className="text-lg font-bold" style={{ color: 'var(--warn)' }}>{taskCount}</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>任务</div>
              </div>
            </div>
          </div>

          {/* 导出备份 */}
          <div className="surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-sm flex items-center gap-2 mb-1">
                  <Download size={15} color="var(--accent)" />
                  导出备份
                </div>
                <p className="text-xs m-0" style={{ color: 'var(--muted)' }}>
                  包含房间、频道、成员配置（密钥已脱敏）、消息与任务
                </p>
              </div>
              <button onClick={handleExport} disabled={exporting} className="btn btn-primary flex-shrink-0" type="button">
                <Download size={15} />
                {exporting ? '导出中…' : '导出备份'}
              </button>
            </div>
          </div>

          {/* 导入恢复 */}
          <div className="surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-sm flex items-center gap-2 mb-1">
                  <Upload size={15} color="var(--accent2)" />
                  导入恢复
                </div>
                <p className="text-xs m-0" style={{ color: 'var(--muted)' }}>
                  导入不会覆盖现有数据，会新建一个恢复空间
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                className="btn btn-ghost flex-shrink-0"
                type="button"
              >
                <Upload size={15} />
                {importing ? '恢复中…' : '选择文件导入'}
              </button>
            </div>
            <div className="flex items-center gap-1.5 mt-3 text-[11px]" style={{ color: 'var(--dim)' }}>
              <ShieldCheck size={13} />
              恢复完成后页面将自动刷新生效
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
