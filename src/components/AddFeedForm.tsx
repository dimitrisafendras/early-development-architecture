import { useState, type FormEvent } from 'react'
import { Milk, NotebookPen, Plus, Repeat } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NumberInput, type NumberInputProps } from '@/components/ui/number-input'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { cn } from '@/lib/utils'
import { SegmentedGroup } from '@/components/ui/segmented-group'
import { MissingValuesDialog } from './MissingValuesDialog'
import { nowDateTimeKey } from '../lib/dates'
import { useFieldLabels } from '../lib/useFieldLabels'
import { useFromSm } from '../lib/useMediaQuery'
import { useNow } from '../lib/useNow'
import { todayKey } from '../lib/schedule'
import type { FeedMethod } from '../lib/db'
import { useT } from '../i18n'

export interface AddFeedInput {
  fed_at: string
  method: FeedMethod
  amount_ml: number | null
  minutes: number | null
  note: string | null
}

/**
 * Log-a-feed form, shared by the /feed page (full) and the /daily widget
 * (`compact`).
 *
 * One block: method pills, the amount stepper, the time picker, the optional
 * note behind a toggle, then `Log feed` on a row of its own — the one filled
 * button in the form. There was a strip above it that named the previous feed
 * with `Repeat last` and `Copy last`; it was removed on request. The repeat is
 * now a `secondary` button that says what it logs: beside `Log feed` from
 * `sm`, under it on a phone. The previous feed still sets the placeholder of
 * the amount.
 *
 * **Below `sm` it is three rows and the button**, so the page fits a phone
 * screen with no scroll: the labels of the amount and the time are `sr-only`
 * (the unit in the field and the two pickers say what they are), and the note
 * toggle is an icon at the end of the time row, not a row of its own.
 *
 * The note only expands when asked for, and it takes over the slack the time
 * field was absorbing, so opening it never leaves a half-empty row. Compact
 * drops the time + note fields and stamps the feed at "now".
 */
