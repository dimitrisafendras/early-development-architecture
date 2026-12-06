import { useEffect } from 'react'
import { supabase } from './supabase'
import { useSession } from './use-session'

/**
 * **What another device writes is on this screen without a reload.**
 *
 * Every list in the app was read when its page opened and again only after a
 * change made *here* (`logSync.ts`). Two parents share one child, so a feed
 * logged on one phone was missing on the other until somebody reloaded — and
 * "when was the last feed?" is the one question this app must never answer
 * with old data.
 *
 * Two sources tell this device that the account changed, and both end in the
 * same announcement:
 *
 * 1. **Supabase Realtime** — one channel, one `postgres_changes` listener per
 *    shared table (migration 0009 puts them in the publication). The payload
 *    is not used: an event means "this table changed", and each reader reads
 *    its list again with its own scope and window. That is why a DELETE, which
 *    arrives with an id and nothing else, needs no special case.
 * 2. **Coming back.** A phone suspends the socket of an app in the background,
 *    and the events sent meanwhile are gone. So when the app comes to the
 *    front, the network returns, or the channel joins again, everything is
 *    read again. This also keeps the app correct where Realtime is not
 *    available at all.
 *
 * A reader subscribes with `useRemoteChanges` (or `onRemoteChange` outside
 * React). It must read again *quietly*: no loading state, because nothing the
 * person did started it.
 */

/** The tables a household shares — the same list as migration 0009. */
export const LIVE_TABLES = [
  'feed_logs',
  'sleep_logs',
  'tummy_sessions',
  'baby_measurements',
  'babies',
] as const
export type LiveTable = (typeof LIVE_TABLES)[number]

const EVENT = 'eda-remote-change'
/** One write is often several rows (a sleep is an insert, then an update). */
const SETTLE_MS = 150
/** `focus` and `visibilitychange` both fire when the app comes to the front. */
const RESYNC_GAP_MS = 3_000

/** `null` = everything may have changed. */
function announce(table: LiveTable | null) {
  window.dispatchEvent(new CustomEvent<LiveTable | null>(EVENT, { detail: table }))
}

/**
 * Call `onChange` when one of `tables` changed on the account, or when
 * everything must be read again. Returns the function that stops it.
 */
export function onRemoteChange(tables: LiveTable | LiveTable[], onChange: () => void): () => void {
  const wanted = Array.isArray(tables) ? tables : [tables]
  const handler = (e: Event) => {
    const table = (e as CustomEvent<LiveTable | null>).detail
    if (table === null || wanted.includes(table)) onChange()
  }
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}

/** `onRemoteChange` for a component. Give it a stable `onChange`. */
export function useRemoteChanges(tables: LiveTable | LiveTable[], onChange: () => void) {
  // The list is spelled out at each call, so its identity changes each render.
  const key = Array.isArray(tables) ? tables.join(',') : tables
  useEffect(
    () => onRemoteChange(key.split(',') as LiveTable[], onChange),
    [key, onChange],
  )
}

/**
 * Opens the channel for the signed-in account and announces its changes.
 * Mounted once, in `Layout`. Signed out there is nothing to listen to: the
 * lists are this device's own.
 */
export function useLiveSync() {
  const { session } = useSession()
  const userId = session?.user?.id ?? null

  useEffect(() => {
    if (!supabase || !userId) return
    const client = supabase

    const timers = new Map<LiveTable, ReturnType<typeof setTimeout>>()
    const changed = (table: LiveTable) => {
      clearTimeout(timers.get(table))
      timers.set(
        table,
        setTimeout(() => {
          timers.delete(table)
          announce(table)
        }, SETTLE_MS),
      )
    }

    let lastResync = 0
    const resync = () => {
      const now = Date.now()
      if (now - lastResync < RESYNC_GAP_MS) return
      lastResync = now
      announce(null)
    }

    let channel = client.channel(`live:${userId}`)
    for (const table of LIVE_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () =>
        changed(table),
      )
    }
    // The first join follows the first read of every list by a moment, so it
    // reads nothing again. A later join means the socket was gone for a time.
    let joined = false
    channel.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      if (joined) resync()
      joined = true
    })

    const onVisible = () => {
      if (document.visibilityState === 'visible') resync()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('online', onVisible)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('online', onVisible)
      for (const timer of timers.values()) clearTimeout(timer)
      void client.removeChannel(channel)
    }
  }, [userId])
}
