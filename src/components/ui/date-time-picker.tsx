import * as React from 'react'
import { CalendarDays, Clock } from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  formatDateKey,
  formatTimeKey,
  joinDateTimeKey,
  nowDateTimeKey,
  shiftDateTimeKey,
  splitDateTimeKey,
  toDateKey,
} from '@/lib/dates'
import { Calendar, type CalendarLabels } from '@/components/ui/calendar'
import { TimeClock, pickerTriggerClass, type TimeLabels } from '@/components/ui/time-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { controlSize, type ControlSizeProp } from '@/components/ui/control-size'

/**
 * A moment in time as two fields side by side — the date, then the time —
 * replacing `<input type="datetime-local">`.
 *
 * It used to be one field whose popover held a calendar *and* two scroll
 * columns. Changing only the time meant opening all of it and aiming at a
 * column; on a phone the popover was taller than the screen. Now each field
 * opens the one thing it edits: the date opens the calendar, the time opens
 * the clock dial.
 *
 * The offsets sit above the dial because they answer the question almost every
 * entry asks — this happened now, or a little while ago — without touching the
 * dial at all. They set the date too: "15 minutes ago" just after midnight is
 * yesterday.
 *
 * `id` lands on the date field, so a `<label for>` focuses the first of the
 * pair; the time field is `${id}-time`.
 *
 * Values are `YYYY-MM-DDTHH:MM`, the shape the native input produced, so the
 * surrounding form keeps working unchanged.
 */

export interface DateTimeLabels extends CalendarLabels, TimeLabels {
  /** Relative offsets, with `{n}` standing in for the amount. */
  minutesAgo: string
  hourAgo: string
  pickDateTime: string
}

const defaultLabels: Pick<DateTimeLabels, 'minutesAgo' | 'hourAgo' | 'pickDateTime'> = {
  minutesAgo: '−{n} min',
  hourAgo: '−1 h',
  pickDateTime: 'Pick a date and time',
}

export interface DateTimePickerProps {
  /** Selected moment as `YYYY-MM-DDTHH:MM`. */
  value?: string | null
  onValueChange?: (value: string) => void
  /** Latest selectable day as a `YYYY-MM-DD` key. */
  maxDate?: string
  minDate?: string
  locale?: string
  labels?: Partial<DateTimeLabels>
  placeholder?: string
  /** One of the shared control sizes — see `control-size.ts`. */
  size?: ControlSizeProp
  id?: string
  name?: string
  disabled?: boolean
  invalid?: boolean
  className?: string
}

function DateTimePicker({
  value,
  onValueChange,
  maxDate,
  minDate,
  locale,
  labels: labelOverrides,
  placeholder,
  size = 'md',
  id,
  name,
  disabled,
  invalid,
  className,
}: DateTimePickerProps) {
  const [dateOpen, setDateOpen] = React.useState(false)
  const [timeOpen, setTimeOpen] = React.useState(false)
  const s = controlSize(size)
  const labels = { ...defaultLabels, ...labelOverrides }
  const parts = splitDateTimeKey(value)
  const trigger = cn(pickerTriggerClass, s.height, s.radius, s.text)

  /** Offsets are measured from now, not from the current value. */
  const offsets: { label: string; minutes: number }[] = [
    { label: labels.now ?? 'Now', minutes: 0 },
    { label: labels.minutesAgo.replace('{n}', '15'), minutes: -15 },
    { label: labels.minutesAgo.replace('{n}', '30'), minutes: -30 },
    { label: labels.hourAgo, minutes: -60 },
  ]

  function commitOffset(minutes: number) {
    const from = nowDateTimeKey()
    onValueChange?.(minutes === 0 ? from : shiftDateTimeKey(from, minutes))
    setTimeOpen(false)
  }

  const dateText = !parts
    ? null
    : labels.today && parts.date === toDateKey(new Date())
      ? labels.today
      : formatDateKey(parts.date, locale, { day: 'numeric', month: 'short' })

  return (
    <div data-slot="date-time-picker" className={cn('flex w-full gap-1.5', className)}>
      <Popover open={dateOpen} onOpenChange={setDateOpen}>
        <PopoverTrigger
          id={id}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          data-slot="date-time-picker-date"
          className={cn(trigger, 'min-w-0 flex-1')}
        >
          <span className={cn('truncate tabular-nums', !parts && 'text-muted-foreground')}>
            {dateText ?? placeholder ?? labels.pickDateTime}
          </span>
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent keepInView align="start" className="w-auto p-3">
          <Calendar
            autoFocus
            value={parts?.date}
            onValueChange={(date) => {
              onValueChange?.(joinDateTimeKey(date, parts?.time ?? nowDateTimeKey().split('T')[1]))
              setDateOpen(false)
            }}
            min={minDate}
            max={maxDate}
            locale={locale}
            labels={labelOverrides}
          />
        </PopoverContent>
      </Popover>

      <Popover open={timeOpen} onOpenChange={setTimeOpen}>
        <PopoverTrigger
          id={id ? `${id}-time` : undefined}
          disabled={disabled}
          // The value is in the name too — a bare "Pick a time" would hide it
          // from a screen reader, which reads the label instead of the text.
          aria-label={[labels.pickTime ?? 'Pick a time', parts && formatTimeKey(parts.time, locale)]
            .filter(Boolean)
            .join(', ')}
          aria-invalid={invalid || undefined}
          data-slot="date-time-picker-time"
          // Wide enough for "12:45 pm"; the date takes whatever is left.
          className={cn(trigger, 'w-auto min-w-[6.25rem] shrink-0')}
        >
          <span className={cn('tabular-nums', !parts && 'text-muted-foreground')}>
            {parts ? formatTimeKey(parts.time, locale) : '––:––'}
          </span>
          <Clock className="size-4 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent keepInView align="end" className="w-auto p-3">
          <div className="flex w-64 max-w-full flex-wrap gap-1.5 border-b border-border pb-3 short:w-full">
            {offsets.map((o) => (
              <button
                key={o.minutes}
                type="button"
                onClick={() => commitOffset(o.minutes)}
                className="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {o.label}
              </button>
            ))}
          </div>
          {/* No Now in the dial's footer — the offsets above already cover it. */}
          <TimeClock
            hideQuickPick
            value={parts?.time}
            onConfirm={(time) => {
              onValueChange?.(joinDateTimeKey(parts?.date ?? nowDateTimeKey().split('T')[0], time))
              setTimeOpen(false)
            }}
            onCancel={() => setTimeOpen(false)}
            locale={locale}
            labels={labelOverrides}
          />
        </PopoverContent>
      </Popover>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
    </div>
  )
}

export { DateTimePicker }