export function AddFeedForm({
  last,
  onAdd,
  compact = false,
}: {
  /** The previous feed — only the placeholder of the amount reads it. */
  last: { method: FeedMethod; amount_ml: number | null; minutes: number | null; fed_at?: string } | null
  onAdd: (i: AddFeedInput) => Promise<void>
  compact?: boolean
}) {
  const tf = useT().feed
  const fields = useFieldLabels()
  const fromSm = useFromSm()
  const [method, setMethod] = useState<FeedMethod>('bottle')
  const [amount, setAmount] = useState<number | null>(null)
  const [minutes, setMinutes] = useState<number | null>(null)
  // `null` means "now", and stays now: until the caregiver picks a time the
  // field follows the clock. It used to be stamped once when the form mounted,
  // so a page left open for twenty minutes offered a time twenty minutes old —
  // and the dial opened on it — for a feed that is almost always happening now.
  const [picked, setWhen] = useState<string | null>(null)
  const now = useNow()
  const when = picked ?? nowDateTimeKey(now)
  const [note, setNote] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // The question that opens when "Log feed" is pressed with no amount: see
  // `MissingValuesDialog`. Its field has its own value, so an answer that is
  // abandoned does not stay behind in the form.
  const [ask, setAsk] = useState(false)
  const [askValue, setAskValue] = useState<number | null>(null)

  /**
   * What the repeat button logs, in its own words: the method, then the
   * number when the last feed had one — "Bottle · 120 ml", "Breast · 15 min",
   * or "Solid" alone. The button states it, so one tap is never a blind tap.
   */
  const lastAmount = !last
    ? null
    : last.method !== 'breast' && last.amount_ml != null
      ? `${last.amount_ml} ${tf.mlShort}`
      : last.method === 'breast' && last.minutes != null
        ? `${last.minutes} ${tf.minShort}`
        : null
  const lastWhat = !last ? null : lastAmount ? `${tf[last.method]} · ${lastAmount}` : tf[last.method]

  // One tap: the last feed again, stamped now.
  async function submitLast() {
    if (!last) return
    setBusy(true)
    try {
      await onAdd({
        fed_at: new Date().toISOString(),
        method: last.method,
        amount_ml: last.method === 'breast' ? null : last.amount_ml,
        minutes: last.method === 'breast' ? last.minutes : null,
        note: null,
      })
    } finally {
      setBusy(false)
    }
  }

  /**
   * The two buttons that end the form. "Log feed" is the `cta` at `lg`; the
   * repeat is `secondary`, so the eye lands on "Log feed" first.
   *
   * **From `sm` on the page the repeat stands beside "Log feed"**, on the same
   * row and at the same size (`lg`: a row is only ever one size). Under it, it
   * cost a row of the card for a button with a full row of room to its right.
   * **On a phone, and in the compact form, it stays under**, one size down
   * (`md`): beside "Log feed" there it had no room for the method and the
   * amount together, and a small phone must still show both above the tab bar.
   * The size follows the layout, so it comes from `useFromSm` and not a class.
   */
  const actions = (wide: boolean) => (
    <div className={cn('flex flex-col gap-2', wide && 'sm:flex-row sm:items-center')}>
      <Button
        type="submit"
        variant="cta"
        size="lg"
        disabled={busy}
        className={cn('w-full', wide && 'sm:w-64')}
      >
        <Milk className="mr-2 size-4" /> {tf.save}
      </Button>
      {lastWhat && (
        <Button
          type="button"
          variant="secondary"
          size={wide && fromSm ? 'lg' : 'md'}
          disabled={busy}
          onClick={() => void submitLast()}
          className={cn('w-full min-w-0', wide && 'sm:w-auto')}
        >
          <Repeat className="mr-1.5 size-4" /> {tf.repeatLast.replace('{what}', lastWhat)}
        </Button>
      )}
    </div>
  )

  /** Log the feed with `value` on the scale of the method (ml or minutes). */
  async function save(value: number | null) {
    setBusy(true)
    try {
      await onAdd({
        // An untouched field is the instant of the tap, not the minute last drawn.
        fed_at: compact || picked == null ? new Date().toISOString() : new Date(picked).toISOString(),
        method,
        amount_ml: method === 'breast' ? null : value,
        minutes: method === 'breast' ? value : null,
        note: note.trim() || null,
      })
      setAmount(null)
      setMinutes(null)
      setNote('')
      setNoteOpen(false)
      setWhen(null)
      setAsk(false)
    } finally {
      setBusy(false)
    }
  }

  /**
   * A press with no amount does not save a feed with a hole in it and does
   * not paint the field red: it asks. The question opens on the last amount
   * of the same kind when there is one, so the usual answer is one press.
   */
  function submit(e: FormEvent) {
    e.preventDefault()
    const value = method === 'breast' ? minutes : amount
    if (value != null) return void save(value)
    const sameKind = last != null && (last.method === 'breast') === (method === 'breast')
    setAskValue(!sameKind ? null : method === 'breast' ? last.minutes : last.amount_ml)
    setAsk(true)
  }

  // Every control in the compose row — pills, stepper, picker, note, submit —
  // is `md`, the one size at which the whole control set is the same height.
  // See `ui/control-size.ts`: a row is only ever one size.
  const methodTabs = (
    <SegmentedGroup
      ariaLabel={tf.method}
      size="md"
      value={method}
      onValueChange={setMethod}
      options={(['bottle', 'breast', 'solid'] as const).map((m) => ({ value: m, label: tf[m] }))}
    />
  )

  const isBreast = method === 'breast'
  const amountId = isBreast ? 'f-min' : 'f-amt'
  const amountLabelText = isBreast ? tf.minutesLabel : tf.amountLabel
  /**
   * One source of truth for the stepper's numeric behaviour — breast logs
   * minutes, everything else millilitres — so the two layouts below can differ
   * in presentation without the step scales drifting apart.
   */
  // `unit` + a placeholder drawn from the last feed keep the field from ever
  // reading as an empty box, and hint the amount you probably want.
  // `indicatorMax` is the plausible top of each scale, not a limit — it only
  // drives the value bar on the field's bottom edge, so repeated presses read as
  // accumulating progress. Both scales start naturally at 0, so no `indicatorMin`.
  const amountProps: NumberInputProps = isBreast
    ? {
        id: 'f-min',
        value: minutes,
        onValueChange: setMinutes,
        floor: 0,
        step: 5,
        smallStep: 1,
        largeStep: 15,
        unit: tf.minShort,
        indicatorMax: 45,
        placeholder: last?.minutes != null ? String(last.minutes) : '15',
      }
    : {
        id: 'f-amt',
        value: amount,
        onValueChange: setAmount,
        floor: 0,
        step: 10,
        smallStep: 5,
        largeStep: 50,
        unit: tf.mlShort,
        indicatorMax: 250,
        placeholder: last?.amount_ml != null ? String(last.amount_ml) : '120',
      }

  const askDialog = (
    <MissingValuesDialog
      open={ask}
      onOpenChange={setAsk}
      title={isBreast ? tf.askMinutes : tf.askAmount}
      description={tf.askHint}
      confirmLabel={
        <>
          <Milk className="mr-2 size-4" /> {tf.save}
        </>
      }
      canConfirm={askValue != null}
      onConfirm={() => void save(askValue)}
      skipLabel={tf.askSkip}
      onSkip={() => void save(null)}
      busy={busy}
    >
      <div className="space-y-1.5">
        <Label htmlFor="f-ask">{amountLabelText}</Label>
        <NumberInput
          {...amountProps}
          {...fields.stepper}
          id="f-ask"
          value={askValue}
          onValueChange={setAskValue}
        />
      </div>
    </MissingValuesDialog>
  )

  if (compact) {
    return (
      <form onSubmit={submit} className="flex flex-col gap-3">
        {askDialog}
        {/* Method and amount on one line — the whole compose step in a
            single glance rather than stacked full-width blocks with a
            label above the middle one. The button that logs it has the
            row under them to itself.

            It used to be three rows because the day's tool zone was ~21rem, and
            in that width a shared row squeezed the stepper to ~40px of value
            between its two caps: unreadable, and impossible to aim a thumb at.
            The dashboard's moment card is a ~35rem column now, so the row fits
            with the stepper still a comfortable field. Below that it wraps on
            its own, which is the same three-block layout it had before, arrived
            at by the width rather than asserted against it.

            Every control is `md` — the one size at which pills, stepper and
            button are the same height (`ui/control-size.ts`); a row is only ever
            one size. */}
        <div className="flex flex-wrap items-center gap-2">
          {methodTabs}
          {/* The label goes `sr-only` rather than away: on one line there is no
              room above the field, and the visible unit inside it ("ml" / "min")
              says which scale this is — but only to someone who can see it. */}
          <Label htmlFor={amountId} className="sr-only">
            {amountLabelText}
          </Label>
          <NumberInput {...amountProps} {...fields.stepper} className="w-40 shrink-0" />
        </div>
        {/* **The thing the form is for, and it looks it.** This was a grey
            `secondary` button squeezed in at the end of the row — the
            quietest control in a card whose only job is to log a feed. It
            has its own row, the full width, the `lg` height and the `cta`
            fill. */}
        {actions(false)}
      </form>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5 sm:gap-4">
      {askDialog}
      {/* One wrapping row, widths by importance rather than a 4-up grid: the
          pills take a row of their own until `xl`, the stepper a fixed
          comfortable field, and whichever of time/note is expanded absorbs the
          slack — so no row is ever left half-empty. */}
      <div className="flex flex-wrap items-end gap-2 sm:gap-3">
        <div className="max-sm:w-auto w-full xl:w-auto">{methodTabs}</div>

        {/* Beside the pills where the phone is wide enough; else it wraps
            and takes the row. */}
        <div className="w-full space-y-1.5 max-sm:w-auto max-sm:min-w-36 max-sm:flex-1 sm:w-[10rem]">
          <Label htmlFor={amountId} className="max-sm:sr-only">
            {amountLabelText}
          </Label>
          <NumberInput {...amountProps} {...fields.stepper} />
        </div>

        <div
          className={cn(
            // On a phone it leaves 44px + the gap for the note toggle, and
            // grows into that when the toggle is gone (the note is open).
            'w-full flex flex-col gap-1.5 max-sm:w-auto max-sm:grow max-sm:basis-[calc(100%-3.25rem)]',
            noteOpen ? 'sm:w-[12rem]' : 'sm:min-w-[12rem] sm:flex-1 lg:max-w-[17rem]',
          )}
        >
          <Label htmlFor="f-when" className="max-sm:sr-only">
            {tf.timeLabel}
          </Label>
          <DateTimePicker
            id="f-when"
            size="md"
            value={when}
            onValueChange={setWhen}
            maxDate={todayKey()}
            {...fields.dateTimePicker}
          />
        </div>

        {noteOpen ? (
          <div className="w-full space-y-1.5 sm:min-w-[10rem] sm:flex-1 lg:max-w-[14rem]">
            <Label htmlFor="f-note">{tf.noteLabel}</Label>
            <Input
              id="f-note"
              autoFocus
              size="md"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        ) : (
          /* Optional, so it costs a tap instead of a permanent row. */
          <Button
            type="button"
            variant="ghost"
            aria-expanded={false}
            title={tf.noteLabel}
            onClick={() => setNoteOpen(true)}
            className="px-2 text-muted-foreground max-sm:w-11 max-sm:shrink-0 max-sm:px-0 sm:justify-start"
          >
            <NotebookPen className="size-4 sm:hidden" />
            <Plus className="mr-2 size-4 max-sm:hidden" />
            <span className="max-sm:sr-only">{tf.noteLabel}</span>
          </Button>
        )}

      </div>
      {/* On a row apart from the fields, so it can be `lg` while they stay
          `md`: full width on a phone, wide enough from `sm` to stay the obvious
          thing to press — the same shape as the tracker's Start. */}
      {actions(true)}
    </form>
  )
}
