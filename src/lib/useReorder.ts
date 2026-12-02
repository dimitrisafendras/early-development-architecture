import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

/** Where an item sat in its list, by layout — a running animation does not move it. */
type Place = { left: number; top: number }

/**
 * Reorder a short list by dragging an item or by moving it with the arrow keys.
 *
 * Give every item's `<li>` a `data-reorder-key`, spread `itemProps(key)` on the
 * button inside it, and put `listRef` on the list. `shown` is the order to
 * render: the caller's `order`, or the order of a drag that has not ended yet.
 *
 * Decisions worth knowing:
 *
 * - **The drop target comes from where the slots were when the drag began,**
 *   not from what is under the pointer. Items slide to their new slots, so for
 *   a moment the item under the pointer is the one that just left — reading the
 *   DOM there swaps the two back, and they trade places for as long as the
 *   pointer rests. The slots themselves do not move: every item is one size.
 * - **A drag saves once, when it ends.** `commit` writes to the account, and a
 *   drag across five rows is one decision, not five.
 * - **The arrow keys are the same control, not a fallback.** Up and Down move
 *   by a row (`columns` at a time), Left and Right by one, Home and End to the
 *   ends; focus stays on the item that moved.
 * - **Items slide rather than jump** — a list that reshuffles in one frame
 *   leaves the eye to work out what went where. Not under reduced motion.
 */
export function useReorder(order: string[], commit: (next: string[]) => void, columns = 1) {
  const [draft, setDraft] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  /** The last keyboard move, for the caller to announce. */
  const [moved, setMoved] = useState<{ key: string; index: number } | null>(null)
  const shown = draft ?? order
  const shownRef = useRef(shown)
  shownRef.current = shown

  const listRef = useRef<HTMLUListElement>(null)
  const drag = useRef<{ key: string; slots: DOMRect[] } | null>(null)
  const before = useRef<Map<string, Place> | null>(null)
  const refocus = useRef<string | null>(null)

  const cells = () => [...(listRef.current?.querySelectorAll<HTMLElement>('[data-reorder-key]') ?? [])]

  /** Remember where everything is, so the next render can slide from there. */
  const snapshot = () => {
    before.current = new Map(cells().map((el) => [el.dataset.reorderKey!, { left: el.offsetLeft, top: el.offsetTop }]))
  }

  const signature = shown.join('|')
  useLayoutEffect(() => {
    const was = before.current
    before.current = null
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const el of cells()) {
      const key = el.dataset.reorderKey!
      const from = was?.get(key)
      if (from && !still && (from.left !== el.offsetLeft || from.top !== el.offsetTop)) {
        el.animate(
          [
            { transform: `translate(${from.left - el.offsetLeft}px, ${from.top - el.offsetTop}px)` },
            { transform: 'none' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
        )
      }
      // Moving a node can drop its focus; the item that moved keeps it.
      if (refocus.current === key) el.querySelector<HTMLElement>('button')?.focus()
    }
    refocus.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  const moveTo = (key: string, index: number): string[] | null => {
    const current = shownRef.current
    const to = Math.max(0, Math.min(current.length - 1, index))
    if (to === current.indexOf(key)) return null
    const next = current.filter((k) => k !== key)
    next.splice(to, 0, key)
    return next
  }

  const end = () => {
    if (!drag.current) return
    drag.current = null
    setDragging(null)
    const final = shownRef.current
    setDraft(null)
    if (final.join('|') !== order.join('|')) commit(final)
  }

  const itemProps = (key: string) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      drag.current = { key, slots: cells().map((el) => el.getBoundingClientRect()) }
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragging(key)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current
      if (!d || d.key !== key) return
      // The slot whose centre is nearest: works for a column and for a grid.
      let nearest = 0
      let least = Infinity
      d.slots.forEach((slot, i) => {
        const dx = e.clientX - (slot.left + slot.width / 2)
        const dy = e.clientY - (slot.top + slot.height / 2)
        if (dx * dx + dy * dy < least) {
          least = dx * dx + dy * dy
          nearest = i
        }
      })
      const next = moveTo(key, nearest)
      if (!next) return
      snapshot()
      setDraft(next)
    },
    onPointerUp: end,
    onPointerCancel: end,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const from = shownRef.current.indexOf(key)
      const steps: Record<string, number> = {
        ArrowUp: from - columns,
        ArrowDown: from + columns,
        ArrowLeft: from - 1,
        ArrowRight: from + 1,
        Home: 0,
        End: shownRef.current.length - 1,
      }
      if (!(e.key in steps)) return
      e.preventDefault()
      const next = moveTo(key, steps[e.key])
      if (!next) return
      snapshot()
      refocus.current = key
      setMoved({ key, index: next.indexOf(key) })
      commit(next)
    },
  })

  return { shown, listRef, dragging, moved, itemProps }
}
