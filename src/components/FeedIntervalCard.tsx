import { useState } from 'react'
import { Repeat } from 'lucide-react'
import { PlanTuner } from './PlanTuner'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/ui/number-input'
import { usePlanChange } from '../lib/useSchedule'
import { useFieldLabels } from '../lib/useFieldLabels'
import { FEED_INTERVAL_MAX, FEED_INTERVAL_MIN, feedAnchorOf, feedIntervalOf, planFeedInterval } from '../lib/rhythm'
import { useT } from '../i18n'

/** Hours with no grouping and two decimals at most: "2.5", "3.33". */
const HOURS: Intl.NumberFormatOptions = {
  useGrouping: false,
  maximumFractionDigits: 2,
}

/**
 * The feed interval of the day program, on the screen where feeds are logged.
 *
 * `/schedule` can already do this, one time field after another: to go from a
 * feed every 3 h 30 to one every 2 h 30 a caregiver moved seven feeds, added
 * three and re-cut every sleep between them. The interval is one number, so it
 * is asked for as one number, and `planFeedInterval` does the rest.
 *
 * **It writes the plan, not the live day.** The program is what changes, and
 * the Day timeline, the Next feed tile and the reminders follow because they
 * read it. The line under the field is the day that Apply will save: the
 * number of feeds and their times, and any moment that has no room.
 *
 * Renders nothing for a day with no interval to tune — see `feedIntervalOf`.
 */
export function FeedIntervalCard() {
  const t = useT()
  const tf = t.feed
  const fields = useFieldLabels()
  const { plan, apply, canUndo, undo } = usePlanChange()
  /** `undefined`: not touched, so the field shows the plan's own interval. */
  const [draft, setDraft] = useState<number | null | undefined>(undefined)

  const current = feedIntervalOf(plan)
  if (current == null) return null

  // To five minutes: "2.4 h" is not a time anybody plans to.
  const minutes =
    draft == null ? current : Math.min(FEED_INTERVAL_MAX, Math.max(FEED_INTERVAL_MIN, Math.round((draft * 60) / 5) * 5))
  const changed = draft != null && minutes !== current
  const next = changed ? planFeedInterval(plan, minutes) : { slots: plan, dropped: [] }
  const feeds = next.slots.filter((slot) => slot.type === 'feed')

  return (
    <PlanTuner
      id="feed-interval"
      icon={<Repeat />}
      title={tf.intervalTitle}
      changed={changed}
      onApply={() => {
        apply(next.slots)
        setDraft(undefined)
      }}
      canUndo={canUndo}
      onUndo={() => {
        undo()
        setDraft(undefined)
      }}
      preview={tf.intervalPreview
        .replace('{n}', String(feeds.length))
        .replace('{times}', feeds.map((slot) => slot.time).join(' · '))}
      warning={
        next.dropped.length > 0 &&
        tf.intervalDropped.replace('{list}', next.dropped.map((slot) => slot.title).join(', '))
      }
      applied={tf.intervalApplied}
      note={tf.intervalNote.replace('{time}', feedAnchorOf(plan) ?? '')}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="feed-interval">{tf.intervalLabel}</Label>
        <NumberInput
          id="feed-interval"
          size="md"
          value={draft === undefined ? current / 60 : draft}
          onValueChange={setDraft}
          format={HOURS}
          floor={FEED_INTERVAL_MIN / 60}
          max={FEED_INTERVAL_MAX / 60}
          step={0.5}
          smallStep={0.25}
          unit={tf.hourShort}
          className="w-40"
          {...fields.stepper}
        />
      </div>
    </PlanTuner>
  )
}
