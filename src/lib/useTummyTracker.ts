import { useCallback, useEffect, useRef, useState } from 'react'
import { isSupabaseEnabled } from './supabase'
import { useSession } from './use-session'
import { todayKey } from './schedule'
import { announceLogChange, useLogChanges } from './logSync'
import { useRemoteChanges } from './liveSync'
import {
  listSessionsSince,
  findOpenSession,
  isSessionOpen,
  openSession,
  closeSession,
  insertClosedSession,
  updateSession,
  deleteSession,
  type TummySession,
} from './db'

const ACTIVE_START = 'eda-tummy-active'
const ACTIVE_REMOTE_ID = 'eda-tummy-active-id'
const LOCAL_SESSIONS = 'eda-tummy-local'
const STALE_MS = 3 * 60 * 60 * 1000 // 3h — forgotten sessions auto-discard
/**
 * What this device is doing to the account's running session right now.
 * Module state, because every mounted copy of the hook shares one timer.
 *
 * `opening` is the insert of a session just started. A stop pressed before it
 * returned had no row to close: it banked the minutes on this device and left
 * the row open on the account, to be "resumed" by the next page load.
 * `stopping` counts stops in progress, during which a change from another
 * device must not start the timer again from the row that is still open.
 */
let opening: Promise<TummySession | null> | null = null
let stopping = 0

interface LocalSession {
  id: string
  started_at: string
  ended_at: string
  /** Absent on rows written before sessions were scoped to a child. */
  baby_id?: string | null
}

function loadLocal(): LocalSession[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SESSIONS) ?? '[]')
  } catch {
    return []
  }
}

/**
 * This child's sessions, plus any from before sessions were scoped to a child.
 *
 * The signed-out path was one undifferentiated list, so a second baby inherited
 * the first's whole history. Unassigned rows are the legacy bucket — see
 * `forBaby` in `db.ts` for why they are kept rather than hidden — and `stop`
 * and `addManual` now stamp every new row, so the bucket drains.
 */
function localForBaby(babyId: string | null): LocalSession[] {
  return loadLocal().filter((s) => (s.baby_id ?? null) === babyId || s.baby_id == null)
}
function saveLocal(list: LocalSession[]) {
  localStorage.setItem(LOCAL_SESSIONS, JSON.stringify(list))
}

/** Start of the history window kept in memory (90 days). The week chart and
 *  streak still derive their own 7-day slice from this set. */
