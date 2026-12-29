import { useCallback, useEffect, useState } from 'react'

export const STICKER_OPACITY_KEY = 'sudo_sticker_opacity'
export const STICKER_OPACITY_EVENT = 'sudo:sticker-opacity'
export const DEFAULT_STICKER_OPACITY = 0.4
export const MIN_STICKER_OPACITY = 0.1
export const MAX_STICKER_OPACITY = 0.9

const JITTER_MIDPOINT = 0.24
const RESOLVED_MIN_OPACITY = 0.05
const RESOLVED_MAX_OPACITY = 0.95

/**
 * Clamps a user-configured base sticker opacity into [0.10, 0.90].
 * Non-finite inputs fall back to DEFAULT_STICKER_OPACITY (0.40).
 */
export function clampStickerOpacity(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_STICKER_OPACITY
  const clamped = Math.min(MAX_STICKER_OPACITY, Math.max(MIN_STICKER_OPACITY, v))
  return Number(clamped.toFixed(4))
}

/**
 * Safely reads the saved base sticker opacity from localStorage.
 * Returns DEFAULT_STICKER_OPACITY (0.40) on SSR, missing, or corrupt values.
 */
export function readStickerOpacity(): number {
  if (typeof window === 'undefined') return DEFAULT_STICKER_OPACITY
  try {
    const raw = window.localStorage.getItem(STICKER_OPACITY_KEY)
    if (raw === null || raw.trim() === '') return DEFAULT_STICKER_OPACITY
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return DEFAULT_STICKER_OPACITY
    return clampStickerOpacity(parsed)
  } catch {
    return DEFAULT_STICKER_OPACITY
  }
}

/**
 * Clamps and persists base sticker opacity to localStorage, then dispatches
 * `sudo:sticker-opacity` so all mounted listeners update immediately.
 */
export function writeStickerOpacity(v: number): number {
  const clamped = clampStickerOpacity(v)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STICKER_OPACITY_KEY, String(clamped))
    } catch {
      // Ignore storage quota or private-mode security errors
    }
    try {
      window.dispatchEvent(new CustomEvent<number>(STICKER_OPACITY_EVENT, { detail: clamped }))
    } catch {
      // Ignore environments without CustomEvent
    }
  }
  return clamped
}

/**
 * React hook subscribing to both same-tab `sudo:sticker-opacity` events and
 * cross-tab `storage` events.
 */
export function useStickerOpacity(): [number, (v: number) => void] {
  const [opacity, setOpacityState] = useState<number>(() => readStickerOpacity())

  useEffect(() => {
    if (typeof window === 'undefined') return
    setOpacityState(readStickerOpacity())

    const onCustom = () => {
      setOpacityState(readStickerOpacity())
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === STICKER_OPACITY_KEY || e.key === null) {
        setOpacityState(readStickerOpacity())
      }
    }

    window.addEventListener(STICKER_OPACITY_EVENT, onCustom)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(STICKER_OPACITY_EVENT, onCustom)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const setOpacity = useCallback((v: number) => {
    const written = writeStickerOpacity(v)
    setOpacityState(written)
  }, [])

  return [opacity, setOpacity]
}

/**
 * Combines the user's base sticker opacity with `@ireport/core`'s per-sticker
 * deterministic jitter opacity (`0.18..0.30`, midpoint `0.24`), clamped to `[0.05, 0.95]`.
 */
export function resolveStickerOpacity(base: number, jitter: number): number {
  const safeBase = Number.isFinite(base) ? base : DEFAULT_STICKER_OPACITY
  const safeJitter = Number.isFinite(jitter) ? jitter : JITTER_MIDPOINT
  const resolved = safeBase + (safeJitter - JITTER_MIDPOINT)
  const clamped = Math.min(RESOLVED_MAX_OPACITY, Math.max(RESOLVED_MIN_OPACITY, resolved))
  return Number(clamped.toFixed(4))
}
