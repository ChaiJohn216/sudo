import type { ActorSnapshot } from '@ireport/core'
import { Github, Sparkles, UserCheck } from 'lucide-react'
import { useState } from 'react'
import { GlassButton } from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { toast } from '@/components/liquid-glass/glass-toast'
import { api, type AuthMeResponse } from '@/lib/api'

export function AuthSheet({
  open,
  onOpenChange,
  authInfo,
  onAuthenticated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  authInfo: AuthMeResponse
  onAuthenticated: (user: ActorSnapshot) => void
}) {
  const [busyId, setBusyId] = useState<number | null>(null)

  const handleDevLogin = async (persona: ActorSnapshot) => {
    setBusyId(persona.github_id)
    try {
      const res = await api.devLogin({
        github_id: persona.github_id,
        github_login: persona.github_login,
      })
      onAuthenticated(res.user)
      toast.success(`已切换极客账号 @${res.user.github_login}`)
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '登录失败')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        dim={0.65}
        tint={0.94}
        className="w-[min(92vw,390px)] bg-white/95 p-5 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl dark:bg-neutral-900/95 dark:ring-white/15"
      >
        <GlassDialogTitle className="flex items-center gap-2 text-base font-bold">
          <Github className="size-4" />
          连接 GitHub 极客身份
        </GlassDialogTitle>
        <GlassDialogDescription className="mt-1 text-xs leading-relaxed">
          iReport 仅读取公开 GitHub 资料用于链上签名归属与防刷限流，登录完成后立即丢弃 OAuth Token，绝不获取仓库写权限。
        </GlassDialogDescription>

        <div className="mt-4 space-y-3">
          {authInfo.oauthConfigured ? (
            <GlassButton
              asChild
              material="tinted"
              className="w-full justify-center bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
            >
              <a href="/api/auth/github" className="inline-flex items-center justify-center gap-2">
                <Github className="size-4" />
                使用 GitHub 账号授权登录
              </a>
            </GlassButton>
          ) : (
            <div className="rounded-2xl bg-sky-500/12 p-3 text-xs text-sky-900 dark:text-sky-200">
              当前处于本地演示模式（尚未配置线上 GitHub OAuth 凭据）。配置 `GITHUB_CLIENT_ID` 后将自动启用真实 GitHub 登录。
            </div>
          )}

          {authInfo.devAuthEnabled && authInfo.devPersonas.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                <Sparkles className="size-3.5 text-indigo-500" />
                本地开发体验账号（可快速切换多用户投票测试）
              </div>
              <div className="space-y-2">
                {authInfo.devPersonas.map((p) => (
                  <button
                    key={p.github_id}
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleDevLogin(p)}
                    className="flex w-full items-center justify-between rounded-2xl border border-black/[0.08] bg-white/65 px-3 py-2.5 text-left transition hover:bg-white/90 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.06] dark:hover:bg-white/[0.12]"
                  >
                    <span className="flex items-center gap-2.5">
                      <img
                        src={p.avatar_url}
                        alt={p.github_login}
                        className="size-8 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                      />
                      <span>
                        <span className="block text-xs font-semibold text-neutral-900 dark:text-white">
                          @{p.github_login}
                        </span>
                        <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">
                          {p.github_created_at.slice(0, 4)} 年注册 · {p.github_public_repos} 公开仓库
                        </span>
                      </span>
                    </span>
                    <UserCheck className="size-4 text-sky-600 dark:text-sky-400" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <GlassDialogFooter className="mt-4">
          <GlassDialogClose className="w-full">取消</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
