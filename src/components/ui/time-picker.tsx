import * as React from 'react'
import { Clock } from 'lucide-react'

import { cn } from '@/lib/utils'
import { formatTimeKey, parseTimeKey, toTimeKey, usesTwelveHourClock } from '@/lib/dates'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { controlSize, type ControlSizeProp } from '@/components/ui/control-size'

/**
 * A clock dial, the way Android's own time picker works — instead of the
 * browser's time control, which no stylesheet can reach.
 *
 * It replaced two scroll columns. Those needed a scroll and a precise tap per
 * part, on a five-minute grid; the dial takes one touch for the hour and one
 * for the minute, and a drag reaches any minute.
 *
 * The readout on top is two buttons: tap one to choose which hand the dial
 * moves. Releasing on an hour moves on to the minutes. Nothing is committed
 * until OK — a slip of the thumb on the dial costs nothing.
 *
 * On a 24-hour clock the dial has two rings, as Android's does: 01–12 outside,
 * 13–00 inside. On a 12-hour clock it has one ring and an AM/PM switch.
 */

export interface TimeLabels {
  hours: string
  minutes: string
  now: string
  pickTime: string
  ok: string
  cancel: string
}

const defaultLabels: TimeLabels = {
  hours: 'Hours',
  minutes: 'Minutes',
  now: 'Now',
  pickTime: 'Pick a time',
  ok: 'OK',
  cancel: 'Cancel',
}

/** The trigger every picker field shares, so a date and a time field side by
 *  side are the same control. */
export const pickerTriggerClass = cn(
  'flex w-full items-center justify-between gap-2 border border-input bg-transparent px-2.5 text-left transition-colors',
  'hover:border-ring/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
  'disabled:pointer-events-none disabled:bg-input/50 disabled:opacity-50',
  'aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20',
  'dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40',
)

export interface TimeClockProps {
  /** Starting time as `HH:MM`; the dial opens on now without one. */
  value?: string | null
  /** OK was pressed. */
  onConfirm?: (value: string) => void
  onCancel?: () => void
  locale?: string
  labels?: Partial<TimeLabels>
  /** Hides the Now shortcut. */
  hideQuickPick?: boolean
  className?: string
}

// The dial is drawn in a 256-unit square and scaled by CSS, so pointer maths
// and the SVG hand share one coordinate space.
const DIAL = 256
const CENTRE = DIAL / 2
const OUTER = 100
const INNER = 62

const pad = (n: number) => String(n).padStart(2, '0')

function onRing(index: number, of: number, radius: number) {
  const angle = (index / of) * Math.PI * 2
  return { x: CENTRE + radius * Math.sin(angle), y: CENTRE - radius * Math.cos(angle) }
}

