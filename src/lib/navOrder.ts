import { useEffect, useMemo } from 'react'
import { useAppStore } from '../store'
import { bottomTabs, inNavOrder, navDestinations, type AppArea, type NavDestination } from './appAreas'
import { supabase } from './supabase'
import { useSession } from './use-session'

/**
 * The order of the navigation, as the person arranged it.
 *
 * One order for the three places the destinations are listed — the desktop
 * rail, the phone's menu and its bottom tab bar — so moving "Feed" up moves it
 * up everywhere.
 *
 * **Where it is kept.** In the store (localStorage), so it works signed out and
 * paints at once; and, signed in, in the account's `user_metadata` under
 * `nav_order`, so a second device has it. The account's copy is the one that
 * travels: on sign-in, on load and when the app comes back to the front, the
 * account's order replaces this device's. A device whose account has no order
 * yet gives it its own.
 *
 * `user_metadata` rather than a table: it is a list of nine paths that belongs
 * to one person, it needs no schema, no policy and no migration on the hosted
 * project, and Supabase hands it back with the session.
 */
const META_KEY = 'nav_order'

/** Counts local changes, so a pull that started before one does not undo it. */
let edits = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saving = false
let lastPull = 0

/** A stored order we are willing to use: a short list of distinct app paths. */
function validOrder(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 40) return null
  if (!value.every((v) => typeof v === 'string' && v.startsWith('/'))) return null
  return new Set(value).size === value.length ? (value as string[]) : null
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])

async function push() {
  if (!supabase) return
  saving = true
  try {
    const { data } = await supabase.auth.getSession()
    if (data.session) {
      await supabase.auth.updateUser({ data: { [META_KEY]: useAppStore.getState().navOrder } })
    }
  } catch {
    // Offline, or signed out meanwhile: the order is still on this device, and
    // the next change sends it again.
  } finally {
    saving = false
  }
}

/** Set the order, here and on the account. An empty list is the default order. */
export function saveNavOrder(order: string[]) {
  useAppStore.getState().setNavOrder(order)
  edits += 1
  if (!supabase) return
  // A run of arrow-key moves is one change to the account, not one each.
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = undefined
    void push()
  }, 800)
}

/** Take the account's order, if it has one; give it ours if it has none. */
async function pull() {
  if (!supabase) return
  lastPull = Date.now()
  const started = edits
  try {
    const { data } = await supabase.auth.getUser()
    // Changed here while we asked: what we have is newer than the answer.
    if (!data.user || started !== edits || saveTimer || saving) return
    const local = useAppStore.getState().navOrder
    const remote = validOrder(data.user.user_metadata?.[META_KEY])
    if (remote) {
      if (!same(remote, local)) useAppStore.getState().setNavOrder(remote)
    } else if (local.length) {
      void push()
    }
  } catch {
    // Offline: keep what this device has.
  }
}

/** Keep this device's order in step with the account's. Mount once, in the shell. */
export function useNavOrderSync() {
  const { session } = useSession()
  const userId = session?.user.id
  useEffect(() => {
    if (!userId) return
    void pull()
    // A phone keeps the app open for days; the order changed on the laptop
    // should be there when the phone is picked up, not after a restart.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPull > 60_000) void pull()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [userId])
}

/** Every destination of the rail and the phone's menu, in the person's order. */
export function useNavItems(): NavDestination[] {
  const order = useAppStore((s) => s.navOrder)
  return useMemo(() => inNavOrder(navDestinations, order), [order])
}

/** The bottom bar's tabs, in the same order. */
export function useBottomTabs(): AppArea[] {
  const order = useAppStore((s) => s.navOrder)
  return useMemo(() => inNavOrder(bottomTabs, order), [order])
}
