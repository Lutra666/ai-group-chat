import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Modal } from './Modal';
import { setAdminUnlockHandler } from '../utils/http';

export function AdminUnlockModal() {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const pendingRef = useRef<Promise<string | null> | null>(null);
  const pendingResolveRef = useRef<((value: string | null) => void) | null>(null);

  const finish = useCallback((value: string | null) => {
    const resolveFn = pendingResolveRef.current;
    pendingRef.current = null;
    pendingResolveRef.current = null;
    setOpen(false);
    setVerifying(false);
    setToken('');
    setError('');
    resolveFn?.(value);
  }, []);

  useEffect(() => {
    setAdminUnlockHandler(() => {
      if (!pendingRef.current) {
        pendingRef.current = new Promise<string | null>((resolve) => {
          pendingResolveRef.current = resolve;
        });
        setToken('');
        setError('');
        setOpen(true);
      }
      return pendingRef.current;
    });
    return () => {
      setAdminUnlockHandler(null);
      pendingResolveRef.current?.(null);
      pendingRef.current = null;
      pendingResolveRef.current = null;
    };
  }, []);

  const submit = async () => {
    const candidate = token.trim();
    if (!candidate || verifying) {
      if (!candidate) setError('令牌不正确或已失效，请重试');
      return;
    }
    setVerifying(true);
    setError('');
    try {
      const res = await fetch('/api/backup', { headers: { 'X-Admin-Token': candidate } });
      if (res.ok) {
        finish(candidate);
      } else {
        setError('令牌不正确或已失效，请重试');
        setVerifying(false);
      }
    } catch {
      setError('验证请求失败，请检查网络连接后重试');
      setVerifying(false);
    }
  };

  if (!open) return null;

  return (
    <Modal
      title="输入管理令牌以继续"
      subtitle="非本机访问安全验证"
      icon={<ShieldCheck size={17} />}
      onClose={() => finish(null)}
      maxWidth={460}
      footer={
        <>
          <button type="button" className="btn" onClick={() => finish(null)} disabled={verifying}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={submit}
            disabled={verifying || !token.trim()}
          >
            {verifying ? '验证中…' : '验证并继续'}
          </button>
        </>
      }
    >
      <div className="p-5">
        <p className="text-sm leading-relaxed m-0 mb-3.5" style={{ color: 'var(--muted)' }}>
          当前浏览器不是主机本机访问。为保护群设置与数据安全，此操作需要管理令牌。
        </p>
        <input
          type="password"
          className="input"
          placeholder="粘贴管理令牌（X-Admin-Token）"
          value={token}
          autoFocus
          onChange={(e) => { setToken(e.target.value); if (error) setError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
        />
        {error && (
          <div className="mt-2 text-xs" style={{ color: 'var(--danger)' }}>{error}</div>
        )}
        <div className="mt-3 text-[11.5px] leading-relaxed" style={{ color: 'var(--muted)' }}>
          获取方式：在主机电脑上打开 NEXUS 控制台按 F12，在 Console 执行
          <code style={{ display: 'block', marginTop: 3, wordBreak: 'break-all', color: 'var(--text)' }}>
            sessionStorage.getItem('nexus:adminToken')
          </code>
          或直接找群主索取管理令牌。
        </div>
      </div>
    </Modal>
  );
}
