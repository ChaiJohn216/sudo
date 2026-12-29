import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BRAND_FULL_TITLE, BRAND_NAME, BRAND_SLOGAN, Logo } from './index'

describe('#Sudo brand assets and <Logo /> component', () => {
  it('renders full lockup with monospace #Sudo wordmark and optional slogan', () => {
    const compact = renderToStaticMarkup(createElement(Logo, { variant: 'full', size: 'md' }))
    expect(compact).toContain('#')
    expect(compact).toContain('Sudo')
    expect(compact).not.toContain(BRAND_SLOGAN)
    expect(compact).toContain('sudo-logo-cursor')

    const withSlogan = renderToStaticMarkup(
      createElement(Logo, { variant: 'full', size: 'lg', showSlogan: true }),
    )
    expect(withSlogan).toContain(BRAND_SLOGAN)
    expect(withSlogan).toContain('width="44"')
  })

  it('renders mark-only variant with accessible label and distinct gradient IDs across instances', () => {
    const dual = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(Logo, { variant: 'mark', size: 'sm' }),
        createElement(Logo, { variant: 'mark', size: 'lg' }),
      ),
    )
    expect(dual).toContain(`aria-label="${BRAND_FULL_TITLE}"`)
    expect(dual).toContain('width="26"')
    expect(dual).toContain('width="44"')

    const bgIds = Array.from(dual.matchAll(/linearGradient id="([^"]+-bg)"/g)).map((m) => m[1])
    expect(bgIds).toHaveLength(2)
    expect(new Set(bgIds).size).toBe(2)
  })

  it('keeps public brand files, manifest, and index.html aligned with #Sudo', () => {
    const webRoot = resolve(import.meta.dirname, '../../..')
    const iconSvg = readFileSync(resolve(webRoot, 'public/icon.svg'), 'utf8')
    const logoSvg = readFileSync(resolve(webRoot, 'public/logo.svg'), 'utf8')
    const manifest = JSON.parse(
      readFileSync(resolve(webRoot, 'public/manifest.webmanifest'), 'utf8'),
    ) as { name: string; short_name: string; icons: Array<{ src: string; purpose: string }> }
    const indexHtml = readFileSync(resolve(webRoot, 'index.html'), 'utf8')

    expect(iconSvg).toContain('viewBox="0 0 512 512"')
    expect(iconSvg).toContain('sudo-agree-bar')
    expect(iconSvg).toContain('sudo-argue-bar')
    expect(iconSvg).toContain('sudo-cursor')

    expect(logoSvg).toContain('#')
    expect(logoSvg).toContain('Sudo')
    expect(logoSvg).toContain(BRAND_SLOGAN)

    expect(manifest.name).toBe(BRAND_FULL_TITLE)
    expect(manifest.short_name).toBe(BRAND_NAME)
    expect(manifest.icons[0]).toMatchObject({ src: '/icon.svg', purpose: 'any maskable' })

    expect(indexHtml).toContain(`<title>${BRAND_FULL_TITLE}</title>`)
  })
})
