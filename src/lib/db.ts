import { supabase } from './supabase'
import type { AgeSchedule, Palette } from '../store'

/**
 * Typed data-access for the synced feature tables. Every write stamps `owner`
 * with the current user id so the RLS `with check (owner = auth.uid())` passes.
 * All helpers throw if Supabase is unconfigured or no user is signed in — the
 * UI guards on `isSupabaseEnabled` + session before calling.
 */

export interface Baby {
  id: string
  owner: string
  household_id: string | null
  name: string
  birth_date: string
  palette: Palette
  created_at: string
}

export interface TummySession {
  id: string
  owner: string
  household_id: string | null
  baby_id: string | null
  started_at: string
  ended_at: string | null
}

export interface Measurement {
  id: string
  owner: string
  household_id: string | null
  baby_id: string
  measured_on: string
  weight_kg: number | null
  height_cm: number | null
  head_cm: number | null
  note: string | null
}

export interface ChecklistEntry {
  item_id: string
  checked: boolean
}

/**
 * One sleep, with a start and an end.
 *
 * `ended_at` null means the child is asleep *right now* — the same shape
 * `TummySession` uses for a running timer, and the reason this can be started at
 * bedtime and stopped in the morning rather than reconstructed afterwards.
 */
export interface SleepLog {
  id: string
  owner: string
  household_id: string | null
  baby_id: string | null
  started_at: string
  ended_at: string | null
  note: string | null
}

export type FeedMethod = 'bottle' | 'breast' | 'solid'
export interface FeedLog {
  id: string
  owner: string
  household_id: string | null
  baby_id: string | null
  fed_at: string
  method: FeedMethod
  amount_ml: number | null
  minutes: number | null
  note: string | null
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

async function currentUserId(): Promise<string> {
  const { data, error } = await client().auth.getUser()
  if (error || !data.user) throw new Error('Not signed in')
  return data.user.id
}

/* ------------------------------------------------------------------ babies */

export async function listBabies(): Promise<Baby[]> {
  const { data, error } = await client()
    .from('babies')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Baby[]
}

export async function createBaby(input: {
  name: string
  birth_date: string
  palette: Palette
  household_id?: string | null
}): Promise<Baby> {
  const owner = await currentUserId()
  const { data, error } = await client()
    .from('babies')
    .insert({ ...input, owner })
    .select()
    .single()
  if (error) throw error
  return data as Baby
}

export async function updateBaby(
  id: string,
  patch: { name?: string; birth_date?: string; palette?: Palette },
): Promise<void> {
  const { error } = await client().from('babies').update(patch).eq('id', id)
  if (error) throw error
}

/**
 * The day programs saved for one child, or `null` when nobody saved any yet.
 * Returned as stored: `scheduleSync` checks the shape before it trusts it.
 */
export async function getBabyPrograms(id: string): Promise<unknown> {
  const { data, error } = await client()
    .from('babies')
    .select('day_programs')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data as { day_programs?: unknown } | null)?.day_programs ?? null
}

/**
 * Replace the child's day programs. Throws when no row was written: an
 * update that row-level security filters out is not an error to Postgres,
 * and treating it as saved would mark a program clean that nobody else got.
 */
export async function saveBabyPrograms(id: string, programs: AgeSchedule[]): Promise<void> {
  const { data, error } = await client()
    .from('babies')
    .update({ day_programs: programs })
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('The day programs were not saved')
}

export async function deleteBaby(id: string): Promise<void> {
  const { error } = await client().from('babies').delete().eq('id', id)
  if (error) throw error
}

/* ----------------------------------------------------------- measurements */

export async function listMeasurements(babyId: string): Promise<Measurement[]> {
  const { data, error } = await client()
    .from('baby_measurements')
    .select('*')
    .eq('baby_id', babyId)
    .order('measured_on', { ascending: true })
    // Two rows can have one date (an edit can move a row onto a day that has
    // one). The row entered last is then the newer one, each time it is read.
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Measurement[]
}

export async function addMeasurement(input: {
  baby_id: string
  measured_on: string
  weight_kg?: number | null
  height_cm?: number | null
  head_cm?: number | null
  note?: string | null
  household_id?: string | null
}): Promise<Measurement> {
  const owner = await currentUserId()
  const { data, error } = await client()
    .from('baby_measurements')
    .insert({ ...input, owner })
    .select()
    .single()
  if (error) throw error
  return data as Measurement
}

