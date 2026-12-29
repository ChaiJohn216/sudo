import { Compass, PlusCircle, ShieldCheck, User } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { GlassBadge, GlassButton, GlassSurfaceProvider } from '@/components/liquid-glass'
import { GlassTabBar } from '@/components/liquid-glass/glass-tab-bar'
import { GlassToaster } from '@/components/liquid-glass/glass-toast'
import { AmbientBackdrop } from '@/components/AmbientBackdrop'
import { AuthSheet } from '@/components/AuthSheet'
import { api, type AuthMeResponse } from '@/lib/api'
import { AuditPage } from '@/pages/AuditPage'
import { FeedPage } from '@/pages/FeedPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { ReportDetailPage } from '@/pages/ReportDetailPage'
import { SubmitPage } from '@/pages/SubmitPage'

type NavTab = 'feed' | 'submit' | 'audit' | 'profile'

const NAV_ITEMS = [
  { value: 'feed' as const, label: '广场', icon: <Compass className="p-1" /> },
  { value: 'submit' as const, label: '发布', icon: <PlusCircle className="p-1" /> },
  { value: 'audit' as const, label: '审计', icon: <ShieldCheck className="p-1" /> },
  { value: 'profile' as const, label: '我的', icon: <User className="p-1" /> },
]

function parseReportIdFromHash(): string | null {
  const m = /^#\/report\/([a-zA-Z0-9_-]+)$/.exec(window.location.hash)
  return m ? m[1] : null
}

export function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('ireport_theme')
    if (saved === 'dark') return true
    if (saved === 'light') return false
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  })
  const [activeTab, setActiveTab] = useState<NavTab>('feed')
  const [selectedReportId, setSelectedReportId] = useState<string | null>(() =>
    parseReportIdFromHash(),
  )
  const [authInfo, setAuthInfo] = useState<AuthMeResponse>({
    user: null,
    oauthConfigured: false,
    devAuthEnabled: false,
    devPersonas: [],
  })
  const [authOpen, setAuthOpen] = useState(false)
  const [latestSeq, setLatestSeq] = useState<number>(0)
  const [chainHealth, setChainHealth] = useState<'VERIFIED' | 'VERIFIED_WITH_TOMBSTONES' | 'TAMPER_DETECTED'>('VERIFIED')
  const [refreshSignal, setRefreshSignal] = useState(0)

  useEffect(() => {
    const root = document.documentElement
    if (darkMode) {
      root.classList.add('dark')
      localStorage.setItem('ireport_theme', 'dark')
    } else {
      root.classList.remove('dark')
      localStorage.setItem('ireport_theme', 'light')
    }
  }, [darkMode])

  useEffect(() => {
    const onHashChange = () => {
      const id = parseReportIdFromHash()
      setSelectedReportId(id)
      if (id) setActiveTab('feed')
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const refreshHeader = useCallback(async () => {
    try {
      const [me, chain] = await Promise.all([api.getMe(), api.getChainStatus()])
      setAuthInfo(me)
      setLatestSeq(chain.head.latest_seq)
      setChainHealth(chain.verification.status)
    } catch {
      // Transient startup network error handled silently
    }
  }, [])

  useEffect(() => {
    void refreshHeader()
  }, [refreshHeader, refreshSignal])

  const openReport = (id: string) => {
    setSelectedReportId(id)
    setActiveTab('feed')
    window.location.hash = `/report/${id}`
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeReport = () => {
    setSelectedReportId(null)
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname)
    }
  }

  const handleTabChange = (next: NavTab) => {
    setActiveTab(next)
    if (selectedReportId) {
      closeReport()
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const notifyLedgerChanged = () => {
    setRefreshSignal((s) => s + 1)
  }

  return (
    <GlassSurfaceProvider surface="hybrid">
      <AmbientBackdrop />
      <GlassToaster
        side="top"
        align="center"
        gather={false}
        title="链上通知"
        labels={{ less: '收起', clear: '清空' }}
      />

      <div className="relative mx-auto min-h-dvh w-full max-w-[460px] px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-28">
        {/* Compact sticky top header */}
        <header className="sticky top-2 z-30 mb-4 flex items-center justify-between gap-2 rounded-full border border-white/45 bg-white/55 px-3.5 py-2 shadow-sm backdrop-blur-xl dark:border-white/15 dark:bg-neutral-900/55">
          <button
            type="button"
            onClick={() => handleTabChange('feed')}
            className="flex items-center gap-2 text-left"
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-xs font-black text-white shadow-sm">
              iR
            </span>
            <span className="text-[15px] font-bold tracking-tight text-neutral-950 dark:text-white">
              iReport
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleTabChange('audit')}
              aria-label="查看链上校验状态"
              className="focus:outline-none"
            >
              <GlassBadge
                className={`h-6 w-[86px] text-[10.5px] font-semibold text-white ${
                  chainHealth === 'TAMPER_DETECTED' ? 'bg-rose-600' : 'bg-emerald-600'
                }`}
              >
                {chainHealth === 'TAMPER_DETECTED' ? '链告警' : `#${latestSeq} 链上`}
              </GlassBadge>
            </button>

            {authInfo.user ? (
              <button
                type="button"
                onClick={() => handleTabChange('profile')}
                className="flex items-center gap-1.5 rounded-full bg-black/[0.06] py-0.5 pr-2.5 pl-0.5 text-xs font-semibold text-neutral-900 transition hover:bg-black/[0.1] dark:bg-white/[0.1] dark:text-white"
              >
                <img
                  src={authInfo.user.avatar_url}
                  alt={authInfo.user.github_login}
                  className="size-6 rounded-full"
                />
                <span className="max-w-[72px] truncate">{authInfo.user.github_login}</span>
              </button>
            ) : (
              <GlassButton size="sm" onClick={() => setAuthOpen(true)}>
                登录
              </GlassButton>
            )}
          </div>
        </header>

        {/* Active view */}
        <main>
          {selectedReportId ? (
            <ReportDetailPage
              reportId={selectedReportId}
              currentUser={authInfo.user}
              onBack={closeReport}
              onNeedLogin={() => setAuthOpen(true)}
              onLedgerChanged={notifyLedgerChanged}
            />
          ) : activeTab === 'feed' ? (
            <FeedPage refreshSignal={refreshSignal} onSelectReport={openReport} />
          ) : activeTab === 'submit' ? (
            <SubmitPage
              currentUser={authInfo.user}
              onNeedLogin={() => setAuthOpen(true)}
              onCreated={(id) => {
                notifyLedgerChanged()
                openReport(id)
              }}
            />
          ) : activeTab === 'audit' ? (
            <AuditPage refreshSignal={refreshSignal} />
          ) : (
            <ProfilePage
              authInfo={authInfo}
              darkMode={darkMode}
              onToggleDark={setDarkMode}
              onOpenAuth={() => setAuthOpen(true)}
              onLoggedOut={() => {
                setAuthInfo((prev) => ({ ...prev, user: null }))
              }}
            />
          )}
        </main>
      </div>

      {/* Floating Mobile Liquid Glass Tab Bar */}
      <GlassTabBar<NavTab>
        aria-label="主导航"
        value={activeTab}
        onValueChange={handleTabChange}
        items={NAV_ITEMS}
        className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 px-2"
      />

      <AuthSheet
        open={authOpen}
        onOpenChange={setAuthOpen}
        authInfo={authInfo}
        onAuthenticated={(user) => {
          setAuthInfo((prev) => ({ ...prev, user }))
        }}
      />
    </GlassSurfaceProvider>
  )
}

export default App
