import { Home, PenSquare, ShieldCheck, User } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { AmbientBackdrop } from '@/components/AmbientBackdrop'
import { AuthSheet } from '@/components/AuthSheet'
import { Logo } from '@/components/brand'
import { GlassButton, GlassSurfaceProvider } from '@/components/liquid-glass'
import { GlassTabBar } from '@/components/liquid-glass/glass-tab-bar'
import { GlassToaster } from '@/components/liquid-glass/glass-toast'
import {
  api,
  formatArticleHash,
  parseHashRoute,
  type ArticleTab,
  type AuthMeResponse,
  type ParsedHashRoute,
} from '@/lib/api'
import { ArticlePage } from '@/pages/ArticlePage'
import { AuditPage } from '@/pages/AuditPage'
import { FeedPage } from '@/pages/FeedPage'
import { ProfilePage } from '@/pages/ProfilePage'
import { WritePage } from '@/pages/WritePage'

export { formatArticleHash, parseHashRoute, type ParsedHashRoute }

type NavTab = 'feed' | 'write' | 'audit' | 'profile'

const NAV_ITEMS = [
  { value: 'feed' as const, label: '首页', icon: <Home className="p-1" /> },
  { value: 'write' as const, label: '写文章', icon: <PenSquare className="p-1" /> },
  { value: 'audit' as const, label: '审计', icon: <ShieldCheck className="p-1" /> },
  { value: 'profile' as const, label: '我的', icon: <User className="p-1" /> },
]