function TimeClock({
  value,
  onConfirm,
  onCancel,
  locale,
  labels: labelOverrides,
  hideQuickPick,
  className,
}: TimeClockProps) {
  const labels = { ...defaultLabels, ...labelOverrides }
  const twelve = usesTwelveHourClock(locale)
  const [[hour, minute], setTime] = React.useState<[number, number]>(
    () => parseTimeKey(value) ?? parseTimeKey(nowTime()) ?? [0, 0],
  )
  const [mode, setMode] = React.useState<'hours' | 'minutes'>('hours')
  const dialRef = React.useRef<HTMLDivElement>(null)
  const dragging = React.useRef(false)

  const periods = React.useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true })
    const name = (h: number) =>
      format.formatToParts(new Date(2000, 0, 1, h)).find((p) => p.type === 'dayPeriod')?.value ??
      (h < 12 ? 'AM' : 'PM')
    return [name(1), name(13)] as const
  }, [locale])

  const pm = hour >= 12

  /** Every number on the dial, with where it sits and what it selects. */
  const marks = React.useMemo(() => {
    const out: { key: string; value: number; label: string; x: number; y: number; inner: boolean }[] = []
    for (let i = 0; i < 12; i++) {
      if (mode === 'minutes') {
        out.push({ key: `m${i}`, value: i * 5, label: pad(i * 5), ...onRing(i, 12, OUTER), inner: false })
      } else if (twelve) {
        out.push({
          key: `h${i}`,
          value: (pm ? 12 : 0) + i,
          label: String(i || 12),
          ...onRing(i, 12, OUTER),
          inner: false,
        })
      } else {
        out.push({ key: `o${i}`, value: i || 12, label: pad(i || 12), ...onRing(i, 12, OUTER), inner: false })
        out.push({
          key: `i${i}`,
          value: i ? i + 12 : 0,
          label: pad(i ? i + 12 : 0),
          ...onRing(i, 12, INNER),
          inner: true,
        })
      }
    }
    return out
  }, [mode, twelve, pm])

  const selected = mode === 'hours' ? hour : minute
  const hand =
    mode === 'minutes'
      ? onRing(minute, 60, OUTER)
      : onRing(hour % 12, 12, !twelve && (hour === 0 || hour > 12) ? INNER : OUTER)
  /** A minute between two numbers has no label under the knob to light up. */
  const onMark = marks.some((m) => m.value === selected)

  function pick(e: React.PointerEvent, release: boolean) {
    const dial = dialRef.current
    if (!dial) return
    const rect = dial.getBoundingClientRect()
    const scale = rect.width / DIAL
    const x = (e.clientX - rect.left) / scale - CENTRE
    const y = (e.clientY - rect.top) / scale - CENTRE
    let angle = Math.atan2(x, -y)
    if (angle < 0) angle += Math.PI * 2

    if (mode === 'minutes') {
      setTime([hour, Math.round(angle / (Math.PI / 30)) % 60])
      return
    }
    const i = Math.round(angle / (Math.PI / 6)) % 12
    let next: number
    if (twelve) next = (pm ? 12 : 0) + i
    else if (Math.hypot(x, y) < (OUTER + INNER) / 2) next = i ? i + 12 : 0
    else next = i || 12
    setTime([next, minute])
    // Android's behaviour: letting go of an hour is the cue for the minutes.
    if (release) setMode('minutes')
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step =
      e.key === 'ArrowUp' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
          ? -1
          : 0
    if (step) {
      e.preventDefault()
      setTime(mode === 'hours' ? [(hour + step + 24) % 24, minute] : [hour, (minute + step + 60) % 60])
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (mode === 'hours') setMode('minutes')
      else onConfirm?.(toTimeKey(hour, minute))
    }
  }

  const readout = (active: boolean) =>
    cn(
      'rounded-xl px-3 py-1.5 font-heading text-4xl font-semibold tabular-nums transition-colors',
      'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
      active ? 'bg-primary/15 text-primary' : 'bg-muted text-foreground hover:bg-accent',
    )

  return (
    <div
      data-slot="time-clock"
      className={cn(
        'flex w-64 max-w-full flex-col gap-3',
        // On a short screen the readout and the buttons stand beside the dial:
        // stacked, the dial alone is most of a phone held on its side, and OK
        // was below the screen.
        'short:grid short:w-auto short:grid-cols-[auto_14rem] short:grid-rows-[auto_1fr] short:gap-x-4',
        className,
      )}
    >
      <div className="flex items-center justify-center gap-1">
        <button
          type="button"
          aria-label={labels.hours}
          aria-pressed={mode === 'hours'}
          onClick={() => setMode('hours')}
          className={readout(mode === 'hours')}
        >
          {twelve ? pad(hour % 12 || 12) : pad(hour)}
        </button>
        <span aria-hidden className="font-heading text-3xl font-semibold text-muted-foreground">
          :
        </span>
        <button
          type="button"
          aria-label={labels.minutes}
          aria-pressed={mode === 'minutes'}
          onClick={() => setMode('minutes')}
          className={readout(mode === 'minutes')}
        >
          {pad(minute)}
        </button>
        {twelve && (
          <div className="ml-2 flex flex-col overflow-hidden rounded-lg border border-border text-xs font-semibold">
            {periods.map((name, i) => (
              <button
                key={name}
                type="button"
                aria-pressed={pm === (i === 1)}
                onClick={() => setTime([(hour % 12) + (i === 1 ? 12 : 0), minute])}
                className={cn(
                  'px-2 py-1.5 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  pm === (i === 1) ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent',
                )}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        ref={dialRef}
        role="slider"
        tabIndex={0}
        aria-label={mode === 'hours' ? labels.hours : labels.minutes}
        aria-valuemin={0}
        aria-valuemax={mode === 'hours' ? 23 : 59}
        aria-valuenow={selected}
        aria-valuetext={formatTimeKey(toTimeKey(hour, minute), locale)}
        data-mode={mode}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          pick(e, false)
        }}
        onPointerMove={(e) => {
          if (dragging.current) pick(e, false)
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return
          dragging.current = false
          pick(e, true)
        }}
        onPointerCancel={() => {
          dragging.current = false
        }}
        // `touch-none`: a drag round the dial must not scroll the page under it.
        className="relative aspect-square w-full cursor-pointer touch-none rounded-full bg-muted select-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none short:col-start-2 short:row-span-2 short:row-start-1"
      >
        <svg aria-hidden viewBox={`0 0 ${DIAL} ${DIAL}`} className="absolute inset-0 size-full text-primary">
          <line x1={CENTRE} y1={CENTRE} x2={hand.x} y2={hand.y} stroke="currentColor" strokeWidth={2} />
          <circle cx={CENTRE} cy={CENTRE} r={4} fill="currentColor" />
          <circle cx={hand.x} cy={hand.y} r={18} fill="currentColor" />
          {!onMark && <circle cx={hand.x} cy={hand.y} r={2.5} className="fill-primary-foreground" />}
        </svg>
        {marks.map((m) => (
          <span
            key={m.key}
            aria-hidden
            data-clock-value={m.value}
            style={{ left: `${(m.x / DIAL) * 100}%`, top: `${(m.y / DIAL) * 100}%` }}
            className={cn(
              'pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 tabular-nums',
              m.inner ? 'text-xs text-muted-foreground' : 'text-sm',
              m.value === selected && 'font-semibold text-primary-foreground',
            )}
          >
            {m.label}
          </span>
        ))}
      </div>

      <div className="flex items-center gap-1 short:col-start-1 short:row-start-2 short:self-end">
        {!hideQuickPick && (
          <Button
            type="button"
            variant="ghost"
            size="md"
            className="text-muted-foreground"
            onClick={() => setTime(parseTimeKey(nowTime()) ?? [hour, minute])}
          >
            {labels.now}
          </Button>
        )}
        <Button type="button" variant="ghost" size="md" className="ml-auto" onClick={onCancel}>
          {labels.cancel}
        </Button>
        <Button type="button" size="md" onClick={() => onConfirm?.(toTimeKey(hour, minute))}>
          {labels.ok}
        </Button>
      </div>
    </div>
  )
}

function nowTime(): string {
  const now = new Date()
  return toTimeKey(now.getHours(), now.getMinutes())
}

export interface TimePickerProps extends Omit<TimeClockProps, 'className' | 'onConfirm' | 'onCancel'> {
  onValueChange?: (value: string) => void
  placeholder?: string
  /** One of the shared control sizes — see `control-size.ts`. */
  size?: ControlSizeProp
  id?: string
  name?: string
  disabled?: boolean
  invalid?: boolean
  className?: string
}

function TimePicker({
  value,
  onValueChange,
  locale,
  labels: labelOverrides,
  hideQuickPick,
  placeholder,
  size = 'md',
  id,
  name,
  disabled,
  invalid,
  className,
}: TimePickerProps) {
  const [open, setOpen] = React.useState(false)
  const labels = { ...defaultLabels, ...labelOverrides }
  const s = controlSize(size)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        data-slot="time-picker-trigger"
        className={cn(pickerTriggerClass, s.height, s.radius, s.text, className)}
      >
        <span className={cn('truncate tabular-nums', !value && 'text-muted-foreground')}>
          {value ? formatTimeKey(value, locale) : (placeholder ?? labels.pickTime)}
        </span>
        <Clock className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent keepInView align="start" className="w-auto p-3">
        <TimeClock
          value={value}
          onConfirm={(next) => {
            onValueChange?.(next)
            setOpen(false)
          }}
          onCancel={() => setOpen(false)}
          locale={locale}
          labels={labelOverrides}
          hideQuickPick={hideQuickPick}
        />
      </PopoverContent>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
    </Popover>
  )
}

export { TimeClock, TimePicker }
