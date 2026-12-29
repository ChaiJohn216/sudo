import { useId } from 'react'
import './logo.css'

export const BRAND_NAME = '#Sudo'
export const BRAND_SLOGAN = '做自己话语权的管理员'
export const BRAND_FULL_TITLE = `${BRAND_NAME} · ${BRAND_SLOGAN}`

export type LogoSize = 'sm' | 'md' | 'lg'
export type LogoVariant = 'mark' | 'full'

export interface LogoProps {
  size?: LogoSize
  variant?: LogoVariant
  showSlogan?: boolean
  className?: string
}

const SIZE_TOKENS: Record<
  LogoSize,
  {
    gap: string
    iconPx: number
    iconClass: string
    wordmarkClass: string
    sloganClass: string
  }
> = {
  sm: {
    gap: 'gap-1.5',
    iconPx: 26,
    iconClass: 'size-[26px]',
    wordmarkClass: 'text-[15px]',
    sloganClass: 'text-[9.5px]',
  },
  md: {
    gap: 'gap-2',
    iconPx: 30,
    iconClass: 'size-[30px]',
    wordmarkClass: 'text-[17px]',
    sloganClass: 'text-[10.5px]',
  },
  lg: {
    gap: 'gap-3',
    iconPx: 44,
    iconClass: 'size-11',
    wordmarkClass: 'text-2xl',
    sloganClass: 'text-xs',
  },
}

interface LogoMarkSvgProps {
  sizePx: number
  className: string
  decorative: boolean
}

function LogoMarkSvg({ sizePx, className, decorative }: LogoMarkSvgProps) {
  const rawId = useId()
  const uid = `sudo-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  const clipId = `${uid}-clip`
  const bgId = `${uid}-bg`
  const glowAgreeId = `${uid}-glow-agree`
  const glowArgueId = `${uid}-glow-argue`
  const glowCursorId = `${uid}-glow-cursor`
  const innerGlassId = `${uid}-inner-glass`
  const topSheenId = `${uid}-top-sheen`
  const rimId = `${uid}-rim`
  const stemId = `${uid}-stem`
  const agreeBarId = `${uid}-agree-bar`
  const argueBarId = `${uid}-argue-bar`
  const cursorFillId = `${uid}-cursor-fill`

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={sizePx}
      height={sizePx}
      className={`shrink-0 drop-shadow-[0_2px_6px_rgba(2,6,23,0.28)] ${className}`}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : BRAND_FULL_TITLE}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width="512" height="512" rx="116" />
        </clipPath>

        <linearGradient id={bgId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#111b33" />
          <stop offset="48%" stopColor="#090e1c" />
          <stop offset="100%" stopColor="#040710" />
        </linearGradient>

        <radialGradient id={glowAgreeId} cx="38%" cy="39%" r="38%">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.30" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={glowArgueId} cx="42%" cy="63%" r="36%">
          <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={glowCursorId} cx="76%" cy="50%" r="30%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={innerGlassId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.11" />
          <stop offset="35%" stopColor="#ffffff" stopOpacity="0.025" />
          <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.05" />
        </linearGradient>
        <linearGradient id={topSheenId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={rimId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.52" />
          <stop offset="42%" stopColor="#94a3b8" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.30" />
        </linearGradient>

        <linearGradient id={stemId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>

        <linearGradient id={agreeBarId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#6ee7b7" />
          <stop offset="32%" stopColor="#34d399" />
          <stop offset="72%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>

        <linearGradient id={argueBarId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#fda4af" />
          <stop offset="32%" stopColor="#fb7185" />
          <stop offset="72%" stopColor="#f43f5e" />
          <stop offset="100%" stopColor="#e11d48" />
        </linearGradient>

        <linearGradient id={cursorFillId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="52%" stopColor="#bae6fd" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="512" height="512" fill={`url(#${bgId})`} />
        <rect x="0" y="0" width="512" height="512" fill={`url(#${glowAgreeId})`} />
        <rect x="0" y="0" width="512" height="512" fill={`url(#${glowArgueId})`} />
        <rect x="0" y="0" width="512" height="512" fill={`url(#${glowCursorId})`} />
        <rect
          x="22"
          y="22"
          width="468"
          height="468"
          rx="94"
          fill={`url(#${innerGlassId})`}
          stroke="#ffffff"
          strokeOpacity="0.10"
          strokeWidth="2"
        />
        <ellipse cx="256" cy="26" rx="240" ry="110" fill={`url(#${topSheenId})`} />
      </g>

      <rect
        x="4"
        y="4"
        width="504"
        height="504"
        rx="112"
        fill="none"
        stroke={`url(#${rimId})`}
        strokeWidth="5"
      />

      <g transform="translate(256 256) scale(0.94) translate(-253 -256)">
        <g opacity="0.38" transform="translate(0, 7)">
          <path d="M198 142 L164 370" fill="none" stroke="#020617" strokeWidth="38" strokeLinecap="round" />
          <path d="M292 142 L258 370" fill="none" stroke="#020617" strokeWidth="38" strokeLinecap="round" />
        </g>

        <path d="M198 142 L164 370" fill="none" stroke={`url(#${stemId})`} strokeWidth="38" strokeLinecap="round" />
        <path d="M292 142 L258 370" fill="none" stroke={`url(#${stemId})`} strokeWidth="38" strokeLinecap="round" />

        <path
          d="M122 188 L334 184 C341 184 345 190 342 197 L332 220 C330 225 325 228 319 228 L112 232 C105 232 101 226 104 219 L114 196 C116 191 118 188 122 188 Z"
          fill={`url(#${agreeBarId})`}
          fillOpacity="0.96"
        />
        <path
          d="M126 195 L328 191"
          fill="none"
          stroke="#ecfdf5"
          strokeOpacity="0.52"
          strokeWidth="4.5"
          strokeLinecap="round"
        />

        <path
          d="M110 288 L322 284 C329 284 333 290 330 297 L320 320 C318 325 313 328 307 328 L100 332 C93 332 89 326 92 319 L102 296 C104 291 106 288 110 288 Z"
          fill={`url(#${argueBarId})`}
          fillOpacity="0.96"
        />
        <path
          d="M114 295 L316 291"
          fill="none"
          stroke="#fff1f2"
          strokeOpacity="0.50"
          strokeWidth="4.5"
          strokeLinecap="round"
        />

        <g className="sudo-logo-cursor">
          <rect x="357" y="143" width="54" height="226" rx="14" fill="#38bdf8" fillOpacity="0.22" />
          <rect x="362" y="148" width="44" height="216" rx="10" fill={`url(#${cursorFillId})`} />
          <rect
            x="364"
            y="150"
            width="40"
            height="212"
            rx="8"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.55"
            strokeWidth="2"
          />
        </g>
      </g>
    </svg>
  )
}

