import { useEffect, useState } from 'react'

function readIsDark(): boolean {
  if (typeof document === 'undefined') return true
  return document.documentElement.classList.contains('dark')
}

/**
 * Reactively observes `<html class="dark">` so sentence highlighter lightness
 * switches immediately between light (L=55%) and dark (L=45%) themes.
 */
export function useIsDark(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => readIsDark())

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return
    }
    setIsDark(readIsDark())
    const observer = new MutationObserver(() => {
      setIsDark(readIsDark())
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    return () => observer.disconnect()
  }, [])

  return isDark
}
