import { useCallback, useEffect, useState } from 'react'
import { isSupabaseEnabled } from './supabase'
import { useSession } from './use-session'
import {
  listBabies,
  createBaby as dbCreateBaby,
  updateBaby as dbUpdateBaby,
  deleteBaby as dbDeleteBaby,
  type Baby,
} from './db'
import type { Palette } from '../store'
import { useRemoteChanges } from './liveSync'

const CURRENT_BABY_KEY = 'eda-current-baby'
/** Tells every mounted copy of this hook which child was selected. */
const CURRENT_BABY_EVENT = 'eda-current-baby-changed'

// Module cache so navigating between routes shows the last-known babies
// instantly and only shows a loading state on the very first fetch per user.
let babyCache: Baby[] | null = null
let cacheUserId: string | null = null

// A change from another device reaches every mounted copy at the same moment,
// and the shell alone mounts six. They share one read. Only that read is
// shared: after a write of its own a copy asks again, because a read that
// started before the write does not have it.
let remoteRead: { userId: string | null; rows: Promise<Baby[]> } | null = null
function readBabiesOnce(userId: string | null): Promise<Baby[]> {
  if (remoteRead?.userId === userId) return remoteRead.rows
  const read = { userId, rows: listBabies() }
  remoteRead = read
  const done = () => {
    if (remoteRead === read) remoteRead = null
  }
  read.rows.then(done, done)
  return read.rows
}

/**
 * Babies for the signed-in user, plus the currently-selected baby. Baby data
 * is inherently per-account, so it only loads when Supabase is configured and
 * a session exists; otherwise `babies` is empty and the UI shows a sign-in
 * nudge. The selected baby id is remembered in localStorage.
 */
export function useBabies() {
  const { session, loading: sessionLoading } = useSession()
  const userId = session?.user?.id ?? null
  const cacheValid = babyCache !== null && cacheUserId === userId
  const [babies, setBabies] = useState<Baby[]>(cacheValid ? (babyCache as Baby[]) : [])
  // Only "loading" when we have no cached data for this user yet.
  const [loading, setLoading] = useState(!cacheValid)
  const [currentBabyId, setCurrentBabyIdState] = useState<string | null>(
    () => localStorage.getItem(CURRENT_BABY_KEY),
  )

  const refresh = useCallback(async () => {
    if (!isSupabaseEnabled || !session) {
      babyCache = []
      cacheUserId = userId
      setBabies([])
      setLoading(false)
      return
    }
    try {
      const rows = await listBabies()
      babyCache = rows
      cacheUserId = userId
      setBabies(rows)
    } finally {
      setLoading(false)
    }
  }, [session, userId])

  useEffect(() => {
    // Seed instantly from cache when it matches, then refresh in the background.
    if (babyCache !== null && cacheUserId === userId) {
      setBabies(babyCache)
      setLoading(false)
    } else {
      setLoading(true)
    }
    void refresh()
  }, [refresh, userId])

  // Another device added, renamed or removed a child — see `liveSync.ts`.
  const reloadRemote = useCallback(() => {
    if (!isSupabaseEnabled || !session) return
    readBabiesOnce(userId)
      .then((rows) => {
        babyCache = rows
        cacheUserId = userId
        setBabies(rows)
      })
      .catch(() => {})
  }, [session, userId])
  useRemoteChanges('babies', reloadRemote)

  const setCurrentBabyId = useCallback((id: string | null) => {
    setCurrentBabyIdState(id)
    if (id) localStorage.setItem(CURRENT_BABY_KEY, id)
    else localStorage.removeItem(CURRENT_BABY_KEY)
    window.dispatchEvent(new CustomEvent(CURRENT_BABY_EVENT, { detail: id }))
  }, [])

  // Each mounted copy keeps its own selection, and the shell mounts one that
  // never unmounts (`useScheduleSync`). Without this, a child selected on a
  // page stayed the old one there — and the day programs of one child would
  // be read and saved for the other.
  useEffect(() => {
    const follow = (e: Event) => setCurrentBabyIdState((e as CustomEvent<string | null>).detail)
    window.addEventListener(CURRENT_BABY_EVENT, follow)
    return () => window.removeEventListener(CURRENT_BABY_EVENT, follow)
  }, [])

  const createBaby = useCallback(
    async (input: { name: string; birth_date: string; palette: Palette; household_id?: string | null }) => {
      const baby = await dbCreateBaby(input)
      await refresh()
      setCurrentBabyId(baby.id)
      return baby
    },
    [refresh, setCurrentBabyId],
  )

  const updateBaby = useCallback(
    async (id: string, patch: { name?: string; birth_date?: string; palette?: Palette }) => {
      await dbUpdateBaby(id, patch)
      await refresh()
    },
    [refresh],
  )

  const deleteBaby = useCallback(
    async (id: string) => {
      await dbDeleteBaby(id)
      if (currentBabyId === id) setCurrentBabyId(null)
      await refresh()
    },
    [currentBabyId, refresh, setCurrentBabyId],
  )

  // Keep the selection valid: fall back to the first baby when the stored id
  // is gone (e.g. deleted, or a different account signed in).
  const resolvedId =
    currentBabyId && babies.some((b) => b.id === currentBabyId)
      ? currentBabyId
      : (babies[0]?.id ?? null)
  const currentBaby = babies.find((b) => b.id === resolvedId) ?? null

  return {
    babies,
    currentBaby,
    currentBabyId: resolvedId,
    setCurrentBabyId,
    createBaby,
    updateBaby,
    deleteBaby,
    refresh,
    loading: loading || sessionLoading,
    session,
    ready: isSupabaseEnabled && Boolean(session),
  }
}