export function Logo({
  size = 'md',
  variant = 'full',
  showSlogan = false,
  className = '',
}: LogoProps) {
  const token = SIZE_TOKENS[size]

  if (variant === 'mark') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center select-none ${className}`.trim()}
      >
        <LogoMarkSvg sizePx={token.iconPx} className={token.iconClass} decorative={false} />
      </span>
    )
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center select-none ${token.gap} ${className}`.trim()}
    >
      <LogoMarkSvg sizePx={token.iconPx} className={token.iconClass} decorative={true} />
      <span className="flex min-w-0 flex-col leading-none">
        <span
          className={`font-mono font-extrabold tracking-tight ${token.wordmarkClass}`}
          style={{
            fontFamily:
              '"JetBrains Mono", "SF Mono", "Fira Code", ui-monospace, Menlo, Monaco, Consolas, monospace',
          }}
        >
          <span className="bg-[linear-gradient(180deg,#059669_0%,#10b981_44%,#f43f5e_56%,#e11d48_100%)] bg-clip-text text-transparent dark:bg-[linear-gradient(180deg,#6ee7b7_0%,#34d399_44%,#fb7185_56%,#f43f5e_100%)]">
            #
          </span>
          <span className="text-slate-950 dark:text-slate-50">Sudo</span>
        </span>
        {showSlogan ? (
          <span
            className={`mt-0.5 truncate font-medium tracking-[0.04em] text-slate-500 dark:text-slate-400 ${token.sloganClass}`}
          >
            {BRAND_SLOGAN}
          </span>
        ) : null}
      </span>
    </span>
  )
}

export default Logo