/**
 * Correct a saved measurement: its date and its values. Throws when no row
 * was written: an update that row-level security filters out, or of a row the
 * other parent deleted, is not an error to Postgres, and the form would close
 * on a correction that nobody has.
 */
export async function updateMeasurement(
  id: string,
  patch: {
    measured_on?: string
    weight_kg?: number | null
    height_cm?: number | null
    head_cm?: number | null
  },
): Promise<void> {
  const { data, error } = await client()
    .from('baby_measurements')
    .update(patch)
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('The measurement was not saved')
}

export async function deleteMeasurement(id: string): Promise<void> {
  const { error } = await client().from('baby_measurements').delete().eq('id', id)
  if (error) throw error
}

/* --------------------------------------------------------- tummy sessions */

/**
 * How a query is narrowed to one child.
 *
 * Reads used to have no baby filter at all, while writes carried a `baby_id` —
 * so with two children in a household the younger one's tummy time filled the
 * elder's bar, "today" was the pooled total, and it was measured against
 * whichever child's age target happened to be selected.
 *
 * "Or unassigned" is the legacy bucket, not a convenience: every row written
 * since `openSession` has carried a `baby_id`, but rows from before a baby
 * existed have none, and dropping them would make a user's history disappear
 * the day they add a child. The bucket cannot grow, so it drains rather than
 * accumulating.
 */
function forBaby<T extends { or: (f: string) => T; is: (c: string, v: null) => T }>(
  query: T,
  babyId: string | null,
): T {
  return babyId ? query.or(`baby_id.eq.${babyId},baby_id.is.null`) : query.is('baby_id', null)
}

