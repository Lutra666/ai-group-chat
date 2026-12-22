import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { apiFetch } from '../utils/http';

type AuthStatus = 'idle' | 'waiting' | 'success' | 'error' | 'cancelled';
interface AuthState {
  status: AuthStatus;
  authUrl: string | null;
  message: string;
  startedAt: string | null;
}

export function QoderAuthCard() {
  const [state, setState] = useState<AuthState>({ status: 'idle', authUrl: null, message: '', startedAt: null });
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waitingSinceRef = useRef<number>(Date.now());
  const mountedRef = useRef(true);

  const stopPolling = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const applyState = (next: AuthState | undefined) => {
    if (!next) return;
    if (next.status === 'waiting' && state.status !== 'waiting') {
      waitingSinceRef.current = Date.now();
    }
    if (next.status !== 'waiting') stopPolling();
    setState(next);
  };

  const pollStatus = async () => {
    try {
      const res = await apiFetch('/api/qoder/login/status');
      const data = await res.json();
      if (!mountedRef.current || !data?.state) return;
      if (data.state.status !== 'waiting') {
        stopPolling();
        setState(data.state);
      } else {
        setState(data.state);
        setNowTick(Date.now());
      }
    } catch { /* 网络抖动忽略，下一轮重试 */ }
  };

  const startPolling = () => {
    stopPolling();
    timerRef.current = setInterval(pollStatus, 1200);
  };

  useEffect(() => {
    mountedRef.current = true;
    // 若后端已有进行中的登录或历史状态，同步一次
    apiFetch('/api/qoder/login/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!mountedRef.current || !d?.state) return;
        setState(d.state);
        if (d.state.status === 'waiting') {
          waitingSinceRef.current = Date.now();
          startPolling();
        }
      })
      .catch(() => {});
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, []);

  const startLogin = async () => {
    setRequestError('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/qoder/login/start', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || '启动登录失败');
      waitingSinceRef.current = Date.now();
      setNowTick(Date.now());
      setState(data.state);
      if (data.state?.status === 'waiting') startPolling();
    } catch (e: any) {
      setRequestError(e?.message || '网络请求失败');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const cancelLogin = async () => {
    stopPolling();
    setBusy(true);
    try {
      const res = await apiFetch('/api/qoder/login/cancel', { method: 'POST' });
      const data = await res.json();
      if (data?.state) setState(data.state);
      else setState((s) => ({ ...s, status: 'cancelled', message: '已取消登录授权' }));
    } catch {
      setState((s) => ({ ...s, status: 'cancelled', message: '已取消登录授权' }));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const isWaiting = state.status === 'waiting';
  const slowUrl = isWaiting && !state.authUrl && nowTick - waitingSinceRef.current >= 5000;

  return (
    <div className="surface" style={{ padding: 14, borderRadius: 'var(--radius)', border: '1px solid var(--line)' }}>
      <div className="space-y-1 mb-3">
        <div className="font-semibold text-xs" style={{ color: 'var(--text)' }}>Qoder CN CLI 独立登录</div>
        <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--muted)' }}>
          桌面版登录态与 CLI 隔离。点击下方按钮生成官方授权链接，在浏览器确认一次即可长期使用。
        </div>
      </div>

      {!isWaiting && state.status !== 'success' && (
        <div className="space-y-2">
          <button onClick={startLogin} disabled={busy} className="btn btn-sm btn-primary">
            {busy ? <Loader2 size={13} className="spin" /> : null} 一键获取授权链接
          </button>
          {(requestError || state.message) && (state.status === 'error' || state.status === 'cancelled' || requestError) && (
            <div className="text-[11px] leading-relaxed" style={{ color: state.status === 'error' || requestError ? 'var(--danger)' : 'var(--muted)' }}>
              {requestError || state.message}
            </div>
          )}
        </div>
      )}

      {isWaiting && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--accent)' }}>
            <Loader2 size={14} className="spin" /> 等待浏览器授权…
          </div>
          {state.authUrl ? (
            <>
              <div className="truncate text-[11px] font-mono" title={state.authUrl} style={{ color: 'var(--dim)', maxWidth: '100%' }}>
                <a href={state.authUrl} target="_blank" rel="noreferrer" className="underline" style={{ color: 'var(--accent)' }}>
                  {state.authUrl}
                </a>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={() => window.open(state.authUrl!, '_blank', 'noopener')} className="btn btn-sm btn-primary">
                  <ExternalLink size={12} /> 打开浏览器授权
                </button>
                <button onClick={cancelLogin} disabled={busy} className="btn btn-sm">取消</button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-[11px]" style={{ color: 'var(--dim)' }}>
                {slowUrl ? '正在向 Qoder 申请授权链接…' : '正在准备授权链接，请稍候…'}
              </span>
              <button onClick={cancelLogin} disabled={busy} className="btn btn-sm">取消</button>
            </div>
          )}
        </div>
      )}

      {state.status === 'success' && (
        <div className="space-y-2">
          <div className="flex items-start gap-2 text-xs leading-relaxed" style={{ color: 'var(--accent2)' }}>
            <CheckCircle2 size={15} className="flex-shrink-0 mt-0.5" />
            <span>授权成功！现在可点击下方「添加本机智能体」把 Qoder CN 接入群聊。</span>
          </div>
          <button onClick={startLogin} disabled={busy} className="btn btn-sm">重新授权</button>
        </div>
      )}
    </div>
  );
}
