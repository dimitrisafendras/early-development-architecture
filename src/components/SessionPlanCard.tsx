import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { PlanTuner } from './PlanTuner'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/ui/number-input'
import { usePlanChange } from '../lib/useSchedule'
import { useFieldLabels } from '../lib/useFieldLabels'
import { formatDuration } from '../lib/schedule'
import { SESSIONS_MAX, planSessions, sessionsOf, type SessionKind } from '../lib/rhythm'
import { defaultSlotMins, type ScheduleSlot } from '../data'
import { useT } from '../i18n'

const sleepOf = (slots: ScheduleSlot[]) =>
  slots.reduce((sum, slot) => (slot.type === 'sleep' ? sum + slot.mins : sum), 0)

/**
 * The sessions that the day program plans, on the screen that times them.
 *
 * The tracker's console is scaled by the plan (see `TummyConsole`), and the
 * plan could be changed only on `/schedule`. Two numbers describe it: how many
 * sessions a day, and how long each one is. `planSessions` puts them in the
 * day, and takes the time from the sleep that follows — so the line under the
 * fields also says what the planned sleep becomes, the one cost of the change.
 *
 * `kind` is the tracker's: tummy time under a year, active play after.
 */
export function SessionPlanCard({ kind }: { kind: SessionKind }) {
  const t = useT()
  const tt = t.tracker
  const fields = useFieldLabels()
  const { plan, apply, canUndo, undo } = usePlanChange()
  /** `undefined`: not touched, so the field shows the plan's own number. */
  const [count, setCount] = useState<number | null | undefined>(undefined)
  const [mins, setMins] = useState<number | null | undefined>(undefined)

  const current = sessionsOf(plan, kind)
  const fallback = {
    mins: current.mins ?? defaultSlotMins[kind],
    title: t.fullDay.types[kind],
  }
  const wantCount = count ?? current.count
  // Untouched, each session keeps its own length: the three of a toddler's day
  // are 45, 50 and 60 minutes, and a change of the count must not level them.
  const wantMins = mins == null || mins === current.mins ? null : mins
  const asked = wantCount !== current.count || wantMins != null
  const next = asked ? planSessions(plan, kind, wantCount, wantMins, fallback) : plan
  const sessions = next.filter((slot) => slot.type === kind)
  const total = sessions.reduce((sum, slot) => sum + slot.mins, 0)
  const changed =
    asked &&
    (sessions.length !== current.count ||
      sessions.some((slot, i) => slot.mins !== plan.filter((s) => s.type === kind)[i]?.mins))
  const short =
    sessions.length < wantCount || (wantMins != null && sessions.some((slot) => slot.mins < Math.round(wantMins)))
  const duration = (m: number) => formatDuration(m, t.feed.hourShort, tt.minutesShort)
  const reset = () => {
    setCount(undefined)
    setMins(undefined)
  }

  return (
    <PlanTuner
      id="session-plan"
      icon={<ListChecks />}
      title={tt.planTitle}
      changed={changed}
      onApply={() => {
        apply(next)
        reset()
      }}
      canUndo={canUndo}
      onUndo={() => {
        undo()
        reset()
      }}
      preview={
        sessions.length === 0 ? (
          tt.planNone
        ) : (
          <>
            {tt.planPreview
              .replace('{n}', String(sessions.length))
              .replace('{total}', duration(total))
              .replace('{times}', sessions.map((slot) => slot.time).join(' · '))}
            {sleepOf(next) !== sleepOf(plan) &&
              ` ${tt.planSleep.replace('{from}', duration(sleepOf(plan))).replace('{to}', duration(sleepOf(next)))}`}
          </>
        )
      }
      warning={asked && short && tt.planShort}
      applied={tt.planApplied}
      note={tt.planNote}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="session-plan-count">{tt.planCount}</Label>
        <NumberInput
          id="session-plan-count"
          size="md"
          value={count === undefined ? current.count : count}
          onValueChange={setCount}
          floor={0}
          max={SESSIONS_MAX}
          step={1}
          className="w-32"
          {...fields.stepper}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="session-plan-mins">{tt.planMins}</Label>
        <NumberInput
          id="session-plan-mins"
          size="md"
          value={mins === undefined ? fallback.mins : mins}
          onValueChange={setMins}
          floor={1}
          max={kind === 'active' ? 180 : 60}
          step={5}
          smallStep={1}
          unit={tt.minutesShort}
          className="w-36"
          {...fields.stepper}
        />
      </div>
    </PlanTuner>
  )
}
