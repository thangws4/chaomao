export const providerNames = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' }
export type ProviderId = 'claude' | 'codex' | 'antigravity';

export interface Account {
  id: string;              // uuid
  provider: ProviderId;
  label: string;           // người dùng đặt, chỉ để hiển thị — KHÔNG bao giờ đưa vào lệnh shell
  isSystemDefault: boolean;
  homeDir?: string;        // undefined khi isSystemDefault
  identity?: { email?: string; plan?: string };
  createdAt: number;
  order: number;
}

export interface UsageWindow {
  key: string;             // vd 'five_hour', 'seven_day', 'codex:primary', 'agy:gemini:weekly'
  label: string;           // '5 giờ', 'Tuần', 'Tuần · Opus', 'Gemini · 5 giờ'
  usedPercent?: number;    // 0..100 đã dùng, thiếu khi chỉ biết số lượng còn lại
  remainingAmount?: number;
  disabled?: boolean;
  resetsAt?: number;       // epoch ms, thiếu hoặc sentinel thì để undefined
  windowMinutes?: number;
}

export type UsageStatus = 'ok' | 'loading' | 'not_signed_in' | 'token_expired'
  | 'not_eligible' | 'unavailable' | 'cli_missing' | 'error';

export interface UsageSnapshot {
  accountId: string;
  status: UsageStatus;
  windows: UsageWindow[];
  plan?: string;
  credits?: { balance?: string; unlimited?: boolean };
  fetchedAt: number;
  retryAfterMs?: number;   // chỉ dùng khi xếp lịch
  message?: string;        // đã lọc, không chứa token
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly isolation: 'isolated' | 'shared-switch';
  detectCli(signal: AbortSignal): Promise<{ path: string; version: string } | null>;
  prepareHome(account: Account): Promise<void>;             // tạo dir 0700, link/copy config
  env(account: Account, target: 'shell' | 'process'): Record<string, string | null>;     // null gỡ biến kế thừa, HOME riêng của agy xem §3.3
  loginArgs(account: Account): string[];                    // argv, KHÔNG phải chuỗi shell
  launchArgs(account: Account): string[];
  readIdentity(account: Account, signal: AbortSignal): Promise<Account['identity'] | null>;
  fetchUsage(account: Account, signal: AbortSignal, manual?: boolean): Promise<UsageSnapshot>;
  isolationWarning?(): string | undefined;
  beforeRemove?(account: Account, signal: AbortSignal): Promise<void>;
  activate?(account: Account): Promise<void>;               // chỉ shared-switch
}
