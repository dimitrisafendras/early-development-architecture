import { useEffect } from 'react'

/**
 * Lets every mounted copy of a log hook hear that a log changed.
 *
 * `useFeedLog` and `useSleepLog` each keep their own copy of the list, and the
 * app mounts several at once: the form that logs a feed, the header, the
 * notifications, and the day schedule that shifts itself to the last log.
 * Without this only the copy that made the change re-read it, so a feed logged
 * in the moment card left the schedule beside it where it was until a reload.
 *
 * `source` is any object unique to one hook instance (a ref's value); a hook
 * ignores its own announcement, because it has already refreshed.
 */
const EVENT = 'eda-logs-changed'

export function announceLogChange(source: object) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: source }))
}

export function useLogChanges(source: object, onChange: () => void) {
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent).detail !== source) onChange()
    }
    window.addEventListener(EVENT, handler)
    return () => window.removeEventListener(EVENT, handler)
  }, [source, onChange])
}