export async function listSessionsSince(
  isoDate: string,
  babyId: string | null = null,
): Promise<TummySession[]> {
  const { data, error } = await forBaby(
    client().from('tummy_sessions').select('*').gte('started_at', isoDate),
    babyId,
  ).order('started_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as TummySession[]
}

/** This baby's session still open (ended_at is null), newest first. */
export async function findOpenSession(babyId: string | null = null): Promise<TummySession | null> {
  const { data, error } = await forBaby(
    client().from('tummy_sessions').select('*').is('ended_at', null),
    babyId,
  )
    .order('started_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return (data?.[0] as TummySession) ?? null
}

/**
 * Whether this one session is still running. `false` also when the row is
 * gone: stopped and deleted look the same to a timer that was following it.
 */
export async function isSessionOpen(id: string): Promise<boolean> {
  const { data, error } = await client()
    .from('tummy_sessions')
    .select('id')
    .eq('id', id)
    .is('ended_at', null)
    .limit(1)
  if (error) throw error
  return Boolean(data?.length)
}

export async function openSession(
  babyId: string | null,
  startedAt: string,
  householdId: string | null = null,
): Promise<TummySession> {
  const owner = await currentUserId()
  const { data, error } = await client()
    .from('tummy_sessions')
    .insert({ owner, baby_id: babyId, started_at: startedAt, household_id: householdId })
    .select()
    .single()
  if (error) throw error
  return data as TummySession
}

export async function closeSession(id: string, endedAt: string): Promise<void> {
  const { error } = await client().from('tummy_sessions').update({ ended_at: endedAt }).eq('id', id)
  if (error) throw error
}

/** Insert an already-finished session (used when persisting local-only history on sign-in). */
export async function insertClosedSession(
  babyId: string | null,
  startedAt: string,
  endedAt: string,
  householdId: string | null = null,
): Promise<TummySession> {
  const owner = await currentUserId()
  const { data, error } = await client()
    .from('tummy_sessions')
    .insert({
      owner,
      baby_id: babyId,
      started_at: startedAt,
      ended_at: endedAt,
      // Carried like `openSession` does. Without it a hand-logged session was
      // the one kind the rest of the household could not see.
      household_id: householdId,
    })
    .select()
    .single()
  if (error) throw error
  return data as TummySession
}

export async function updateSession(
  id: string,
  patch: { started_at?: string; ended_at?: string },
): Promise<void> {
  const { error } = await client().from('tummy_sessions').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteSession(id: string): Promise<void> {
  const { error } = await client().from('tummy_sessions').delete().eq('id', id)
  if (error) throw error
}

/* ------------------------------------------------------ checklist entries */

/* ------------------------------------------------------------- feed logs */

export async function listFeedsSince(
  isoDate: string,
  babyId: string | null = null,
): Promise<FeedLog[]> {
  // Same defect and same fix as the sessions above: writes carried a `baby_id`
  // and reads ignored it, so one child's feeds counted as another's.
  const { data, error } = await forBaby(
    client().from('feed_logs').select('*').gte('fed_at', isoDate),
    babyId,
  ).order('fed_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as FeedLog[]
}

export async function addFeed(input: {
  baby_id: string | null
  household_id: string | null
  fed_at: string
  method: FeedMethod
  amount_ml?: number | null
  minutes?: number | null
  note?: string | null
}): Promise<FeedLog> {
  const owner = await currentUserId()
  const { data, error } = await client()
    .from('feed_logs')
    .insert({ ...input, owner })
    .select()
    .single()
  if (error) throw error
  return data as FeedLog
}

export async function updateFeed(
  id: string,
  patch: {
    fed_at?: string
    method?: FeedMethod
    amount_ml?: number | null
    minutes?: number | null
    note?: string | null
  },
): Promise<void> {
  const { error } = await client().from('feed_logs').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteFeed(id: string): Promise<void> {
  const { error } = await client().from('feed_logs').delete().eq('id', id)
  if (error) throw error
}

export async function getChecklistForDay(day: string): Promise<string[]> {
  const { data, error } = await client()
    .from('checklist_entries')
    .select('item_id, checked')
    .eq('day', day)
  if (error) throw error
  return (data ?? []).filter((r) => r.checked).map((r) => r.item_id as string)
}

export async function upsertChecklistEntry(
  day: string,
  itemId: string,
  checked: boolean,
): Promise<void> {
  const owner = await currentUserId()
  const { error } = await client()
    .from('checklist_entries')
    .upsert(
      { owner, day, item_id: itemId, checked, updated_at: new Date().toISOString() },
      { onConflict: 'owner,day,item_id' },
    )
  if (error) throw error
}

/* ------------------------------------------------------------ sleep logs */

/** This child's sleeps since `isoDate`, newest first. Scoped like every other
 *  read — see `forBaby` for why the unassigned bucket is kept. */
export async function listSleepsSince(
  isoDate: string,
  babyId: string | null = null,
): Promise<SleepLog[]> {
  const { data, error } = await forBaby(
    client().from('sleep_logs').select('*').gte('started_at', isoDate),
    babyId,
  ).order('started_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as SleepLog[]
}

/** The sleep still running for this child, if any. */
export async function findOpenSleep(babyId: string | null = null): Promise<SleepLog | null> {
  const { data, error } = await forBaby(
    client().from('sleep_logs').select('*').is('ended_at', null),
    babyId,
  )
    .order('started_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return (data?.[0] as SleepLog) ?? null
}

export async function startSleep(
  babyId: string | null,
  startedAt: string,
  householdId: string | null = null,
): Promise<SleepLog> {
  const owner = await currentUserId()
  const { data, error } = await client()
    .from('sleep_logs')
    .insert({ owner, baby_id: babyId, started_at: startedAt, household_id: householdId })
    .select()
    .single()
  if (error) throw error
  return data as SleepLog
}

export async function endSleep(id: string, endedAt: string): Promise<void> {
  const { error } = await client().from('sleep_logs').update({ ended_at: endedAt }).eq('id', id)
  if (error) throw error
}

/** Insert a sleep that has already finished — the "log a past sleep" path, and
 *  how local rows are persisted on sign-in. */
export async function insertClosedSleep(input: {
  baby_id: string | null
  household_id: string | null
  started_at: string
  ended_at: string
  note?: string | null
}): Promise<SleepLog> {
  const owner = await currentUserId()
  const { data, error } = await client().from('sleep_logs').insert({ ...input, owner }).select().single()
  if (error) throw error
  return data as SleepLog
}

export async function updateSleep(
  id: string,
  patch: { started_at?: string; ended_at?: string | null; note?: string | null },
): Promise<void> {
  const { error } = await client().from('sleep_logs').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteSleep(id: string): Promise<void> {
  const { error } = await client().from('sleep_logs').delete().eq('id', id)
  if (error) throw error
}
