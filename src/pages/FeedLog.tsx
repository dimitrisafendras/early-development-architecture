import { useState } from 'react'
import { Milk, Trash2, Utensils, Clock, Hash, Pencil, Check, Timer } from 'lucide-react'
import { useBabyAge } from '../components/AgeBadge'
import { AddFeedForm } from '../components/AddFeedForm'
import { SegmentedGroup } from '@/components/ui/segmented-group'
import { FeedProgress } from '../components/FeedProgress'
import { FeedIntervalCard } from '../components/FeedIntervalCard'
import { StatTile } from '../components/StatTile'
import { WidgetPage, WidgetCard, WidgetStatGrid, WidgetSplit } from '../components/WidgetPage'
import { HistoryList } from '../components/HistoryList'
import { FeedWeekChart } from '../components/charts'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { NumberInput } from '@/components/ui/number-input'
import { Label } from '@/components/ui/label'
import { useBabies } from '../lib/useBabies'
import { useFeedLog, type FeedEntry } from '../lib/useFeedLog'
import { FEED_RANGE_DAYS, feedAverages, type FeedRange } from '../lib/feedStats'
import { useFieldLabels } from '../lib/useFieldLabels'
import { bandIndex, formatDuration, nextFeedOf, todayKey } from '../lib/schedule'
import { useSchedule } from '../lib/useSchedule'
import { useLiveSchedule } from '../lib/useLiveSchedule'
import { useNow } from '../lib/useNow'
import { dateTimeKeyFromISO, formatDateKey, isoFromDateTimeKey, useDateLocale } from '../lib/dates'
import { feedingRows, feedingUppers } from '../data'
import type { FeedMethod } from '../lib/db'
import { useT } from '../i18n'

/** Uses the app's locale, not the browser's, so it agrees with the time field. */
function fmtTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

