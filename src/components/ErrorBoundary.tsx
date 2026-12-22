import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] 捕获界面异常：', error, info.componentStack);
  }

  handleRecover = () => {
    try {
      sessionStorage.removeItem('nexus:selectedRoomId');
    } catch {}
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--bg, #F3F1EC)',
          color: 'var(--text, #22242A)',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            maxWidth: 480,
            width: '100%',
            background: 'var(--panel, #FFFFFF)',
            borderRadius: 16,
            padding: '28px 28px 24px',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.08)',
            border: '1px solid var(--line, rgba(0,0,0,0.08))',
          }}
        >
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: '0 0 10px' }}>界面出现异常</h1>
          <p style={{ fontSize: 14, lineHeight: 1.6, margin: '0 0 18px', opacity: 0.8 }}>
            很抱歉，页面渲染时遇到问题。你的数据保存在服务端，可尝试恢复或重新加载页面。
          </p>
          <details style={{ fontSize: 12, marginBottom: 20, opacity: 0.85 }}>
            <summary style={{ cursor: 'pointer', userSelect: 'none' }}>查看错误详情</summary>
            <pre
              style={{
                marginTop: 8,
                padding: 10,
                borderRadius: 8,
                background: 'rgba(0,0,0,0.04)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                fontSize: 12,
              }}
            >
              {error.message || String(error)}
            </pre>
          </details>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 500,
                background: 'var(--accent, #1F2937)',
                color: 'var(--accent-text, #FFFFFF)',
              }}
            >
              重新加载页面
            </button>
            <button
              type="button"
              onClick={this.handleRecover}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: '1px solid var(--line, rgba(0,0,0,0.15))',
                cursor: 'pointer',
                fontSize: 13,
                background: 'transparent',
                color: 'inherit',
              }}
            >
              尝试恢复（清空选中状态并继续）
            </button>
          </div>
        </div>
      </div>
    );
  }
}
