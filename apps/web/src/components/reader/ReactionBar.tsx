import {
  REACTION_EMOJIS,
  REACTION_EMOJI_GLYPHS,
  type ReactionEmoji,
  type ReactionSummary,
} from '@ireport/core'
import { SmilePlus } from 'lucide-react'
import { useState } from 'react'
import { REACTION_EMOJI_LABELS, REACTION_PICKER_ITEMS } from '@/lib/article-api'

export interface ReactionBarProps {
  reactions: ReactionSummary | undefined
  currentUserId: number | null
  disabled?: boolean
  onToggle: (emoji: ReactionEmoji, nextActive: boolean) => Promise<void> | void
}

/**
 * GitHub-style emoji reaction pill row + 8-emoji quick picker.
 */
export function ReactionBar({
  reactions,
  currentUserId,
  disabled = false,
  onToggle,
}: ReactionBarProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busyEmoji, setBusyEmoji] = useState<ReactionEmoji | null>(null)

  const activeEntries = REACTION_EMOJIS.map((emoji) => {
    const bucket = reactions?.[emoji]
    if (!bucket || bucket.count <= 0) return null
    const mine = currentUserId !== null && bucket.users.includes(currentUserId)
    return { emoji, count: bucket.count, mine }
  }).filter((item): item is { emoji: ReactionEmoji; count: number; mine: boolean } => item !== null)

  const handleSelect = async (emoji: ReactionEmoji) => {
    if (disabled || busyEmoji !== null) return
    const bucket = reactions?.[emoji]
    const currentlyActive = Boolean(
      currentUserId !== null && bucket && bucket.users.includes(currentUserId),
    )
    setBusyEmoji(emoji)
    setPickerOpen(false)
    try {
      await onToggle(emoji, !currentlyActive)
    } finally {
      setBusyEmoji(null)
    }
  }

  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      {activeEntries.map(({ emoji, count, mine }) => {
        const glyph = REACTION_EMOJI_GLYPHS[emoji]
        const label = REACTION_EMOJI_LABELS[emoji]
        return (
          <button
            key={emoji}
            type="button"
            disabled={disabled || busyEmoji !== null}
            onClick={() => void handleSelect(emoji)}
            aria-label={`${mine ? '取消' : '添加'}${label}表情回应 (${count})`}
            aria-pressed={mine}
            className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition active:scale-95 disabled:opacity-50 ${
              mine
                ? 'border-sky-500/50 bg-sky-500/18 text-sky-800 dark:border-sky-400/50 dark:bg-sky-400/20 dark:text-sky-200'
                : 'border-black/10 bg-black/[0.04] text-neutral-700 hover:bg-black/[0.08] dark:border-white/15 dark:bg-white/[0.07] dark:text-neutral-200 dark:hover:bg-white/[0.12]'
            }`}
          >
            <span aria-hidden="true" className="text-[12px] leading-none">
              {glyph}
            </span>
            <span className="font-mono text-[10.5px]">{count}</span>
          </button>
        )
      })}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setPickerOpen((v) => !v)}
        aria-label="添加表情回应"
        aria-expanded={pickerOpen}
        className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-black/[0.04] text-neutral-600 transition hover:bg-black/[0.08] hover:text-neutral-900 dark:border-white/15 dark:bg-white/[0.06] dark:text-neutral-300 dark:hover:bg-white/[0.12] dark:hover:text-white"
      >
        <SmilePlus className="size-3.5" />
      </button>

      {pickerOpen && (
        <div
          role="group"
          aria-label="选择表情回应"
          className="mt-1 flex w-full flex-wrap items-center gap-1 rounded-2xl border border-black/10 bg-white/95 p-1.5 shadow-lg backdrop-blur-xl dark:border-white/15 dark:bg-neutral-900/95"
        >
          {REACTION_PICKER_ITEMS.map((item) => {
            const bucket = reactions?.[item.emoji]
            const mine = Boolean(
              currentUserId !== null && bucket && bucket.users.includes(currentUserId),
            )
            return (
              <button
                key={item.emoji}
                type="button"
                disabled={busyEmoji !== null}
                onClick={() => void handleSelect(item.emoji)}
                aria-label={`${mine ? '取消' : '添加'}${item.label}表情`}
                aria-pressed={mine}
                className={`inline-flex size-8 cursor-pointer items-center justify-center rounded-xl text-base transition hover:scale-110 active:scale-95 ${
                  mine
                    ? 'bg-sky-500/20 ring-1 ring-sky-500/50'
                    : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.1]'
                }`}
              >
                <span aria-hidden="true">{item.glyph}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