function historyStartISO(): string {
  const d = new Date()
  d.setDate(d.getDate() - 89)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export interface TrackerSession {
  id: string
  started_at: string
  ended_at: string
}

export function useTummyTracker(babyId: string | null, householdId: string | null = null) {
  const { session } = useSession()
  const signedIn = isSupabaseEnabled && Boolean(session)
  const [activeStart, setActiveStart] = useState<Date | null>(null)
  const [sessions, setSessions] = useState<TrackerSession[]>([])
  const [, setTick] = useState(0)

  /**
   * Guards against a stale fetch overwriting a fresh one.
   *
   * `refreshSessions` now depends on `babyId`, which arrives asynchronously —
   * so a load fires once for "no baby yet" and again for the real child, and
   * whichever *resolves* last wins. The unscoped one usually did, wiping a
   * populated history back to empty a beat after it appeared. Only the newest
   * request may write.
   */
  const latestRequest = useRef(0)

  const refreshSessions = useCallback(async () => {
    const request = (latestRequest.current += 1)
    const apply = (rows: TrackerSession[]) => {
      if (request === latestRequest.current) setSessions(rows)
    }
    if (signedIn) {
      const rows = await listSessionsSince(historyStartISO(), babyId)
      apply(
        rows
          .filter((r): r is TummySession & { ended_at: string } => Boolean(r.ended_at))
          .map((r) => ({ id: r.id, started_at: r.started_at, ended_at: r.ended_at })),
      )
    } else {
      const cutoff = new Date(historyStartISO()).getTime()
      apply(localForBaby(babyId).filter((s) => new Date(s.started_at).getTime() >= cutoff))
    }
  }, [signedIn, babyId])

  // Bootstrap: resume an in-progress session or discard a stale one.
  useEffect(() => {
    let cancelled = false
    async function boot() {
      const storedStart = localStorage.getItem(ACTIVE_START)
      if (storedStart) {
        const start = new Date(storedStart)
        if (Date.now() - start.getTime() > STALE_MS) {
          // Forgotten — drop it (and any matching open remote row).
          localStorage.removeItem(ACTIVE_START)
          const rid = localStorage.getItem(ACTIVE_REMOTE_ID)
          if (signedIn && rid) await deleteSession(rid).catch(() => {})
          localStorage.removeItem(ACTIVE_REMOTE_ID)
        } else if (!cancelled) {
          setActiveStart(start)
        }
      } else if (signedIn) {
        // A session opened on another device counts as active here too — but it
        // gets the same staleness check as a local one. It used to be adopted
        // unconditionally, so a row left open by a sign-out (stop takes the
        // local branch and never closes the remote row) would be picked up days
        // later and shown as a session running for four thousand minutes.
        const open = await findOpenSession(babyId).catch(() => null)
        if (open && !cancelled) {
          const started = new Date(open.started_at)
          if (Date.now() - started.getTime() > STALE_MS) {
            await deleteSession(open.id).catch(() => {})
          } else {
            setActiveStart(started)
            localStorage.setItem(ACTIVE_START, open.started_at)
            localStorage.setItem(ACTIVE_REMOTE_ID, open.id)
          }
        }
      }
      await refreshSessions().catch(() => {})
    }
    void boot()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, babyId])

  // Other mounted copies of this hook changed the log — see `logSync.ts`.
  const self = useRef({}).current
  const reload = useCallback(() => {
    const stored = localStorage.getItem(ACTIVE_START)
    setActiveStart(stored ? new Date(stored) : null)
    void refreshSessions().catch(() => {})
  }, [refreshSessions])
  useLogChanges(self, reload)

  /**
   * Another device changed the sessions — see `liveSync.ts`.
   *
   * The list is read again, as in the other logs. The *timer* needs more,
   * because it lives in this device's storage and not in the list: a session
   * the other parent started must start running here, and one they stopped
   * must stop. The bootstrap above did the first half, once, on load.
   *
   * It stops the timer only when the row it was following is no longer open.
   * "This child has no open session" is not enough — the timer is one per
   * device, so it can belong to a child that is not the one on screen.
   */
  const latestSync = useRef(0)
  const syncRemote = useCallback(async () => {
    void refreshSessions().catch(() => {})
    if (!signedIn) return
    const request = (latestSync.current += 1)
    try {
      const open = await findOpenSession(babyId)
      if (request !== latestSync.current) return
      if (open) {
        const started = new Date(open.started_at)
        // Not while this device is stopping it, and not a forgotten one (the
        // bootstrap deletes those).
        if (stopping > 0 || Date.now() - started.getTime() > STALE_MS) return
        localStorage.setItem(ACTIVE_START, open.started_at)
        localStorage.setItem(ACTIVE_REMOTE_ID, open.id)
        setActiveStart((prev) => (prev?.getTime() === started.getTime() ? prev : started))
        return
      }
      const followed = localStorage.getItem(ACTIVE_REMOTE_ID)
      if (!followed || (await isSessionOpen(followed))) return
      if (request !== latestSync.current) return
      // Read again: this device can have started another one meanwhile.
      if (localStorage.getItem(ACTIVE_REMOTE_ID) !== followed) return
      localStorage.removeItem(ACTIVE_START)
      localStorage.removeItem(ACTIVE_REMOTE_ID)
      setActiveStart(null)
    } catch {
      // No network: the timer stays as it is, and the next change tries again.
    }
  }, [signedIn, babyId, refreshSessions])
  const onRemote = useCallback(() => void syncRemote(), [syncRemote])
  useRemoteChanges('tummy_sessions', onRemote)

  // Live elapsed clock while a session runs.
  useEffect(() => {
    if (!activeStart) return
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [activeStart])

  const start = useCallback(async () => {
    const now = new Date()
    setActiveStart(now)
    localStorage.setItem(ACTIVE_START, now.toISOString())
    announceLogChange(self)
    if (signedIn) {
      const insert = openSession(babyId, now.toISOString(), householdId).catch(() => null)
      opening = insert
      const row = await insert
      if (opening === insert) opening = null
      if (row) localStorage.setItem(ACTIVE_REMOTE_ID, row.id)
    }
  }, [signedIn, babyId, householdId, self])

  const stop = useCallback(async () => {
    if (!activeStart) return
    const endedAt = new Date().toISOString()
    const startedAt = activeStart.toISOString()
    setActiveStart(null)
    localStorage.removeItem(ACTIVE_START)
    stopping += 1
    try {
      // The start has not reached the account yet: wait for its row, which
      // `start` then records, so that this stop closes it.
      if (signedIn && opening) await opening
      const rid = localStorage.getItem(ACTIVE_REMOTE_ID)
      localStorage.removeItem(ACTIVE_REMOTE_ID)
      if (signedIn && rid) {
        await closeSession(rid, endedAt).catch(() => {})
      } else {
        const local = loadLocal()
        local.push({ id: crypto.randomUUID(), started_at: startedAt, ended_at: endedAt, baby_id: babyId })
        saveLocal(local)
      }
    } finally {
      stopping -= 1
    }
    await refreshSessions().catch(() => {})
    announceLogChange(self)
  }, [activeStart, signedIn, babyId, refreshSessions])

  /**
   * Log a session that has already happened — the one you forgot to time.
   *
   * Same two paths as `stop`, so a hand-logged session is indistinguishable
   * from a timed one everywhere downstream: same table, same local list, same
   * `household_id`, so the rest of the household sees it too.
   */
  const addManual = useCallback(
    async (startedAt: string, endedAt: string) => {
      if (signedIn) {
        await insertClosedSession(babyId, startedAt, endedAt, householdId).catch(() => {})
      } else {
        const local = loadLocal()
        local.push({
          id: crypto.randomUUID(),
          started_at: startedAt,
          ended_at: endedAt,
          baby_id: babyId,
        })
        saveLocal(local)
      }
      await refreshSessions().catch(() => {})
      announceLogChange(self)
    },
    [signedIn, babyId, householdId, refreshSessions],
  )

  const update = useCallback(
    async (id: string, patch: { started_at?: string; ended_at?: string }) => {
      if (signedIn) {
        await updateSession(id, patch).catch(() => {})
      } else {
        saveLocal(loadLocal().map((s) => (s.id === id ? { ...s, ...patch } : s)))
      }
      await refreshSessions().catch(() => {})
      announceLogChange(self)
    },
    [signedIn, refreshSessions],
  )

  const remove = useCallback(
    async (id: string) => {
      if (signedIn) {
        await deleteSession(id).catch(() => {})
      } else {
        saveLocal(loadLocal().filter((s) => s.id !== id))
      }
      await refreshSessions().catch(() => {})
      announceLogChange(self)
    },
    [signedIn, refreshSessions],
  )

  const today = todayKey()
  const todaySessions = sessions.filter((s) => todayKey(new Date(s.started_at)) === today)

  // Not counting the running session yet; it lands on stop.
  const completedMinutes = todaySessions.reduce((sum, s) => {
    const ms = new Date(s.ended_at).getTime() - new Date(s.started_at).getTime()
    return sum + Math.max(0, ms) / 60000
  }, 0)

  const elapsedSeconds = activeStart
    ? Math.floor((Date.now() - activeStart.getTime()) / 1000)
    : 0

  return {
    signedIn,
    isRunning: Boolean(activeStart),
    /** When the running session started, so a hand-logged one can refuse to
     *  overlap it — those minutes get banked again on stop. */
    activeStart,
    elapsedSeconds,
    sessions,
    todaySessions,
    /** Exact, deliberately unrounded: rounding here made two displays of one
     *  fact disagree — the readout could show "5 / 5 min" off 4:35 of real
     *  time, and `remaining` could round to 0 while the target was not met.
     *  Callers round at the last moment. */
    completedMinutes,
    start,
    stop,
    addManual,
    update,
    remove,
    refreshSessions,
  }
}

/** Cumulative minutes per day for the last 7 days (oldest → newest). */
export function useWeeklyMinutes(sessions: TrackerSession[], signedIn: boolean) {
  void signedIn
  const days: { key: string; minutes: number }[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    days.push({ key: todayKey(d), minutes: 0 })
  }
  for (const s of sessions) {
    const key = todayKey(new Date(s.started_at))
    const bucket = days.find((d) => d.key === key)
    if (bucket) {
      const ms = new Date(s.ended_at).getTime() - new Date(s.started_at).getTime()
      bucket.minutes += Math.max(0, ms) / 60000
    }
  }
  return days
}
