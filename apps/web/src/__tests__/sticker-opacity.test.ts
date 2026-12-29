import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_STICKER_OPACITY,
  MAX_STICKER_OPACITY,
  MIN_STICKER_OPACITY,
  STICKER_OPACITY_EVENT,
  STICKER_OPACITY_KEY,
  clampStickerOpacity,
  readStickerOpacity,
  resolveStickerOpacity,
  writeStickerOpacity,
} from '../lib/sticker-opacity'

class MemoryStorage implements Storage {
  private map = new Map<string, string>()

  get length(): number {
    return this.map.size
  }

  clear(): void {
    this.map.clear()
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null
  }

  removeItem(key: string): void {
    this.map.delete(key)
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value))
  }
}

describe('sticker-opacity — clamp, storage persistence, event dispatch & resolution', () => {
  const originalWindow = globalThis.window

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      })
    }
  })

  it('exports expected SPEC-v2.1 constants and clamps within [0.10, 0.90]', () => {
    expect(STICKER_OPACITY_KEY).toBe('sudo_sticker_opacity')
    expect(DEFAULT_STICKER_OPACITY).toBe(0.4)
    expect(MIN_STICKER_OPACITY).toBe(0.1)
    expect(MAX_STICKER_OPACITY).toBe(0.9)

    expect(clampStickerOpacity(0.01)).toBe(0.1)
    expect(clampStickerOpacity(-5)).toBe(0.1)
    expect(clampStickerOpacity(0.4)).toBe(0.4)
    expect(clampStickerOpacity(0.8)).toBe(0.8)
    expect(clampStickerOpacity(1.5)).toBe(0.9)
    expect(clampStickerOpacity(Number.NaN)).toBe(DEFAULT_STICKER_OPACITY)
    expect(clampStickerOpacity(Number.POSITIVE_INFINITY)).toBe(DEFAULT_STICKER_OPACITY)
  })

  it('safely returns DEFAULT_STICKER_OPACITY in SSR (no window)', () => {
    delete (globalThis as { window?: unknown }).window
    expect(readStickerOpacity()).toBe(0.4)
    expect(writeStickerOpacity(0.75)).toBe(0.75)
  })

  it('reads, writes, clamps invalid storage values, and dispatches sudo:sticker-opacity event', () => {
    const storage = new MemoryStorage()
    const target = new EventTarget()
    const fakeWindow = {
      localStorage: storage,
      dispatchEvent: (event: Event) => target.dispatchEvent(event),
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    }
    Object.defineProperty(globalThis, 'window', {
      value: fakeWindow,
      configurable: true,
      writable: true,
    })

    // Missing value -> default 0.40
    expect(readStickerOpacity()).toBe(0.4)

    // Invalid / corrupt values -> fallback to default 0.40
    storage.setItem(STICKER_OPACITY_KEY, '')
    expect(readStickerOpacity()).toBe(0.4)
    storage.setItem(STICKER_OPACITY_KEY, 'not-a-number')
    expect(readStickerOpacity()).toBe(0.4)

    // Out-of-range stored values -> clamped
    storage.setItem(STICKER_OPACITY_KEY, '0.02')
    expect(readStickerOpacity()).toBe(0.1)
    storage.setItem(STICKER_OPACITY_KEY, '0.99')
    expect(readStickerOpacity()).toBe(0.9)

    // Write persists clamped value and fires CustomEvent('sudo:sticker-opacity')
    const events: Event[] = []
    target.addEventListener(STICKER_OPACITY_EVENT, (ev) => events.push(ev))

    const written = writeStickerOpacity(0.8)
    expect(written).toBe(0.8)
    expect(storage.getItem(STICKER_OPACITY_KEY)).toBe('0.8')
    expect(readStickerOpacity()).toBe(0.8)
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('sudo:sticker-opacity')

    // Write out-of-range gets clamped before storage
    expect(writeStickerOpacity(2.5)).toBe(0.9)
    expect(storage.getItem(STICKER_OPACITY_KEY)).toBe('0.9')
    expect(events).toHaveLength(2)
  })

  it('resolves sticker opacity with jitter centered on 0.24 and clamps to [0.05, 0.95]', () => {
    // Default 0.40 mapped with stickerLayout jitter range [0.18, 0.30] -> [0.34, 0.46]
    expect(resolveStickerOpacity(0.4, 0.24)).toBe(0.4)
    expect(resolveStickerOpacity(0.4, 0.18)).toBe(0.34)
    expect(resolveStickerOpacity(0.4, 0.3)).toBe(0.46)

    // 80% setting -> [0.74, 0.86]
    expect(resolveStickerOpacity(0.8, 0.24)).toBe(0.8)
    expect(resolveStickerOpacity(0.8, 0.18)).toBe(0.74)
    expect(resolveStickerOpacity(0.8, 0.3)).toBe(0.86)

    // Boundary clamping [0.05, 0.95]
    expect(resolveStickerOpacity(0.1, 0.18)).toBe(0.05) // 0.10 - 0.06 = 0.04 -> clamped to 0.05
    expect(resolveStickerOpacity(0.9, 0.3)).toBe(0.95) // 0.90 + 0.06 = 0.96 -> clamped to 0.95
    expect(resolveStickerOpacity(0.01, 0.18)).toBe(0.05)
    expect(resolveStickerOpacity(0.99, 0.3)).toBe(0.95)

    // Non-finite inputs fall back safely
    expect(resolveStickerOpacity(Number.NaN, 0.24)).toBe(0.4)
    expect(resolveStickerOpacity(0.6, Number.NaN)).toBe(0.6)
  })
})
