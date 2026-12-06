import { useEffect } from 'react'
import { useAppStore, type AgeSchedule } from '../store'
import { getBabyPrograms, saveBabyPrograms } from './db'
import { useBabies } from './useBabies'
import { onRemoteChange } from './liveSync'

/**
 * **The day programs of a child are one list, on the child's account row.**
 *
 * They used to live in each browser, so two parents of one baby each had their
 * own day. With a child on file, `babies.day_programs` is now the source and
 * `customSchedules` in the store is its copy — kept there so every reader
 * (`useSchedule`, the editor, the reminders) stays synchronous and the app
 * still opens with no network. Signed out, or with no child, the list is this
 * device's own, as before.
 *
 * The rules, in the order `pull` applies them:
 *
 * 1. **An edit not yet saved wins.** The list is this child's and is marked
 *    dirty — it was changed here, perhaps with no network — so it is written,
 *    not replaced. Last write wins, on the whole list.
 * 2. **The account has programs: they replace the list.** Programs made on
 *    this device for no child are dropped; there are no local programs beside
 *    a shared one.
 * 3. **The account has none (`null`).** Programs from before they were shared
 *    (no child recorded for them) become this child's and are uploaded once.
 *    Programs of *another* child are not: the list empties and the built-in day
 *    applies.
 *
 * `null` and `[]` are different on the account: `[]` is "somebody deleted them
 * all", and it replaces the list like any other value.
 */

/** A run of edits is one write. `/schedule` autosaves on every keystroke. */
const SAVE_DELAY = 800

/** Only the fields the app reads; anything else on the row is not a program. */
function asPrograms(value: unknown): AgeSchedule[] | null {
  if (!Array.isArray(value)) return null
  return value.filter(
    (p): p is AgeSchedule =>
      !!p &&
      typeof p === 'object' &&
      typeof (p as AgeSchedule).id === 'string' &&
      typeof (p as AgeSchedule).fromMonths === 'number' &&
      Array.isArray((p as AgeSchedule).slots),
  )
}

const same = (a: AgeSchedule[], b: AgeSchedule[]) => JSON.stringify(a) === JSON.stringify(b)

/** Write the list as it is now, and mark it saved if it did not change meanwhile. */
async function push(babyId: string) {
  const list = useAppStore.getState().customSchedules
  try {
    await saveBabyPrograms(babyId, list)
  } catch {
    // No network, or the row could not be written: the list stays dirty and
    // the next pull (the app comes back to the front) tries again.
    return
  }
  const state = useAppStore.getState()
  // An edit during the write has its own write scheduled; leave it dirty.
  if (state.scheduleBabyId === babyId && state.customSchedules === list) state.markSchedulesSaved()
}

/**
 * Keeps the store's programs and the current child's account row the same.
 * Mounted once, in `Layout`.
 */
export function useScheduleSync() {
  const { currentBabyId, ready } = useBabies()
  const babyId = ready ? currentBabyId : null

  useEffect(() => {
    if (!babyId) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined

    const save = (delay: number) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        void push(babyId)
      }, delay)
    }

    const pull = async () => {
      let remote: AgeSchedule[] | null
      try {
        remote = asPrograms(await getBabyPrograms(babyId))
      } catch {
        return
      }
      if (!alive) return
      // Read after the request: an edit can land while it is in flight.
      const state = useAppStore.getState()
      const mine = state.scheduleBabyId === babyId
      if (mine && state.scheduleDirty) {
        // A write that is already waiting keeps its delay. Each write of this
        // device comes back as a change of the row; to write at once on that
        // would turn a run of keystrokes into one write for each.
        if (timer === undefined) save(0)
        return
      }
      if (remote === null) {
        if (state.scheduleBabyId === null && state.customSchedules.length) {
          state.claimSchedules(babyId)
          save(0)
        } else if (!mine) {
          state.adoptSchedules(babyId, [])
        }
        return
      }
      if (!mine || !same(remote, state.customSchedules)) state.adoptSchedules(babyId, remote)
    }

    void pull()

    // An edit on this device: `setCustomSchedules` marks the list dirty.
    const unsubscribe = useAppStore.subscribe((state, prev) => {
      if (state.customSchedules === prev.customSchedules) return
      if (state.scheduleDirty && state.scheduleBabyId === babyId) save(SAVE_DELAY)
    })

    // The other parent's change: the programs are a column of the child's
    // row, so a change of `babies` is the signal. `liveSync` sends it when the
    // row changes and when the app comes back to the front.
    const stopRemote = onRemoteChange('babies', () => void pull())
    // The tab goes away before the delay ends: write now, as `/schedule` does
    // for its own autosave.
    const onHide = () => {
      const state = useAppStore.getState()
      if (state.scheduleDirty && state.scheduleBabyId === babyId) {
        clearTimeout(timer)
        void push(babyId)
      }
    }
    window.addEventListener('pagehide', onHide)

    return () => {
      alive = false
      unsubscribe()
      stopRemote()
      window.removeEventListener('pagehide', onHide)
      // Another child was selected with a write still waiting: it belongs to
      // this child, so it goes now. `onHide` writes only a list that is dirty.
      clearTimeout(timer)
      onHide()
    }
  }, [babyId])
}
