import { PLANNED_AI_PROVIDERS, type ActorSnapshot } from '@ireport/core'
import { Bot, Github, LogOut, Shield, Sparkles, UserCog } from 'lucide-react'
import { GlassBadge, GlassButton, GlassCard } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { toast } from '@/components/liquid-glass/glass-toast'
import { api, type AuthMeResponse } from '@/lib/api'

export function ProfilePage({
  authInfo,
  darkMode,
  onToggleDark,
  onOpenAuth,
  onLoggedOut,
}: {
  authInfo: AuthMeResponse
  darkMode: boolean
  onToggleDark: (next: boolean) => void
  onOpenAuth: () => void
  onLoggedOut: () => void
}) {
  const user: ActorSnapshot | null = authInfo.user

  const handleLogout = async () => {
    try {
      await api.logout()
      onLoggedOut()
      toast.success('已退出当前 GitHub 会话')
    } catch {
      toast.error('退出失败')
    }
  }

  const accountYears = user
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - Date.parse(user.github_created_at)) / (365.25 * 24 * 60 * 60 * 1000),
        ),
      )
    : 0

  return (
    <div className="space-y-4">
      {/* GitHub Identity Card */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        {user ? (
          <>
            <div className="flex items-center gap-3.5">
              <img
                src={user.avatar_url}
                alt={user.github_login}
                className="size-14 rounded-full ring-2 ring-white/50 dark:ring-white/20"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-bold text-neutral-950 dark:text-white">
                    @{user.github_login}
                  </h1>
                  <span className="rounded-full bg-emerald-500/18 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                    1.0x 票权
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  GitHub ID #{user.github_id} · 注册约 {accountYears} 年 · {user.github_public_repos} 公开仓库
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {authInfo.devAuthEnabled && (
                <GlassButton size="sm" onClick={onOpenAuth}>
                  <UserCog className="size-3.5" />
                  <span>切换体验账号</span>
                </GlassButton>
              )}
              <GlassButton size="sm" onClick={() => void handleLogout()}>
                <LogOut className="size-3.5" />
                <span>退出登录</span>
              </GlassButton>
            </div>
          </>
        ) : (
          <div className="space-y-3 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-black/[0.06] dark:bg-white/[0.1]">
              <Github className="size-6 text-neutral-800 dark:text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold text-neutral-950 dark:text-white">
                连接你的 GitHub 极客身份
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                登录后可发布链上报告、参与置信度投票与防恶意举报社区合议。所有行为公开透明、可验证。
              </p>
            </div>
            <div className="flex justify-center">
              <GlassButton
                material="tinted"
                className="bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                onClick={onOpenAuth}
              >
                <Github className="size-4" />
                <span>连接 GitHub 账号</span>
              </GlassButton>
            </div>
          </div>
        )}
      </GlassCard>

      {/* Future AI Account Anti-Sybil Weight Center (v2 Hook) */}
      <GlassCard className="space-y-3.5 rounded-[28px] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-indigo-500" />
            <h2 className="text-sm font-bold text-neutral-950 dark:text-white">
              AI 极客账号权重中心
            </h2>
          </div>
          <GlassBadge className="h-6 w-[74px] bg-indigo-600 text-[10.5px] text-white">
            v2 演进
          </GlassBadge>
        </div>

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          为彻底阻挡水军与批量小号，后续版本将结合具备真实开通门槛的 AI 编程工具账号与 GitHub 资历动态赋予投票权重。当前每条投票已记录完整身份快照，未来切换权重策略时<strong>所有历史报告免迁移自动重算</strong>。
        </p>

        <div className="space-y-2.5">
          {PLANNED_AI_PROVIDERS.map((p) => (
            <div
              key={p.provider}
              className="flex items-start justify-between gap-3 rounded-2xl border border-black/[0.07] bg-white/55 p-3 dark:border-white/[0.09] dark:bg-white/[0.05]"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
                  <Sparkles className="size-3.5 text-sky-500" />
                  {p.name}
                </div>
                <p className="text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {p.description}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                {p.badge}
              </span>
            </div>
          ))}
        </div>
      </GlassCard>

      {/* Preferences & Principles */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-neutral-950 dark:text-white">深色液态玻璃主题</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              适配夜间极客阅读与 WebGL2 暗色边缘折射
            </p>
          </div>
          <Switch
            checked={darkMode}
            onChange={onToggleDark}
            label=""
            color="#3b82f6"
          />
        </div>

        <div className="flex items-start gap-2.5 border-t border-black/[0.06] pt-3.5 text-xs leading-relaxed text-neutral-600 dark:border-white/[0.08] dark:text-neutral-400">
          <Shield className="mt-0.5 size-4 shrink-0 text-emerald-500" />
          <p>
            iReport 原则：数据主权归属于公开 Git 哈希链仓库，不设暗箱删帖通道，不加载第三方追踪图片，开源公式任何人皆可复现验算。
          </p>
        </div>
      </GlassCard>
    </div>
  )
}
