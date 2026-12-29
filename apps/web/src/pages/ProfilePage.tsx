import { PLANNED_AI_PROVIDERS, stickerLayout, type ActorSnapshot } from '@ireport/core'
import {
  Award,
  Bot,
  Github,
  LogOut,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  UserCog,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GlassBadge, GlassButton, GlassCard } from '@/components/liquid-glass'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  api,
  buildVoteWeightBreakdownItems,
  formatVoteMultiplier,
  opacityToPercent,
  percentToOpacity,
  type AuthMeResponse,
} from '@/lib/api'
import { getSentenceHighlightStyle } from '@/lib/highlight'
import {
  DEFAULT_STICKER_OPACITY,
  MAX_STICKER_OPACITY,
  MIN_STICKER_OPACITY,
  resolveStickerOpacity,
  useStickerOpacity,
} from '@/lib/sticker-opacity'

const PREVIEW_STICKERS = [
  { glyph: '👍', seed: 'a1b2c3d4e5f60718a1b2c3d4e5f60718' },
  { glyph: '🚀', seed: '19283746556473821928374655647382' },
  { glyph: '❤️', seed: 'f0e1d2c3b4a59687f0e1d2c3b4a59687' },
] as const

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
  const voteWeight = authInfo.vote_weight ?? null
  const [avatarBroken, setAvatarBroken] = useState(false)
  const [stickerOpacity, setStickerOpacity] = useStickerOpacity()

  useEffect(() => {
    setAvatarBroken(false)
  }, [user?.avatar_url])

  const opacityPercent = opacityToPercent(stickerOpacity)
  const minPercent = opacityToPercent(MIN_STICKER_OPACITY)
  const maxPercent = opacityToPercent(MAX_STICKER_OPACITY)
  const defaultPercent = opacityToPercent(DEFAULT_STICKER_OPACITY)

  const previewLayouts = useMemo(
    () =>
      PREVIEW_STICKERS.map((s, idx) => ({
        glyph: s.glyph,
        layout: stickerLayout(s.seed, idx),
      })),
    [],
  )

  const highlightStyle = useMemo(
    () => getSentenceHighlightStyle(0.84, 6, darkMode),
    [darkMode],
  )

  const breakdownItems = useMemo(
    () => (voteWeight ? buildVoteWeightBreakdownItems(voteWeight.breakdown) : []),
    [voteWeight],
  )

  const handleLogout = async () => {
    try {
      await api.logout()
      onLoggedOut()
      toast.success('已退出当前 GitHub 会话')
    } catch {
      toast.error('退出失败')
    }
  }

  const handleResetStickerOpacity = () => {
    setStickerOpacity(DEFAULT_STICKER_OPACITY)
    toast.success(`已恢复默认贴纸不透明度 ${defaultPercent}%`)
  }

  const accountYears = user
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - Date.parse(user.github_created_at)) / (365.25 * 24 * 60 * 60 * 1000),
        ),
      )
    : 0

  const multiplierText = formatVoteMultiplier(voteWeight?.weight ?? 1)

  return (
    <div className="space-y-4">
      {/* GitHub Identity Card */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-4 rounded-[28px] p-5">
        {user ? (
          <>
            <div className="flex items-center gap-3.5">
              {!avatarBroken && user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.github_login}
                  onError={() => setAvatarBroken(true)}
                  className="size-14 shrink-0 rounded-full ring-2 ring-white/50 dark:ring-white/20"
                />
              ) : (
                <span
                  aria-hidden
                  className="flex size-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-sky-600 font-mono text-lg font-bold text-white ring-2 ring-white/50 dark:ring-white/20"
                >
                  {user.github_login.slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-base font-bold text-neutral-950 dark:text-white">
                    @{user.github_login}
                  </h1>
                  <span className="shrink-0 rounded-full bg-emerald-500/18 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                    ×{multiplierText} 票权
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
                登录后可发布链上 Markdown 文章、逐句评议表态、参与 Issues/讨论与 Fork 共创。所有记录公开透明、可验证。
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

      {/* My Vote Weight Card */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-3.5 rounded-[28px] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="size-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-neutral-950 dark:text-white">我的票权</h2>
          </div>
          {user && voteWeight && (
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-500/25 dark:text-emerald-300">
              {voteWeight.policy_label}
            </span>
          )}
        </div>

        {user ? (
          voteWeight ? (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-black/[0.04] px-3.5 py-3 dark:bg-white/[0.06]">
                <div>
                  <span className="font-mono text-2xl font-extrabold tracking-tight text-emerald-700 dark:text-emerald-300">
                    ×{multiplierText}
                  </span>
                  <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                    当前文章赞同/反对与逐句评议生效权重（上限 ×6）
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" aria-label="票权加成分解">
                {breakdownItems.map((item) => (
                  <span
                    key={item.key}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                      item.value > 0
                        ? 'bg-emerald-500/14 text-emerald-800 ring-1 ring-emerald-500/25 dark:text-emerald-200'
                        : 'bg-black/[0.045] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="font-mono font-semibold">{item.formatted}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="rounded-2xl bg-black/[0.04] px-3.5 py-3 text-xs text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400">
              正在根据当前声誉策略计算你的实时票权...
            </p>
          )
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-black/[0.04] px-3.5 py-3 dark:bg-white/[0.06]">
            <p className="text-xs text-neutral-600 dark:text-neutral-300">登录后查看你的票权</p>
            <GlassButton size="sm" onClick={onOpenAuth}>
              立即登录
            </GlassButton>
          </div>
        )}
      </GlassCard>

      {/* Settings Card (always visible & interactive even when logged out) */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-sky-500" />
            <h2 className="text-sm font-bold text-neutral-950 dark:text-white">设置</h2>
          </div>
          <GlassButton
            size="sm"
            aria-label="恢复默认贴纸不透明度"
            onClick={handleResetStickerOpacity}
          >
            <RotateCcw className="size-3.5" />
            <span>恢复默认</span>
          </GlassButton>
        </div>

        {/* Sticker Opacity Slider */}
        <div className="space-y-2.5">
          <div className="relative">
            <span
              aria-live="polite"
              data-testid="sticker-opacity-value"
              className="pointer-events-none absolute top-0 right-1 z-10 font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300"
            >
              {opacityPercent}%
            </span>
            <RangeSlider
              label="表情贴纸不透明度"
              name="sticker-opacity"
              value={opacityPercent}
              onChange={(nextPct) => setStickerOpacity(percentToOpacity(nextPct))}
              min={minPercent}
              max={maxPercent}
              step={5}
              size="md"
              showValue={false}
              theme={darkMode ? 'dark' : 'light'}
              color="#10b981"
            />
          </div>

          <div className="flex items-center justify-between px-1 font-mono text-[10.5px] text-neutral-500 dark:text-neutral-400">
            <span>{minPercent}% 柔和</span>
            <span>默认 {defaultPercent}%</span>
            <span>{maxPercent}% 醒目</span>
          </div>

          {/* Live Highlighter + Stickers Preview */}
          <div
            aria-label="表情贴纸实时预览"
            className="relative overflow-hidden rounded-2xl border border-black/[0.07] bg-white/65 px-3.5 py-3.5 dark:border-white/[0.1] dark:bg-white/[0.05]"
          >
            {/* 3 rotated translucent stickers using exact reader resolveStickerOpacity formula */}
            <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
              {previewLayouts.map(({ glyph, layout }, idx) => {
                const finalOpacity = resolveStickerOpacity(stickerOpacity, layout.opacity)
                return (
                  <span
                    key={idx}
                    data-preview-sticker=""
                    className="pointer-events-none absolute text-xl leading-none select-none"
                    style={{
                      left: `${Math.round(18 + idx * 33 + (layout.x - 0.5) * 10)}%`,
                      top: `${Math.round(28 + layout.y * 46)}%`,
                      opacity: finalOpacity,
                      transform: `translate(-50%, -50%) rotate(${layout.rotate}deg) scale(${layout.scale})`,
                    }}
                  >
                    {glyph}
                  </span>
                )
              })}
            </div>

            <div className="relative z-10 space-y-1">
              <div className="text-[10.5px] font-medium text-neutral-500 dark:text-neutral-400">
                实时预览（与阅读页贴纸渲染完全一致）
              </div>
              <p className="text-[13.5px] leading-relaxed text-neutral-900 dark:text-neutral-100">
                <span style={highlightStyle} className="rounded-[2px] px-0.5">
                  做自己话语权的管理员，每一句观点都经得起公开推敲。
                </span>
                <sup
                  aria-label="6 条评论"
                  className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500/20 px-1 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-200"
                >
                  6
                </sup>
              </p>
            </div>
          </div>
        </div>

        {/* Dark mode switch */}
        <div className="flex items-center justify-between border-t border-black/[0.06] pt-3.5 dark:border-white/[0.08]">
          <div>
            <p className="text-sm font-semibold text-neutral-950 dark:text-white">深色液态玻璃主题</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              适配夜间极客阅读与 WebGL2 暗色边缘折射
            </p>
          </div>
          <Switch checked={darkMode} onChange={onToggleDark} label="" color="#3b82f6" />
        </div>

        <div className="flex items-start gap-2.5 border-t border-black/[0.06] pt-3.5 text-xs leading-relaxed text-neutral-600 dark:border-white/[0.08] dark:text-neutral-400">
          <Shield className="mt-0.5 size-4 shrink-0 text-emerald-500" />
          <p>
            #Sudo 原则（做自己话语权的管理员）：数据主权归属于公开 Git 哈希链仓库，不设暗箱删帖通道，不加载第三方追踪图片，开源规则任何人皆可复现验算。
          </p>
        </div>
      </GlassCard>

      {/* Future AI Account Anti-Sybil Weight Center */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-3.5 rounded-[28px] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-indigo-500" />
            <h2 className="text-sm font-bold text-neutral-950 dark:text-white">
              AI 极客账号权重中心
            </h2>
          </div>
          <GlassBadge className="h-6 w-[74px] bg-indigo-600 text-[10.5px] text-white">
            v2.1 演进
          </GlassBadge>
        </div>

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          为阻挡水军与批量小号，v2 声誉策略已结合 GitHub 资历与具备真实开通门槛的 AI 编程工具认证动态赋予社区票权。每条链上记录均保留完整身份快照，未来升级权重策略时<strong>所有历史记录免迁移自动重算</strong>。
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
    </div>
  )
}
