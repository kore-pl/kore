// 账户中心契约：逐项对应 internal/core/httpapi 的显式结构（G-24）。
// 账户与安全中心（handlers_sessions.go）：
//   GET    /api/v1/security/overview                 账户状态总览
//   GET    /api/v1/security/sessions                 活跃会话
//   DELETE /api/v1/security/sessions/{id}            踢单个会话
//   POST   /api/v1/security/sessions/revoke-others   一键全踢（保留当前）
//   GET    /api/v1/security/login-records            最近登录记录（审计流派生）
// 安全选项（handlers_security.go）：
//   GET  /api/v1/security/status · POST /totp/{begin,enable,disable} · GET/POST /ipallow
//   GET/POST /tokens · PUT/DELETE /tokens/{id}
// 账户（handlers_auth.go / handlers_password.go）：
//   GET /api/v1/auth/session · POST /api/v1/auth/logout · POST /api/v1/auth/password
// 口令 / 密钥 / token 明文只出现在请求体或一次性创建响应里，绝不写日志与本地存储（G-30）。
import { apiDelete, apiGet, apiPost, apiPut } from '../../api/client'

const SEC = '/api/v1/security'
const AUTH = '/api/v1/auth'

// ===== 账户状态总览（handlers_sessions.go securityOverviewBody） =====
export interface OverviewPassword {
  changedAt: string
  score: number
  label: string
  source: string
  minLength: number
  hashAlgorithm: string
  hashIterations: number
}

export interface OverviewTwoFactor {
  enabled: boolean
  recoveryCodesLeft: number
  createdAt: string
}

export interface OverviewTokens {
  count: number
  lastUsedAt: string
}

export interface OverviewIPAllow {
  enabled: boolean
  count: number
}

export interface OverviewSessions {
  active: number
  currentId: string
}

export interface OverviewLogin {
  lastSuccessAt: string
  lastSuccessIp: string
  failures24h: number
  suspicious: boolean
  suspiciousReason: string
}

export interface SecurityOverview {
  password: OverviewPassword
  twoFactor: OverviewTwoFactor
  tokens: OverviewTokens
  ipAllow: OverviewIPAllow
  sessions: OverviewSessions
  login: OverviewLogin
}

// ===== 活跃会话（sessionView） =====
export interface SessionView {
  id: string
  createdAt: string
  lastSeenAt: string
  expiresAt: string
  ip: string
  userAgent: string
  current: boolean
}

export interface SessionListBody {
  sessions: SessionView[]
  count: number
}

export interface SessionRevokedBody {
  revoked: boolean
  id: string
}

export interface SessionsRevokedBody {
  revoked: number
}

// ===== 登录记录（loginRecordView；IP 为审计脱敏网段） =====
export interface LoginRecord {
  at: string
  action: string
  result: string
  ip: string
  reason: string
  userAgent: string
  flags: string[]
}

export interface LoginRecordsBody {
  records: LoginRecord[]
  count: number
  limit: number
  days: number
  ipMasked: boolean
}

// ===== 会话（handlers_auth.go sessionBody） =====
export interface SessionBody {
  authenticated: boolean
  expires_at: string
}

// ===== 安全选项（handlers_security.go） =====
export interface IPAllowState {
  enabled: boolean
  cidrs: string[]
}

export interface SecurityStatus {
  totpEnabled: boolean
  ipAllow: IPAllowState
  tokenCount: number
}

export interface TOTPEnrollment {
  secret: string
  otpauthURI: string
  recoveryCodes: string[]
}

export interface TokenView {
  id: string
  name: string
  scope: string
  createdAt: string
  expiresAt: string
  lastUsedAt: string
  allowed_cidrs?: string[]
}

export interface TokenListBody {
  tokens: TokenView[]
}

export interface TokenCreated {
  id: string
  name: string
  token: string
  scope: string
  allowed_cidrs?: string[]
}

export interface TokenCreateBody {
  password: string
  name: string
  scope: string
  ttl_days: number
  allowed_cidrs?: string[]
}

// ===== 读取 =====
export function fetchOverview(signal?: AbortSignal): Promise<SecurityOverview> {
  return apiGet<SecurityOverview>(`${SEC}/overview`, { signal })
}

export function fetchSessions(signal?: AbortSignal): Promise<SessionListBody> {
  return apiGet<SessionListBody>(`${SEC}/sessions`, { signal })
}

/** 登录记录：默认最近 30 天、最多 50 条（后端上限 200 条 / 90 天）。 */
export function fetchLoginRecords(signal?: AbortSignal, limit = 50, days = 30): Promise<LoginRecordsBody> {
  return apiGet<LoginRecordsBody>(`${SEC}/login-records?limit=${limit}&days=${days}`, { signal })
}

export function fetchSession(signal?: AbortSignal): Promise<SessionBody> {
  return apiGet<SessionBody>(`${AUTH}/session`, { signal })
}

export function fetchSecurityStatus(signal?: AbortSignal): Promise<SecurityStatus> {
  return apiGet<SecurityStatus>(`${SEC}/status`, { signal })
}

export function fetchIPAllow(signal?: AbortSignal): Promise<IPAllowState> {
  return apiGet<IPAllowState>(`${SEC}/ipallow`, { signal })
}

export function fetchTokens(signal?: AbortSignal): Promise<TokenListBody> {
  return apiGet<TokenListBody>(`${SEC}/tokens`, { signal })
}

// ===== 会话与登录 =====
export function revokeSession(id: string): Promise<SessionRevokedBody> {
  return apiDelete<SessionRevokedBody>(`${SEC}/sessions/${encodeURIComponent(id)}`)
}

export function revokeOtherSessions(): Promise<SessionsRevokedBody> {
  return apiPost<SessionsRevokedBody>(`${SEC}/sessions/revoke-others`, {})
}

// ===== 安全选项的写操作（均需当前口令或验证码） =====
export function beginTOTP(password: string): Promise<TOTPEnrollment> {
  return apiPost<TOTPEnrollment>(`${SEC}/totp/begin`, { password })
}

export function enableTOTP(code: string): Promise<{ totpEnabled: boolean }> {
  return apiPost<{ totpEnabled: boolean }>(`${SEC}/totp/enable`, { code })
}

export function disableTOTP(password: string, code: string): Promise<{ totpEnabled: boolean }> {
  return apiPost<{ totpEnabled: boolean }>(`${SEC}/totp/disable`, { password, code })
}

export function saveIPAllow(password: string, enabled: boolean, cidrs: string[]): Promise<IPAllowState> {
  return apiPost<IPAllowState>(`${SEC}/ipallow`, { password, enabled, cidrs })
}

export function createToken(body: TokenCreateBody): Promise<TokenCreated> {
  return apiPost<TokenCreated>(`${SEC}/tokens`, body)
}

/** allowed_cidrs 三态：数组=替换，空数组=清除；本函数只在用户显式提交绑定表单时调用。 */
export function updateTokenCIDRs(
  id: string,
  password: string,
  allowedCidrs: string[],
): Promise<TokenView> {
  return apiPut<TokenView>(`${SEC}/tokens/${encodeURIComponent(id)}`, {
    password,
    allowed_cidrs: allowedCidrs,
  })
}

export function revokeToken(id: string): Promise<{ revoked: boolean }> {
  return apiDelete<{ revoked: boolean }>(`${SEC}/tokens/${encodeURIComponent(id)}`)
}
