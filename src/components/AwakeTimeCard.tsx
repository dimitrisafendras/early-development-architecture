import { useState } from 'react'
import { Sunrise } from 'lucide-react'
import { PlanTuner } from './PlanTuner'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/ui/number-input'
import { usePlanChange } from '../lib/useSchedule'
import { useFieldLabels } from '../lib/useFieldLabels'
import { AWAKE_TIME_MAX, AWAKE_TIME_MIN, awakeTimeOf, isNap, planAwakeTime } from '../lib/rhythm'
import { useT } from '../i18n'

/**
 * The awake time of the day program, on the screen where sleeps are logged.
 *
 * A sleep in a day of feeds has no interval of its own: it runs to the next
 * feed, so "a sleep every 3 h" is the feed interval again. The number that is
 * the sleep's own is how long the child is awake before it — from the start
 * of the feed to the start of the sleep. `planAwakeTime` moves the start of
 * each such sleep and nothing else.
 *
 * Renders nothing for a day with no such number — see `awakeTimeOf`.
 */
export function AwakeTimeCard() {
  const t = useT()
  const ts = t.sleepLog
  const fields = useFieldLabels()
  const { plan, apply, canUndo, undo } = usePlanChange()
  /** `undefined`: not touched, so the field shows the plan's own awake time. */
  const [draft, setDraft] = useState<number | null | undefined>(undefined)

  const current = awakeTimeOf(plan)
  if (current == null) return null

  const minutes = draft == null ? current : Math.min(AWAKE_TIME_MAX, Math.max(AWAKE_TIME_MIN, Math.round(draft)))
  const next = draft != null && minutes !== current ? planAwakeTime(plan, minutes) : plan
  const changed = next !== plan
  const naps = (slots: typeof plan) => slots
      .filter(isNap)
      .map((slot) => slot.time)
      .sort()

  return (
    <PlanTuner
      id="awake-time"
      icon={<Sunrise />}
      title={ts.awakeTitle}
      changed={changed}
      onApply={() => {
        apply(next)
        setDraft(undefined)
      }}
      canUndo={canUndo}
      onUndo={() => {
        undo()
        setDraft(undefined)
      }}
      preview={ts.awakePreview.replace('{times}', naps(next).join(' · '))}
      applied={ts.awakeApplied}
      note={ts.awakeNote}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="awake-time">{ts.awakeLabel}</Label>
        <NumberInput
          id="awake-time"
          size="md"
          value={draft === undefined ? current : draft}
          onValueChange={setDraft}
          floor={AWAKE_TIME_MIN}
          max={AWAKE_TIME_MAX}
          step={5}
          smallStep={1}
          unit={t.tracker.minutesShort}
          className="w-40"
          {...fields.stepper}
        />
      </div>
    </PlanTuner>
  )
}
