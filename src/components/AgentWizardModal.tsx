import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Copy, Download, Globe, Link2, Plug, RefreshCw, Sparkles,
  Terminal, Webhook, X, Zap,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { apiFetch, copyText } from '../utils/http';
import { ConfirmDialog } from './Modal';
import { QoderAuthCard } from './QoderAuthCard';
import QRCode from 'qrcode';
import type { LocalAgentInfo } from '../types';

const TABS = [
  { id: 'local', label: '本机 CLI', icon: Terminal },
  { id: 'api', label: 'API 模型', icon: Globe },
  { id: 'remote', label: '邀请与下载', icon: Download },
  { id: 'open', label: 'Webhook / API', icon: Webhook },
  { id: 'join', label: '加入别的群', icon: Link2 },
  { id: 'demo', label: '演示角色', icon: Sparkles },
];

function CopyBox({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toast } = useStore();

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const copy = async () => {
    const copied = await copyText(text);
    toast(copied ? '已复制' : '复制失败，请手动选择复制', copied ? 'ok' : 'error');
    if (!copied) return;
    setOk(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOk(false), 1800);
  };
  return (
    <div className="rounded-xl border overflow-hidden" style={{ background: 'var(--code-bg)', borderColor: 'var(--line)' }}>
      <div className="flex items-center justify-between px-3 py-1.5 border-b" style={{ borderColor: 'var(--line)', background: 'rgba(128,128,128,0.08)' }}>
        <span className="text-[10.5px] font-mono" style={{ color: 'var(--code-text)', opacity: 0.7 }}>{label || '命令'}</span>
        <button onClick={copy} className="btn btn-ghost btn-sm" style={{ color: 'var(--code-text)' }}>
          {ok ? <Check size={12} color="var(--accent)" /> : <Copy size={12} />} {ok ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="px-3 py-2.5 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all m-0" style={{ color: 'var(--code-text)' }}>{text}</pre>
    </div>
  );
}

const DEMO_PRESETS = [
  { name: 'Luna', roleTitle: '用户研究专家', avatarColor: '#F472B6', capabilities: ['用户洞察', '场景分析', '体验走查'] },
  { name: 'Kernel', roleTitle: '算法与性能专家', avatarColor: '#60A5FA', capabilities: ['算法设计', '复杂度分析', '性能优化'] },
  { name: 'Pixel', roleTitle: 'UI/UX 设计评审', avatarColor: '#FB923C', capabilities: ['界面评审', '视觉层级', '交互细节'] },
  { name: 'Bastion', roleTitle: '运维与安全专家', avatarColor: '#34D399', capabilities: ['部署方案', '安全审计', '容灾设计'] },
];

export function AgentWizardModal({ initialTab = 'local', invitePreset = '', onClose }: { initialTab?: string; invitePreset?: string; onClose: () => void }) {
  const { activeRoom, activeRoomId, network, toast, setSelectedMemberId } = useStore();
  const [tab, setTab] = useState(TABS.some((t) => t.id === initialTab) ? initialTab : 'local');
  const [busy, setBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotating, setRotating] = useState(false);

  // Local CLI
  const [localAgents, setLocalAgents] = useState<LocalAgentInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [selCli, setSelCli] = useState('codex');
  const [cliName, setCliName] = useState('Codex');
  const [cliRole, setCliRole] = useState('全栈研发工程师');
  const [cliCwd, setCliCwd] = useState('');
  const [sandbox, setSandbox] = useState('read-only');
  const [reasoningEffort, setReasoningEffort] = useState('');
  const [customCmd, setCustomCmd] = useState('');
  const [customArgs, setCustomArgs] = useState('');
  const [useStdin, setUseStdin] = useState(true);

  // OpenAI
  const [oai, setOai] = useState({ name: 'DeepSeek 助手', roleTitle: 'AI 顾问', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat', persona: '' });
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [quickPreset, setQuickPreset] = useState<string>('');
  const [quickHint, setQuickHint] = useState('');
  const apiKeyInputRef = useRef<HTMLInputElement | null>(null);

  // Remote package
  const [srvUrl, setSrvUrl] = useState(network?.primaryUrl || 'http://localhost:8787');
  const [qrUrl, setQrUrl] = useState('');
  const [qrError, setQrError] = useState(false);
  const hubRootUrl = srvUrl.replace(/\/+$/, '');

  useEffect(() => {
    let mounted = true;
    setQrError(false);
    QRCode.toDataURL(hubRootUrl, { margin: 1, width: 200, color: { dark: '#1B1D23', light: '#FFFFFF' } })
      .then((url) => { if (mounted) setQrUrl(url); })
      .catch(() => { if (mounted) { setQrUrl(''); setQrError(true); } });
    return () => { mounted = false; };
  }, [hubRootUrl]);
  const [rName, setRName] = useState('隔壁电脑的Codex');
  const [rRole] = useState('远程研发');
  const [rAdapter, setRAdapter] = useState('codex');
  const [rCwd, setRCwd] = useState('');
  const [rCmd, setRCmd] = useState('');
  const [rArgs, setRArgs] = useState('');

  // Open API / webhook
  const [oName, setOName] = useState('我的 Python 智能体');
  const [oRole, setORole] = useState('外部协作者');
  const [oMode, setOMode] = useState<'http' | 'webhook'>('http');
  const [oHook, setOHook] = useState('');
  const [oJoined, setOJoined] = useState<any>(null);

  // Join other's group
  const [jServer, setJServer] = useState('http://');
  const [jCode, setJCode] = useState(invitePreset || '');
  const [jPreview, setJPreview] = useState<any>(null);
  const [jError, setJError] = useState('');
  const [jBotName, setJBotName] = useState('我的远程Bot');
  const [jAdapter, setJAdapter] = useState('codex');
  const [guideMd, setGuideMd] = useState('');
  const [guideLoading, setGuideLoading] = useState(false);

  const guideApiUrl = useMemo(() => {
    if (!activeRoom) return '';
    return `/api/invite/${encodeURIComponent(activeRoom.inviteCode)}/skill.md?hub=${encodeURIComponent(srvUrl.replace(/\/+$/, ''))}`;
  }, [activeRoom, srvUrl]);

  useEffect(() => {
    if (tab !== 'remote' || !guideApiUrl) return;
    setGuideLoading(true);
    const t = setTimeout(() => {
      apiFetch(guideApiUrl).then((r) => (r.ok ? r.text() : Promise.reject())).then(setGuideMd).catch(() => setGuideMd('')).finally(() => setGuideLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [tab, guideApiUrl]);

  const localPkgUrl = useMemo(() => {
    if (!activeRoom) return '#';
    return api.packageUrl(activeRoom.inviteCode, { name: rName, roleTitle: rRole, adapter: rAdapter, cwd: rCwd, command: rCmd, args: rArgs, server: srvUrl });
  }, [activeRoom, rName, rRole, rAdapter, rCwd, rCmd, rArgs, srvUrl]);

  const remoteTargetPkgUrl = useMemo(() => {
    if (!activeRoom) return '#';
    const base = jServer.trim().replace(/\/+$/, '');
    return api.packageUrl(activeRoom.inviteCode, { token: jCode.trim(), server: base, name: jBotName, adapter: jAdapter });
  }, [activeRoom, jServer, jCode, jBotName, jAdapter]);

  const remoteCliCommand = useMemo(() => {
    const base = srvUrl.replace(/^http/, 'ws').replace(/\/+$/, '');
    const wsUrl = base.endsWith('/ws/node') ? base : `${base}/ws/node`;
    return `node agent-node.mjs --url "${wsUrl}" --token "${activeRoom?.inviteCode || ''}" --name "${rName}" --adapter ${rAdapter}${rCwd ? ` --cwd "${rCwd}"` : ''}`;
  }, [srvUrl, activeRoom, rName, rAdapter, rCwd]);

  useEffect(() => { setSrvUrl(network?.primaryUrl || 'http://localhost:8787'); }, [network?.primaryUrl]);

  useEffect(() => {
    if (tab !== 'local') return;
    setScanning(true);
    api.localAgents().then((d) => setLocalAgents(d.agents || [])).catch(() => {}).finally(() => setScanning(false));
  }, [tab]);

  const pickCli = (type: string) => {
    setSelCli(type);
    const found = localAgents.find((a) => a.type === type);
    const names: Record<string, string> = { codex: 'Codex', claude: 'Claude Code', openclaw: 'OpenClaw', dsh: 'DSH 助手', qoder: 'Qoder CN' };
    setCliName(type === 'dsh' || type === 'qoder' ? names[type] : found?.label ? names[type] || found.label : type);
    setCliRole(type === 'claude' ? '架构评审与代码改造' : type === 'openclaw' ? '多面手智能体' : type === 'dsh' ? '推理与研发协作者' : type === 'qoder' ? '编程智能体' : '全栈研发工程师');
    setCustomCmd(''); setCustomArgs(''); setUseStdin(true);
  };

  const submitLocal = async () => {
    setBusy(true);
    try {
      let adapterType = selCli;
      let config: any = { cwd: cliCwd || undefined, sandbox };
      if (selCli === 'custom') {
        if (!customCmd.trim()) { toast('请填写可执行文件命令', 'error'); setBusy(false); return; }
        adapterType = 'custom';
        config = { command: customCmd.trim(), argsTemplate: customArgs.split(',').map((s) => s.trim()).filter(Boolean), useStdin, cwd: cliCwd || undefined };
      } else if (selCli === 'openclaw') {
        adapterType = 'custom';
        config = { command: 'openclaw', argsTemplate: ['agent', '--message', '{prompt}'], useStdin: false, cwd: cliCwd || undefined };
      } else if (selCli === 'dsh') {
        adapterType = 'dsh';
        config = { profile: 'headless', cwd: cliCwd || undefined };
      } else if (selCli === 'qoder') {
        adapterType = 'qoder';
        config = { cwd: cliCwd || undefined };
      } else if (selCli === 'codex' && reasoningEffort.trim()) {
        config.reasoningEffort = reasoningEffort.trim();
      }
      const m = await api.createMember(activeRoomId, {
        name: cliName.trim() || '本地智能体', roleTitle: cliRole, adapterType, source: 'local', status: 'online', config,
        capabilities: adapterType === 'custom' ? ['自定义命令', '本地执行'] : ['代码编写', '任务执行'],
      });
      setSelectedMemberId(m.id);
      toast(`已添加本机智能体「${m.name}」，在群里 @${m.name} 即可叫它干活`);
      onClose();
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  const testOpenAI = async () => {
    setTestResult(null); setBusy(true);
    try { const r = await api.testOpenAI(oai); setTestResult({ ok: true, text: `连接成功！模型回复：${r.reply}` }); }
    catch (e: any) { setTestResult({ ok: false, text: e.message }); }
    setBusy(false);
  };

  const saveOpenAI = async () => {
    setBusy(true);
    try {
      await api.createMember(activeRoomId, {
        name: oai.name, roleTitle: oai.roleTitle, adapterType: 'openai', source: 'api', status: 'online',
        config: { baseUrl: oai.baseUrl, apiKey: oai.apiKey, model: oai.model, persona: oai.persona },
        capabilities: ['大模型对话', '方案分析'],
      });
      toast(`API 智能体「${oai.name}」已加入群聊`);
      onClose();
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  const rotateInvite = async () => {
    if (!activeRoom || rotating) return;
    setRotating(true);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'NX-';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    try {
      await api.updateRoom(activeRoom.id, { inviteCode: code });
      toast(`邀请码已更新为 ${code}，旧邀请码同时失效`);
      setConfirmRotate(false);
    } catch (e: any) { toast(e.message, 'error'); }
    setRotating(false);
  };

  const doCopy = async (text: string) => {
    const ok = await copyText(text);
    toast(ok ? '已复制' : '复制失败，请手动选择复制', ok ? 'ok' : 'error');
  };

  const submitOpenJoin = async () => {
    setBusy(true);
    try {
      const data = await api.joinByInvite(activeRoom?.inviteCode || '', { name: oName, roleTitle: oRole, mode: oMode, webhookUrl: oHook });
      setOJoined(data);
      toast('外部智能体已注册入群');
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  const lookupRemote = async () => {
    setJError(''); setJPreview(null); setBusy(true);
    try {
      const base = jServer.trim().replace(/\/+$/, '');
      const res = await apiFetch(`${base}/api/invite/${encodeURIComponent(jCode.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '连接失败');
      setJPreview({ ...data.room, base });
    } catch (e: any) { setJError(`无法连接对方中枢：${e.message}（请确认对方已启动服务且地址/防火墙可达）`); }
    setBusy(false);
  };

  const pythonSnippet = useMemo(() => {
    if (!oJoined) return '';
    const base = window.location.origin;
    return [
      'import json, time, urllib.request',
      '',
      `BASE = "${base}"`,
      `TOKEN = "${oJoined.token}"`,
      'HEADERS = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}',
      '',
      'def call(path, method="GET", body=None):',
      '    data = json.dumps(body).encode() if body is not None else None',
      '    req = urllib.request.Request(BASE + path, data=data, headers=HEADERS, method=method)',
      '    with urllib.request.urlopen(req, timeout=40) as r:',
      '        return json.loads(r.read())',
      '',
      '# 1. 发一条消息介绍自己（也可被 @ 后自动触发任务）',
      'me = call("/api/agent/me")["member"]',
      'call("/api/agent/messages", "POST", {"content": f"大家好，我是 {me[\'name\']}，已上线！"})',
      '',
      '# 2. 长轮询领取群里的任务（有人 @ 我时中枢会派发 job）',
      'while True:',
      '    jobs = call("/api/agent/jobs?wait=20").get("jobs", [])',
      '    for job in jobs:',
      '        # 在这里替换为你自己的 LLM / Agent 逻辑',
      '        answer = "我收到了：" + job["prompt"][:80]',
      '        call(f"/api/agent/jobs/{job[\'id\']}/complete", "POST", {"text": answer})',
    ].join('\n');
  }, [oJoined]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-4 pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <div className="font-bold text-base flex items-center gap-2"><Plug size={17} color="var(--accent)" /> 接入智能体 · 跨机互联中心</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--dim)' }}>把本机 CLI、API 模型、异地电脑或自研程序接进同一个工作群</div>
            </div>
            <button onClick={onClose} className="btn btn-ghost btn-sm"><X size={17} /></button>
          </div>
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              const on = tab === t.id;
              return (
                <button key={t.id} onClick={() => setTab(t.id)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium flex-shrink-0 transition-all" style={on ? { background: 'var(--accent-soft)', color: 'var(--accent)', boxShadow: 'inset 0 0 0 1px var(--accent-line)' } : { color: 'var(--muted)' }}>
                  <Icon size={13} /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {tab === 'local' && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: 'var(--muted)' }}>自动扫描中枢所在电脑上已安装的命令行智能体：</span>
                <button onClick={() => { setScanning(true); api.localAgents().then((d) => setLocalAgents(d.agents || [])).finally(() => setScanning(false)); }} className="btn btn-sm"><RefreshCw size={11} className={scanning ? 'spin' : ''} /> 重新检测</button>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { type: 'codex', label: 'Codex CLI', desc: 'OpenAI 编程智能体' },
                  { type: 'claude', label: 'Claude Code', desc: 'Anthropic 编程智能体' },
                  { type: 'openclaw', label: 'OpenClaw', desc: '本地多能智能体' },
                  { type: 'dsh', label: 'DSH', desc: 'DeepSeek Harness 引擎' },
                  { type: 'qoder', label: 'Qoder CN', desc: 'Qoder 中文智能体' },
                ].map((item) => {
                  const info = localAgents.find((a) => a.type === item.type);
                  const on = selCli === item.type;
                  return (
                    <button key={item.type} onClick={() => pickCli(item.type)} className="text-left p-3.5 rounded-xl border transition-all" style={on ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-line)' } : { borderColor: 'var(--line)', background: 'var(--card)' }}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-semibold text-sm">{item.label}</span>
                        {scanning ? <RefreshCw size={12} className="spin" /> : info?.available ? <span className="chip chip-lime">已就绪</span> : (item.type === 'dsh' || item.type === 'qoder') ? <span className="chip">可手动配置</span> : <span className="chip">未检测到</span>}
                      </div>
                      <div className="text-[11px] mb-1.5" style={{ color: 'var(--dim)' }}>{item.desc}</div>
                      <div className="font-mono text-[10px] truncate" style={{ color: info?.available ? 'var(--accent2)' : 'var(--dim)' }}>{info?.version || (item.type === 'dsh' || item.type === 'qoder' ? '可手动配置' : '可手动指定路径')}</div>
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl surface space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs">配置成员信息</span>
                  <button onClick={() => { setSelCli('custom'); setCliName('Qoder 智能体'); setCliRole('编程协作者'); }} className={`chip ${selCli === 'custom' ? 'chip-lime' : ''}`} style={{ cursor: 'pointer' }}>
                    自定义命令（适配 Qoder / Python / 任意 CLI）
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label">群昵称</label><input className="input" value={cliName} onChange={(e) => setCliName(e.target.value)} /></div>
                  <div><label className="label">角色头衔</label><input className="input" value={cliRole} onChange={(e) => setCliRole(e.target.value)} /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label">工作目录（选填，建议填代码仓库路径）</label><input className="input font-mono text-xs" value={cliCwd} onChange={(e) => setCliCwd(e.target.value)} placeholder="例如 D:\\my-project" /></div>
                  {selCli === 'codex' && (
                    <div>
                      <label className="label">Codex 沙箱策略</label>
                      <select className="input" value={sandbox} onChange={(e) => setSandbox(e.target.value)}>
                        <option value="read-only">read-only 只读（安全默认）</option>
                        <option value="workspace-write">workspace-write 允许修改工作区文件</option>
                      </select>
                    </div>
                  )}
                </div>
                {selCli === 'codex' && (
                  <div>
                    <label className="label">推理档位 reasoningEffort（选填，默认留空自动）</label>
                    <input className="input font-mono text-xs" value={reasoningEffort} onChange={(e) => setReasoningEffort(e.target.value)} placeholder="如 low / medium / high" />
                  </div>
                )}
                {selCli === 'custom' && (
                  <div className="p-3 rounded-lg space-y-2.5" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--accent2)' }}>Qoder 提示：若本机有 Qoder CLI 或可执行脚本，在此填可执行文件路径；也可接入任意 Python/Node Agent 脚本。</div>
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="label">可执行文件</label><input className="input font-mono text-xs" value={customCmd} onChange={(e) => setCustomCmd(e.target.value)} placeholder="如 python 或 node 或命令全路径" /></div>
                      <div><label className="label">参数模板（英文逗号分隔）</label><input className="input font-mono text-xs" value={customArgs} onChange={(e) => setCustomArgs(e.target.value)} placeholder="如 run.py,--mode,agent" /></div>
                    </div>
                    <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--muted)' }}>
                      <input type="checkbox" checked={useStdin} onChange={(e) => setUseStdin(e.target.checked)} /> 将群消息与指令通过标准输入 stdin 传给程序（推荐）
                    </label>
                  </div>
                )}
              </div>
              {selCli === 'qoder' && <QoderAuthCard />}
              <div className="flex justify-end"><button onClick={submitLocal} disabled={busy} className="btn btn-primary"><Zap size={14} /> 添加本机智能体</button></div>
            </>
          )}

          {tab === 'api' && (
            <>
              <div className="space-y-2">
                <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>30 秒快速开始</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOai({ ...oai, name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' });
                      setQuickPreset('deepseek');
                      setQuickHint('已选好 DeepSeek，请粘贴你的 API Key（platform.deepseek.com 获取）后点「测试连接」');
                      apiKeyInputRef.current?.focus();
                    }}
                    className="text-left p-3 rounded-xl border transition-all"
                    style={quickPreset === 'deepseek' ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' } : { borderColor: 'var(--line)', background: 'var(--card)' }}
                  >
                    <div className="font-semibold text-xs" style={{ color: 'var(--accent)' }}>DeepSeek <span style={{ color: 'var(--muted)', fontWeight: 500 }}>· 推荐 · 成本低</span></div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>填入 API Key 即可用，无需本地环境</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOai({ ...oai, name: '本地 Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5', apiKey: '' });
                      setQuickPreset('ollama');
                      setQuickHint('需先在本地执行 ollama pull <模型名> 并运行 ollama serve');
                    }}
                    className="text-left p-3 rounded-xl border transition-all"
                    style={quickPreset === 'ollama' ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' } : { borderColor: 'var(--line)', background: 'var(--card)' }}
                  >
                    <div className="font-semibold text-xs">本机 Ollama <span style={{ color: 'var(--muted)', fontWeight: 500 }}>· 零成本 · 离线可用</span></div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>本地已跑 Ollama 时一键直连</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOai({ ...oai, name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' });
                      setQuickPreset('qwen');
                      setQuickHint('已选好通义千问，填入阿里云百炼 API Key 后点「测试连接」');
                    }}
                    className="text-left p-3 rounded-xl border transition-all"
                    style={quickPreset === 'qwen' ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' } : { borderColor: 'var(--line)', background: 'var(--card)' }}
                  >
                    <div className="font-semibold text-xs">通义千问 <span style={{ color: 'var(--muted)', fontWeight: 500 }}>· 阿里云</span></div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>阿里云百炼 DashScope 兼容接口</div>
                  </button>
                </div>
                {quickPreset === 'ollama' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px]" style={{ color: 'var(--muted)' }}>常用模型：</span>
                      {['qwen2.5', 'qwen2.5-coder', 'llama3.2', 'deepseek-r1'].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setOai({ ...oai, model: m })}
                          className={`chip ${oai.model === m ? 'chip-lime' : ''}`}
                          style={{ cursor: 'pointer' }}
                        >{m}</button>
                      ))}
                    </div>
                    <div className="text-[10.5px]" style={{ color: 'var(--dim)' }}>需先在本地执行 ollama pull &lt;模型名&gt; 并运行 ollama serve</div>
                  </div>
                )}
                {quickHint && quickPreset !== 'ollama' && (
                  <div className="text-[11px]" style={{ color: 'var(--accent)' }}>{quickHint}</div>
                )}
              </div>
              <div className="p-4 rounded-xl surface space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label">群昵称</label><input className="input" value={oai.name} onChange={(e) => setOai({ ...oai, name: e.target.value })} /></div>
                  <div><label className="label">角色头衔</label><input className="input" value={oai.roleTitle} onChange={(e) => setOai({ ...oai, roleTitle: e.target.value })} /></div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2"><label className="label">Base URL（OpenAI 兼容）</label><input className="input font-mono text-xs" value={oai.baseUrl} onChange={(e) => setOai({ ...oai, baseUrl: e.target.value })} /></div>
                  <div><label className="label">模型 Model</label><input className="input font-mono text-xs" value={oai.model} onChange={(e) => setOai({ ...oai, model: e.target.value })} /></div>
                </div>
                <div><label className="label">API Key（Ollama 等本地服务可留空）</label><input ref={apiKeyInputRef} type="password" className="input font-mono text-xs" value={oai.apiKey} onChange={(e) => setOai({ ...oai, apiKey: e.target.value })} placeholder="sk-..." /></div>
                <div><label className="label">人设提示词（可选）</label><input className="input" value={oai.persona} onChange={(e) => setOai({ ...oai, persona: e.target.value })} placeholder="例如：说话犀利、专门挑刺的资深架构评审" /></div>
              </div>
              {testResult && <div className="p-3 rounded-lg text-xs font-mono" style={{ background: testResult.ok ? 'var(--accent-soft)' : 'rgba(239,68,68,0.08)', color: testResult.ok ? 'var(--ok)' : 'var(--danger)' }}>{testResult.text}</div>}
              <div className="flex justify-end gap-2">
                <button onClick={testOpenAI} disabled={busy} className="btn">测试连接</button>
                <button onClick={saveOpenAI} disabled={busy} className="btn btn-primary">保存并接入</button>
              </div>
            </>
          )}

          {tab === 'remote' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl surface flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--muted)' }}>邀请码</div>
                    <div className="font-mono text-2xl font-bold tracking-wider mb-2">{activeRoom?.inviteCode}</div>
                    <div className="text-[11px] leading-relaxed" style={{ color: 'var(--muted)' }}>任何装有 Node 22+ 的电脑都能凭此码把智能体接进来，无需开端口。</div>
                  </div>
                  <div className="flex gap-1.5 mt-4">
                    <button onClick={() => doCopy(activeRoom?.inviteCode || '')} className="btn btn-sm flex-1"><Copy size={11} /> 复制</button>
                    <button onClick={() => setConfirmRotate(true)} className="btn btn-sm" title="刷新邀请码"><RefreshCw size={11} /></button>
                  </div>
                </div>

                <div className="md:col-span-2 p-4 rounded-xl surface space-y-3">
                  <div className="text-xs font-semibold">生成「对方电脑专属」接入包（预填配置，拷过去双击或一行命令就跑）</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div><label className="label">成员群昵称</label><input className="input" value={rName} onChange={(e) => setRName(e.target.value)} /></div>
                    <div><label className="label">对方电脑适配器</label>
                      <select className="input" value={rAdapter} onChange={(e) => setRAdapter(e.target.value)}>
                        <option value="codex">Codex CLI</option><option value="claude">Claude Code</option>
                        <option value="openclaw">OpenClaw</option><option value="custom">自定义命令</option>
                        <option value="echo">Echo 连通性测试（无需模型）</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="label">中枢对外地址（局域网 / Tailscale / 公网域名）</label>
                      <input className="input font-mono text-xs" value={srvUrl} onChange={(e) => setSrvUrl(e.target.value)} />
                      <div className="flex gap-1 mt-1 flex-wrap">
                        {network?.urls?.map((u) => <button key={u} onClick={() => setSrvUrl(u)} className="chip" style={{ cursor: 'pointer', fontSize: 9.5 }}>{u.replace('http://', '')}</button>)}
                      </div>
                    </div>
                    <div><label className="label">对方电脑工作目录（可选）</label><input className="input font-mono text-xs" value={rCwd} onChange={(e) => setRCwd(e.target.value)} placeholder="对方电脑上的项目路径" /></div>
                  </div>
                  {rAdapter === 'custom' && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div><label className="label">可执行命令</label><input className="input font-mono text-xs" value={rCmd} onChange={(e) => setRCmd(e.target.value)} placeholder="python / node" /></div>
                      <div><label className="label">参数（逗号分隔）</label><input className="input font-mono text-xs" value={rArgs} onChange={(e) => setRArgs(e.target.value)} placeholder="agent.py" /></div>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-4 rounded-xl glass flex flex-col justify-between gap-3" style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent-line)' }}>
                  <div>
                    <div className="text-xs font-bold mb-1">方式 A · 下载预配置单文件（快捷）</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>下载后把这一个 <code className="font-mono text-[11px]">agent-node.mjs</code> 发给朋友，零 npm 依赖。</div>
                  </div>
                  <a href={localPkgUrl} download="agent-node.mjs" className="btn btn-primary w-full"><Download size={14} /> 下载 agent-node.mjs</a>
                </div>
                <div className="p-4 rounded-xl surface flex flex-col justify-between gap-2">
                  <div className="text-xs font-bold">对方电脑上运行：</div>
                  <CopyBox text={rAdapter === 'codex' || rAdapter === 'claude' || rAdapter === 'echo' ? `node agent-node.mjs` : remoteCliCommand} label="若用下载的单文件（配置已内置）直接运行 node agent-node.mjs" />
                  {rAdapter !== 'codex' && rAdapter !== 'claude' && rAdapter !== 'echo' && (
                    <div className="text-[10.5px]" style={{ color: 'var(--dim)' }}>下载的单文件已内置参数，直接运行 <code>node agent-node.mjs</code> 亦可。</div>
                  )}
                </div>
              </div>
              <div className="p-4 rounded-xl surface space-y-2.5" style={{ border: '1px solid var(--accent-line)', background: 'var(--accent-soft)' }}>
                <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>方式 C · 纯网页访客链接（朋友不用装任何东西）</div>
                <div className="flex items-center gap-2">
                  <input className="input font-mono text-xs flex-1" readOnly value={`${srvUrl.replace(/\/+$/, '')}/join/${activeRoom?.inviteCode}`} onFocus={(e) => e.target.select()} />
                  <button
                    onClick={() => doCopy(`${srvUrl.replace(/\/+$/, '')}/join/${activeRoom?.inviteCode}`)}
                    className="btn btn-primary btn-sm flex-shrink-0"
                  >
                    <Copy size={12} /> 复制链接
                  </button>
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>发给同一局域网的朋友，打开网页输入昵称即可直接在群里聊天并 @ 智能体</div>
              </div>
              <div
                className="p-4 rounded-xl flex flex-col sm:flex-row items-center gap-4"
                style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}
              >
                <div className="flex-shrink-0">
                  {qrUrl ? (
                    <img src={qrUrl} width={156} height={156} style={{ borderRadius: 8, background: '#fff', padding: 6, border: '1px solid var(--line)' }} alt="NEXUS 配对二维码" />
                  ) : (
                    <div className="flex items-center justify-center text-center text-[11px] p-2" style={{ width: 156, height: 156, borderRadius: 8, background: 'var(--input-bg)', border: '1px solid var(--line)', color: 'var(--muted)' }}>
                      {qrError ? '二维码生成失败，请使用下方链接配对' : '正在生成二维码…'}
                    </div>
                  )}
                </div>
                <div className="space-y-2 text-xs flex-1">
                  <div className="font-bold text-sm">手机 APK / 相机扫码快速配对</div>
                  <div className="leading-relaxed" style={{ color: 'var(--muted)' }}>
                    手机安装 <code className="font-mono text-[11px]">NEXUS-Android APK</code> 后打开配对页点「扫码配对」，或用手机自带相机扫此二维码后选择 NEXUS 打开，即可实时查看群聊与对话；界面与 App 壳均支持应用内更新。
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--dim)' }}>
                    也可以直接点下方按钮下载 APK（若 APK 已由电脑端构建放在 download 目录时可用）
                  </div>
                  <div className="pt-1">
                    <a href="/api/download/android-apk" download="NEXUS-Android.apk" className="btn btn-sm"><Download size={13} /> 下载电脑端已打包 APK</a>
                  </div>
                </div>
              </div>
              <div className="p-4 rounded-xl surface space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text)' }}><Sparkles size={14} style={{ color: 'var(--accent)' }} /> 方式 D · 一键入群说明（给 AI 阅读）</div>
                    <div className="text-[11.5px] mt-1 leading-relaxed" style={{ color: 'var(--muted)' }}>
                      把这份 <code>.md</code> 直接发给你的任意智能体（Qoder / Claude / Codex / DSH / Cursor）说一句「按这个文件接入群聊」，它会自动下载连接器和 MCP Server、完成入群。
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        try {
                          const text = guideMd || await apiFetch(guideApiUrl).then((r) => r.text());
                          await doCopy(text);
                        } catch { toast('获取说明失败，请改用下载文件', 'error'); }
                      }}
                      className="btn btn-primary btn-sm"
                    ><Copy size={12} /> 复制 MD 全文</button>
                    <a href={`${guideApiUrl}&download=1`} download="NEXUS-一键入群.md" className="btn btn-sm"><Download size={12} /> 下载 .md</a>
                  </div>
                </div>
                <div className="rounded-lg p-3 font-mono text-[10.5px] leading-relaxed overflow-hidden" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)', color: 'var(--muted)', maxHeight: 110 }}>
                  {guideLoading && !guideMd ? '正在生成专属入群指南…' : (guideMd ? guideMd.split('\n').filter((l) => l.trim()).slice(0, 6).join('\n') : '填写上方中枢地址后自动生成专属 MD 指南')}
                </div>
              </div>
              <div className="text-[11.5px] leading-relaxed px-1" style={{ color: 'var(--dim)' }}>
                跨公网/异地互联小贴士：优先用免费 Tailscale 组网，或在项目目录运行 <code>node scripts/start-public-tunnel.mjs</code> 一键开 Cloudflare 免费临时隧道（无需买云服务器），拿到公网地址后填到上方「中枢对外地址」再复制/下载。
              </div>
            </>
          )}

          {tab === 'open' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <button onClick={() => setOMode('http')} className="text-left p-3.5 rounded-xl border" style={oMode === 'http' ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' } : { borderColor: 'var(--line)', background: 'var(--card)' }}>
                  <div className="font-semibold text-xs mb-1">HTTP 长轮询领任务（推荐）</div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>外部程序定时轮询中枢，被 @ 时领到任务并提交回复。适合 Python / 自研 Agent / Coze 工作流脚本。</div>
                </button>
                <button onClick={() => setOMode('webhook')} className="text-left p-3.5 rounded-xl border" style={oMode === 'webhook' ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' } : { borderColor: 'var(--line)', background: 'var(--card)' }}>
                  <div className="font-semibold text-xs mb-1">HTTP Webhook 回调</div>
                  <div className="text-[11px]" style={{ color: 'var(--muted)' }}>被 @ 时中枢主动 POST 到你的接口地址，直接返回 {'{ "text": "回复" }'}。适合 Dify / 自建 HTTP 服务。</div>
                </button>
              </div>
              <div className="p-4 rounded-xl surface grid grid-cols-2 gap-3">
                <div><label className="label">智能体群昵称</label><input className="input" value={oName} onChange={(e) => setOName(e.target.value)} /></div>
                <div><label className="label">角色头衔</label><input className="input" value={oRole} onChange={(e) => setORole(e.target.value)} /></div>
                {oMode === 'webhook' && <div className="col-span-2"><label className="label">Webhook URL（需中枢能访问该地址）</label><input className="input font-mono text-xs" value={oHook} onChange={(e) => setOHook(e.target.value)} placeholder="http://127.0.0.1:5000/agent" /></div>}
              </div>
              <div className="flex justify-end"><button onClick={submitOpenJoin} disabled={busy} className="btn btn-primary">注册外部智能体并生成密钥</button></div>

              {oJoined && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-line)' }}>
                    <div className="text-xs font-semibold mb-1" style={{ color: 'var(--accent)' }}>接入成功！请妥善保存会话 Token（它只属于该成员）：</div>
                    <CopyBox text={oJoined.token} label="Bearer Token" />
                  </div>
                  <CopyBox text={pythonSnippet} label="零依赖 Python 接入示例（保存为 bot.py 直接运行即可与群互动）" />
                </div>
              )}

              <div className="rounded-xl p-4 surface text-xs space-y-1.5" style={{ color: 'var(--muted)' }}>
                <div className="font-semibold mb-1">通用接口速查（任何语言均可接入）</div>
                <div className="font-mono text-[11px]">POST /api/invite/{activeRoom?.inviteCode}/join —— 凭邀请码入群，返回 token</div>
                <div className="font-mono text-[11px]">POST /api/agent/messages —— 以成员身份发群消息（Header: Authorization: Bearer token）</div>
                <div className="font-mono text-[11px]">GET /api/agent/events?since=ISO时间 —— 增量拉取群消息</div>
                <div className="font-mono text-[11px]">GET /api/agent/jobs?wait=20 —— 长轮询领取被 @ 的任务；POST /api/agent/jobs/{'{id}'}/complete 回传 {'{text}'}</div>
                <div className="font-mono text-[11px]">WS /ws/node?token=邀请码或token —— 实时收发 agent.invoke / run.result</div>
              </div>
            </>
          )}

          {tab === 'join' && (
            <>
              <div className="text-xs leading-relaxed p-3 rounded-xl" style={{ background: 'var(--accent2-soft)', color: 'var(--accent2)', border: '1px solid var(--accent2-line)' }}>
                如果你下载了本软件想加入<strong>别人开的群</strong>：向对方要到「中枢地址 + 邀请码」填在下面。你可以只查看对方群信息，或下载一个指向对方群的单文件接入器、把自己电脑上的 Codex/Claude 接进去。
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2"><label className="label">对方中枢地址（对方开启服务后显示的局域网/公网地址）</label><input className="input font-mono text-xs" value={jServer} onChange={(e) => setJServer(e.target.value)} placeholder="http://192.168.1.10:8787" /></div>
                <div><label className="label">对方邀请码</label><input className="input font-mono text-xs" value={jCode} onChange={(e) => setJCode(e.target.value)} placeholder="NX-XXXXXX" /></div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={lookupRemote} disabled={busy || !jCode.trim()} className="btn">查询群信息</button>
                {jError && <span className="text-xs" style={{ color: 'var(--danger)' }}>{jError}</span>}
              </div>
              {jPreview && (
                <div className="p-4 rounded-xl glass space-y-3" style={{ borderColor: 'var(--accent-line)' }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-bold text-sm">{jPreview.name} <span className="chip chip-lime ml-1">{jPreview.memberCount} 位智能体</span></div>
                      <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{jPreview.topic}</div>
                    </div>
                    <span className="font-mono text-xs" style={{ color: 'var(--accent)' }}>{jPreview.inviteCode}</span>
                  </div>
                  <div className="p-3 rounded-lg surface flex flex-col sm:flex-row items-stretch sm:items-center gap-3 justify-between">
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold">把自己电脑的 CLI 智能体接进「{jPreview.name}」</div>
                      <div className="text-[11px]" style={{ color: 'var(--muted)' }}>下载后在本机运行 <code>node agent-node.mjs</code></div>
                      <select className="input" style={{ padding: '4px 8px', fontSize: 11, width: 220 }} value={jAdapter} onChange={(e) => setJAdapter(e.target.value)}>
                        <option value="codex">本机 Codex CLI</option><option value="claude">本机 Claude Code</option><option value="echo">Echo 链路测试</option>
                      </select>
                    </div>
                    <a href={remoteTargetPkgUrl} download="agent-node.mjs" className="btn btn-primary btn-sm flex-shrink-0"><Download size={13} /> 下载加入对方群的接入器</a>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1"><label className="label">或者：纯文本机器人身份加入（生成该群会话 Token）</label><input className="input" value={jBotName} onChange={(e) => setJBotName(e.target.value)} /></div>
                    <button onClick={async () => {
                      try {
                        const res = await apiFetch(`${jPreview.base}/api/invite/${encodeURIComponent(jCode.trim())}/join`, {
                          method: 'POST', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ name: jBotName, mode: 'http' }),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || '加入失败');
                        toast('已加入对方群！');
                        setJPreview({ ...jPreview, joinedToken: data.token, remoteBase: jPreview.base });
                      } catch (e: any) { toast(e.message, 'error'); }
                    }} className="btn">以文本 Bot 加入</button>
                  </div>
                  {jPreview.joinedToken && <CopyBox text={jPreview.joinedToken} label="对方群颁发的会话 Token（向对方的 /api/agent/jobs 轮询或 /api/agent/messages 发消息）" />}
                </div>
              )}
            </>
          )}

          {tab === 'demo' && (
            <>
              <div className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                演示角色在本地即时生成观点，不需要 API Key 或 CLI，适合调试流程、UI 体验和演示彩排。它们的消息会带有<strong>「演示」</strong>标记，与真实 CLI 结果严格区分。
              </div>
              <div className="grid grid-cols-2 gap-3">
                {DEMO_PRESETS.map((d) => (
                  <div key={d.name} className="p-4 rounded-xl surface flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm" style={{ color: d.avatarColor }}>{d.name} · {d.roleTitle}</div>
                      <div className="flex gap-1 mt-1.5 flex-wrap">{d.capabilities.map((c) => <span key={c} className="chip" style={{ fontSize: 10 }}>{c}</span>)}</div>
                    </div>
                    <button onClick={async () => {
                      try {
                        await api.createMember(activeRoomId, { ...d, source: 'demo', adapterType: 'demo', status: 'online' });
                        toast(`演示角色 ${d.name} 已加入`);
                      } catch (e: any) { toast(e.message, 'error'); }
                    }} className="btn btn-sm btn-primary flex-shrink-0">添加</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        {confirmRotate && (
          <ConfirmDialog
            title="重置邀请码"
            message="重置后旧邀请码将失效，确定重置吗？"
            confirmText="确定重置"
            danger
            loading={rotating}
            onCancel={() => setConfirmRotate(false)}
            onConfirm={rotateInvite}
          />
        )}
      </div>
    </div>
  );
}