export function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('sudo_theme') ?? localStorage.getItem('ireport_theme')
    if (saved === 'dark') return true
    if (saved === 'light') return false
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  })

  const [route, setRoute] = useState<ParsedHashRoute>(() => parseHashRoute(window.location.hash))
  const [authInfo, setAuthInfo] = useState<AuthMeResponse>({
    user: null,
    oauthConfigured: false,
    devAuthEnabled: false,
    devPersonas: [],
  })
  const [authOpen, setAuthOpen] = useState(false)
  const [avatarBroken, setAvatarBroken] = useState(false)
  const [chainHealth, setChainHealth] = useState<
    'VERIFIED' | 'VERIFIED_WITH_TOMBSTONES' | 'TAMPER_DETECTED'
  >('VERIFIED')
  const [refreshSignal, setRefreshSignal] = useState(0)

  useEffect(() => {
    const root = document.documentElement
    if (darkMode) {
      root.classList.add('dark')
      localStorage.setItem('sudo_theme', 'dark')
      localStorage.setItem('ireport_theme', 'dark')
    } else {
      root.classList.remove('dark')
      localStorage.setItem('sudo_theme', 'light')
      localStorage.setItem('ireport_theme', 'light')
    }
  }, [darkMode])

  useEffect(() => {
    setAvatarBroken(false)
  }, [authInfo.user?.avatar_url])

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const refreshHeader = useCallback(async () => {
    try {
      const [me, chain] = await Promise.all([api.getMe(), api.getChainStatus()])
      setAuthInfo(me)
      setChainHealth(chain.verification.status)
    } catch {
      // Transient startup network error handled silently
    }
  }, [])

  useEffect(() => {
    void refreshHeader()
  }, [refreshHeader, refreshSignal])

  const openArticle = useCallback((articleId: string, tab?: ArticleTab) => {
    const nextTab: ArticleTab = tab ?? 'article'
    setRoute({ view: 'article', articleId, articleTab: nextTab })
    const nextHash = formatArticleHash(articleId, nextTab)
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash.slice(1)
    }
    window.scrollTo(0, 0)
  }, [])

  const openWrite = useCallback((editArticleId?: string | null) => {
    const editId = editArticleId ?? null
    setRoute({ view: 'write', editArticleId: editId })
    const nextHash = editId ? `#/write?edit=${encodeURIComponent(editId)}` : '#/write'
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash.slice(1)
    }
    window.scrollTo(0, 0)
  }, [])

  const openNewWrite = useCallback(() => {
    openWrite(null)
  }, [openWrite])

  const goFeed = useCallback(() => {
    setRoute({ view: 'feed' })
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname)
    }
    window.scrollTo(0, 0)
  }, [])

  const handleTabChange = useCallback(
    (next: NavTab) => {
      if (next === 'feed') {
        goFeed()
        return
      }
      if (next === 'write') {
        openWrite(null)
        return
      }
      setRoute({ view: next })
      const nextHash = `#/${next}`
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash.slice(1)
      }
      window.scrollTo(0, 0)
    },
    [goFeed, openWrite],
  )

  const notifyLedgerChanged = useCallback(() => {
    setRefreshSignal((s) => s + 1)
  }, [])

  const activeNavTab: NavTab = route.view === 'article' ? 'feed' : route.view

  return (
    <GlassSurfaceProvider surface="frosted">
      <div className="relative min-h-dvh">
        <AmbientBackdrop />
        <GlassToaster
          side="top"
          align="center"
          gather={false}
          title="#Sudo 链上通知"
          labels={{ less: '收起', clear: '清空' }}
        />

        <div className="relative mx-auto min-h-dvh w-full max-w-[460px] overflow-x-clip px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-28">
          {/* Compact sticky top header (data-glass-skip prevents fixed/sticky & logo animation from invalidating card refraction cache on scroll) */}
          <header
            data-glass-skip=""
            className="sticky top-2 z-30 mb-4 flex items-center justify-between gap-2 rounded-full border border-white/45 bg-white/65 px-3 py-1.5 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/65"
          >
          <button
            type="button"
            aria-label="返回 #Sudo 首页"
            onClick={goFeed}
            className="flex min-w-0 shrink-0 items-center text-left focus:outline-none"
          >
            <Logo size="sm" variant="full" showSlogan />
          </button>

          <div className="flex min-w-0 items-center gap-1.5">
            {chainHealth === 'TAMPER_DETECTED' && (
              <button
                type="button"
                onClick={() => handleTabChange('audit')}
                aria-label="查看链上告警状态"
                className="inline-flex h-6 shrink-0 items-center rounded-full bg-rose-600 px-2.5 text-[10.5px] font-semibold text-white shadow-xs transition hover:bg-rose-500"
              >
                链告警
              </button>
            )}

            {authInfo.user ? (
              <button
                type="button"
                aria-label={`当前登录用户 @${authInfo.user.github_login}`}
                onClick={() => handleTabChange('profile')}
                className="flex min-w-0 items-center gap-1.5 rounded-full bg-black/[0.06] py-0.5 pr-2.5 pl-0.5 text-xs font-semibold text-neutral-900 transition hover:bg-black/[0.1] dark:bg-white/[0.12] dark:text-white"
              >
                {!avatarBroken && authInfo.user.avatar_url ? (
                  <img
                    src={authInfo.user.avatar_url}
                    alt={authInfo.user.github_login}
                    onError={() => setAvatarBroken(true)}
                    className="size-6 shrink-0 rounded-full"
                  />
                ) : (
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-sky-600 font-mono text-[10px] font-bold text-white">
                    {authInfo.user.github_login.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="max-w-[96px] truncate">{authInfo.user.github_login}</span>
              </button>
            ) : (
              <GlassButton size="sm" aria-label="登录 GitHub" onClick={() => setAuthOpen(true)}>
                登录
              </GlassButton>
            )}
          </div>
        </header>

        {/* Active view */}
        <main>
          {route.view === 'article' ? (
            <ArticlePage
              key={route.articleId}
              articleId={route.articleId}
              initialTab={route.articleTab}
              currentUser={authInfo.user}
              onBack={goFeed}
              onNeedLogin={() => setAuthOpen(true)}
              onLedgerChanged={notifyLedgerChanged}
              onOpenArticle={openArticle}
              onEditArticle={(id: string) => openWrite(id)}
            />
          ) : route.view === 'feed' ? (
            <FeedPage
              refreshSignal={refreshSignal}
              currentUserId={authInfo.user?.github_id ?? null}
              onSelectArticle={openArticle}
              onWriteClick={openNewWrite}
            />
          ) : route.view === 'write' ? (
            <WritePage
              key={route.editArticleId ?? 'new'}
              currentUser={authInfo.user}
              editArticleId={route.editArticleId}
              onNeedLogin={() => setAuthOpen(true)}
              onPublished={(id) => {
                notifyLedgerChanged()
                openArticle(id)
              }}
              onCancelEdit={(id) => openArticle(id)}
            />
          ) : route.view === 'audit' ? (
            <AuditPage refreshSignal={refreshSignal} />
          ) : (
            <ProfilePage
              authInfo={authInfo}
              darkMode={darkMode}
              onToggleDark={setDarkMode}
              onOpenAuth={() => setAuthOpen(true)}
              onLoggedOut={() => {
                setAuthInfo((prev) => ({ ...prev, user: null, vote_weight: null }))
              }}
            />
          )}
        </main>
        </div>

        {/* Floating Mobile Liquid Glass Tab Bar (data-glass-skip keeps page cards from treating bottom bar as pinned on scroll) */}
        <div
          data-glass-skip=""
          className="pointer-events-none fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2"
        >
          <GlassTabBar<NavTab>
            aria-label="主导航"
            value={activeNavTab}
            onValueChange={handleTabChange}
            items={NAV_ITEMS}
            className="pointer-events-auto px-2"
          />
        </div>

        <AuthSheet
          open={authOpen}
          onOpenChange={setAuthOpen}
          authInfo={authInfo}
          onAuthenticated={(user) => {
            setAuthInfo((prev) => ({ ...prev, user, vote_weight: null }))
            void refreshHeader()
          }}
        />
      </div>
    </GlassSurfaceProvider>
  )
}

export default App