export default function FeedLog() {
  const t = useT()
  const tf = t.feed
  const { currentBaby } = useBabies()
  const locale = useDateLocale()
  const baby = useBabyAge()
  const feed = useFeedLog(currentBaby?.id ?? null, currentBaby?.household_id ?? null, FEED_RANGE_DAYS.month)

  const sinceText =
    feed.minsSinceLast == null
      ? tf.never
      : feed.minsSinceLast >= 60
        ? `${Math.floor(feed.minsSinceLast / 60)}${tf.hourShort} ${feed.minsSinceLast % 60}${tf.minShort}`
        : `${feed.minsSinceLast} ${tf.minShort}`

  // When the next feed is due.
  //
  // Read from the live day (`useLiveSchedule`) through `nextFeedOf`, and from
  // nowhere else: it is the feed the Day timeline shows next, at the time the
  // timeline shows it. This tile has worked its own time out twice — first from
  // the program's clock, which said 16:00 on a day whose feeds had landed at
  // 05:10, 08:00 and 11:00; then as last feed plus the program's median gap,
  // which disagreed with the timeline as soon as a sleep was logged after the
  // feed. Two sums are two answers.
  const schedule = useSchedule()
  const now = useNow()
  const live = useLiveSchedule(now)
  const nextFeed = (() => {
    const next = nextFeedOf(live.schedule, schedule, now)
    if (!next) return null
    return {
      time: next.time,
      // Ceil, so the tile reaches "now" when the minute does, not a minute early.
      wait: Math.max(0, Math.ceil((next.at.getTime() - now.getTime()) / 60_000)),
    }
  })()

  const band = baby ? bandIndex(baby.months, feedingUppers) : null
  const guideAmount = band != null ? t.feeding.rows[band].amount : null
  const feedsRange = band != null ? feedingRows[band].feedsPerDay : null

  // The averages card: per-day totals for the chosen period and the averages
  // over them. The period is a view of this card only — the tiles above are
  // today's whichever is chosen.
  const [range, setRange] = useState<FeedRange>('week')
  const stats = feedAverages(feed.feeds, range, now)
  const round = (n: number | null, digits = 0) =>
    n == null ? tf.never : n.toLocaleString(locale, { maximumFractionDigits: digits })

  const historyCard = (
    <WidgetCard
      icon={<Utensils />}
      // Every day the log holds, not just today's — the same list the tracker
      // has always shown. A feed at 23:50 used to leave the page at midnight.
      title={tf.historyTitle}
      footer={
        <span className="text-xs text-muted-foreground">{feed.signedIn ? tf.synced : tf.localOnly}</span>
      }
    >
      <HistoryList
        id="feed-history"
        items={feed.feeds}
        at={(f) => f.fed_at}
        empty={tf.noHistory}
        row={(f) => (
          <FeedRow
            key={f.id}
            entry={f}
            onSave={(patch) => feed.update(f.id, patch)}
            onRemove={() => feed.remove(f.id)}
          />
        )}
      />
    </WidgetCard>
  )

  return (
    <WidgetPage
      title={tf.title}
      inputLabel={tf.add}
      glance={
        <>
          <WidgetStatGrid>
            <StatTile icon={<Milk className="size-4" />} label={tf.totalToday} value={`${Math.round(feed.todayMl)}`} unit={tf.mlShort} />
            <StatTile icon={<Hash className="size-4" />} label={tf.countToday} value={`${feed.todayFeeds.length}`} />
            {/* The clock time beside the count, as the next-feed tile has: "1h
                44min" is how long, and "14:27" is what you check it against. */}
            <StatTile
              icon={<Clock className="size-4" />}
              label={tf.sinceLast}
              value={sinceText}
              at={feed.lastFeed ? fmtTime(feed.lastFeed.fed_at, locale) : undefined}
            />
            {/* A countdown to the next feed. It took the place of the "Last
                feed" clock time, which the tile beside it already says. Once
                the time has come it
                says so, and keeps the time it was due beside it. */}
            <StatTile
              icon={<Timer className="size-4" />}
              label={tf.nextFeed}
              value={
                !nextFeed
                  ? tf.never
                  : nextFeed.wait === 0
                    ? tf.nextFeedNow
                    : formatDuration(nextFeed.wait, tf.hourShort, tf.minShort)
              }
              at={nextFeed?.time}
            />
          </WidgetStatGrid>
        </>
      }
      input={
        <Card>
          <CardContent className="flex flex-col gap-3 sm:gap-4">
            {/* Progress against the day's expected range sits with the form it
                frames, so only the quick tiles stand above the input — but as
                one line and a hairline bar, not a titled block: it is the
                reason to log, not the thing you came to do. */}
            {/* On a phone it goes under the form: there the two buttons
                must be above the tab bar with no scroll, and this line is
                the one thing above them that is not a control. */}
            {feedsRange && (
              <div className="max-sm:order-last">
                <FeedProgress count={feed.todayFeeds.length} range={feedsRange} />
              </div>
            )}
            <AddFeedForm last={feed.lastMeasured ?? feed.lastFeed} onAdd={feed.add} />
            {/* The card's single footnote — the age guide and its disclaimer,
                which used to be two competing hint lines. */}
            {guideAmount && (
              <p className="text-xs text-muted-foreground">
                {tf.guide.replace('{amount}', guideAmount)} {tf.progressNote}
              </p>
            )}
          </CardContent>
        </Card>
      }
      detail={
        <>
        {/* How often the program plans a feed, and the one place outside
            `/schedule` that changes it. In the detail tier: nothing is added
            above "Log feed". */}
        <FeedIntervalCard />
        {feed.feeds.length > 0 ? (
          <WidgetSplit>
            {historyCard}
            <WidgetCard icon={<Milk />} title={tf.averagesTitle} contentClassName="flex flex-col gap-4">
              <SegmentedGroup
                ariaLabel={tf.rangeLabel}
                value={range}
                onValueChange={setRange}
                options={[
                  { value: 'week', label: tf.rangeWeek },
                  { value: 'month', label: tf.rangeMonth },
                ]}
              />
              <dl id="feed-averages" className="grid grid-cols-3 gap-3">
                {(
                  [
                    [tf.avgPerDay, round(stats.mlPerDay), tf.mlShort],
                    [tf.avgFeedsPerDay, round(stats.feedsPerDay, 1), null],
                    [tf.avgPerFeed, round(stats.mlPerFeed), tf.mlShort],
                  ] as const
                ).map(([label, value, unit]) => (
                  <div key={label} className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="font-heading text-xl font-semibold tabular-nums text-foreground">
                      {value}
                      {unit && value !== tf.never && (
                        <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
              <FeedWeekChart
                tool="feed"
                labels={stats.days.map((d) =>
                  formatDateKey(d.key, locale, range === 'week' ? { weekday: 'short' } : { day: 'numeric', month: 'short' }),
                )}
                ml={stats.days.map((d) => Math.round(d.ml))}
                counts={stats.days.map((d) => d.count)}
                mlLabel={tf.mlShort}
                feedsLabel={tf.progressFeeds}
                average={
                  stats.mlPerDay != null && !stats.todayOnly
                    ? { value: Math.round(stats.mlPerDay), label: tf.avgLine }
                    : undefined
                }
              />
              <p className="text-xs text-muted-foreground">
                {stats.basisDays === 0
                  ? tf.avgNone
                  : stats.todayOnly
                    ? tf.avgBasisToday
                    : stats.basisDays === 1
                      ? tf.avgBasisOne
                      : tf.avgBasisMany.replace('{n}', `${stats.basisDays}`)}
              </p>
            </WidgetCard>
          </WidgetSplit>
        ) : (
          historyCard
        )}
        </>
      }
    />
  )
}

/**
 * One feed in today's list. Tap the pencil to edit method / amount / when
 * inline; saving persists via `onSave` (local-first, syncs when signed in).
 *
 * "When" is a full date **and** time, not a time alone. The row used to hold the
 * entry's calendar day fixed and rewrite only its clock time, so a feed logged
 * just after midnight — or stamped onto the wrong day by a stale form — could
 * never be moved back. The list here is today's, so correcting the date does
 * remove the row from view; that is the edit succeeding, not failing.
 */
function FeedRow({
  entry,
  onSave,
  onRemove,
}: {
  entry: FeedEntry
  onSave: (patch: { fed_at: string; method: FeedMethod; amount_ml: number | null; minutes: number | null }) => Promise<void>
  onRemove: () => void
}) {
  const t = useT()
  const tf = t.feed
  const locale = useDateLocale()
  const fields = useFieldLabels()
  const [editing, setEditing] = useState(false)
  const [method, setMethod] = useState<FeedMethod>(entry.method)
  const [amount, setAmount] = useState<number | null>(entry.amount_ml)
  const [minutes, setMinutes] = useState<number | null>(entry.minutes)
  const [when, setWhen] = useState(dateTimeKeyFromISO(entry.fed_at))
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      await onSave({
        fed_at: isoFromDateTimeKey(when),
        method,
        amount_ml: method === 'breast' ? null : amount,
        minutes: method === 'breast' ? minutes : null,
      })
      setEditing(false)
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
        <span className="flex items-center gap-3">
          {/* The entry-time treatment: heading face, semibold, tabular, sized by
              its row. Shared verbatim with the "last feed" line in
              `AddFeedForm` — the same fact was `font-bold` here and plain muted
              text there. `font-semibold` because that is the weight every other
              clock time in the app uses. */}
          <span className="font-heading font-semibold tabular-nums text-foreground">
            {fmtTime(entry.fed_at, locale)}
          </span>
          {/* The shared pill, not a hand-rolled one: `Badge` is `rounded-full`
              and carries the app's 26px `soft` tint, which re-tints with the
              palette. */}
          <Badge variant="soft">{tf[entry.method]}</Badge>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="mr-1.5 font-semibold text-foreground">
            {entry.amount_ml != null ? `${entry.amount_ml} ${tf.mlShort}` : ''}
            {entry.minutes != null ? `${entry.amount_ml != null ? ' · ' : ''}${entry.minutes} ${tf.minShort}` : ''}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.common.edit}
            onClick={() => setEditing(true)}
            className="text-muted-foreground hover:text-foreground"
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={tf.delete}
            onClick={onRemove}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-4" />
          </Button>
        </span>
      </li>
    )
  }

  return (
    <li className="flex flex-col gap-3 py-3">
      <SegmentedGroup
        ariaLabel={tf.method}
        value={method}
        onValueChange={setMethod}
        options={(['bottle', 'breast', 'solid'] as const).map((m) => ({ value: m, label: tf[m] }))}
      />
      <div className="flex flex-wrap items-end gap-3">
        {/* The same control the log form uses (`AddFeedForm`), so logging a feed
            and correcting one are the same interaction — and so the date is
            reachable at all. `maxDate` matches the form's: a feed cannot have
            happened tomorrow. Wider than the old `w-32` time box because the
            trigger now carries a date as well. */}
        <div className="min-w-[12rem] flex flex-col gap-1.5">
          <Label htmlFor={`f-when-${entry.id}`}>{tf.timeLabel}</Label>
          <DateTimePicker
            id={`f-when-${entry.id}`}
            value={when}
            onValueChange={setWhen}
            maxDate={todayKey()}
            {...fields.dateTimePicker}
          />
        </div>
        <div className="min-w-[8rem] flex-1 space-y-1.5">
          <Label>{method === 'breast' ? tf.minutesLabel : tf.amountLabel}</Label>
          {/* Same plausible scales as the log form, so the value bar means the
              same thing whether you are logging a feed or editing one. */}
          {method === 'breast' ? (
            <NumberInput
              value={minutes}
              onValueChange={setMinutes}
              floor={0}
              step={5}
              smallStep={1}
              unit={tf.minShort}
              indicatorMax={45}
              {...fields.stepper}
            />
          ) : (
            <NumberInput
              value={amount}
              onValueChange={setAmount}
              floor={0}
              step={10}
              smallStep={5}
              unit={tf.mlShort}
              indicatorMax={250}
              {...fields.stepper}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" onClick={save} disabled={busy}>
            <Check className="mr-1.5 size-4" /> {t.common.save}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            {t.common.cancel}
          </Button>
        </div>
      </div>
    </li>
  )
}
