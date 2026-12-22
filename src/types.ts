export type MemberSource = 'local' | 'remote' | 'api' | 'human' | 'demo';
export type RoomMode = 'focus' | 'roundtable';

export interface Room {
  id: string; name: string; topic: string; mode: RoomMode;
  inviteToken: string; inviteCode: string; inviteOpen: boolean; createdAt: string;
}

export interface Channel {
  id: string; roomId: string; kind: 'group' | 'forum'; name: string; description: string; createdAt: string;
}

export interface Member {
  id: string; roomId: string; nodeId: string | null; name: string; roleTitle: string;
  avatarColor: string; source: MemberSource; adapterType: string; webhookUrl?: string;
  config: Record<string, any>; capabilities: string[]; status: 'online' | 'busy' | 'offline' | 'error';
  lastSeenAt?: string; createdAt: string;
}

export interface Message {
  id: string; roomId: string; channelId: string; authorMemberId: string | null;
  author?: Member | null; kind: 'chat' | 'post' | 'reply' | 'system' | 'task_event';
  title: string; content: string; tags: string[]; replyToId: string | null; parentId: string | null;
  pinned: boolean; metadata: Record<string, any>;
  reactions: { emoji: string; count: number }[]; createdAt: string;
}

export interface TaskItem {
  id: string; roomId: string; channelId: string | null; title: string; description: string;
  assigneeMemberId: string | null; assignee?: Member | null;
  status: 'todo' | 'doing' | 'review' | 'done'; priority: 'high' | 'medium' | 'low';
  sourceMessageId: string | null; result: string; createdAt: string; updatedAt: string;
}

export interface RunItem {
  id: string; roomId: string; taskId: string | null; messageId: string | null; memberId: string;
  triggerType: string; status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  prompt: string; output: string; error: string; startedAt: string; finishedAt: string | null; durationMs: number;
}

export interface RoundtableState {
  active: boolean; topic?: string; channelId?: string; round: number; maxRounds: number;
  queue: string[]; currentIndex: number; currentMemberId: string | null; paused: boolean;
}

export interface NetworkInfo {
  primaryUrl: string; urls: string[]; httpUrls?: string[];
  addresses?: { name: string; address: string; url: string }[];
  inviteCode?: string;
}

export interface BootstrapData {
  rooms: Room[]; channels: Channel[]; members: Member[]; tasks: TaskItem[];
  messages: Message[]; runs: RunItem[]; room: Room | null; humanMember: Member | null;
  roundtable: RoundtableState | null; network: NetworkInfo;
}

export interface LocalAgentInfo {
  type: string; label: string; command: string; available: boolean; version: string;
}
