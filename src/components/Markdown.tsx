import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import { copyText } from '../utils/http';
import { useStore } from '../store';

function textOf(node: any): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node.props?.children !== undefined) return textOf(node.props.children);
  return '';
}

function PreBlock({ children }: any) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toast } = useStore();
  const code = textOf(children).replace(/\n$/, '');

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const copy = async () => {
    const ok = await copyText(code);
    toast(ok ? '已复制' : '复制失败，请手动选择复制', ok ? 'ok' : 'error');
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div style={{ position: 'relative' }}>
      <button onClick={copy} className="btn btn-sm" style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(128,128,128,0.2)', color: 'var(--code-text)', borderColor: 'rgba(128,128,128,0.3)', zIndex: 2 }}>
        {copied ? <Check size={12} color="var(--accent)" /> : <Copy size={12} />}
        {copied ? '已复制' : '复制'}
      </button>
      <pre>{children}</pre>
    </div>
  );
}

export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  return (
    <div className={`md-body ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: PreBlock,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
        }}
      >
        {text || ''}
      </ReactMarkdown>
    </div>
  );
}
