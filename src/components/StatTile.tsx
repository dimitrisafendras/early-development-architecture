import type { ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { Eyebrow } from './Eyebrow'
import { IconChip } from './IconChip'

/**
 * A compact metric tile: a tinted icon chip, an eyebrow label, and a big value
 * with an optional unit. Shared across the tracker/feed/baby dashboards so every
 * stat reads as one system. Lifts and glows a touch on hover.
 *
 * Three things were fixed here during the alignment audit, all of them invisible
 * in the source and visible on screen:
 *
 * 1. `border-border/70` did nothing. `Card` has no `border` utility — its edge is
 *    `ring-1 ring-foreground/10` — and Tailwind v4 zeroes border-width, so the
 *    "lighter edge than a normal card" this intended never rendered. Dropped, so
 *    the tile now honestly shares the Card edge.
 * 2. `CardContent` carried `py-4`, which *adds* to the `py-4` `Card` already
 *    applies — 32px where every other surface has 16px. Dropped.
 * 3. The label was `text-xs uppercase tracking-wider` with no weight, i.e. the
 *    only `font-normal` eyebrow in the app. It is now the shared `Eyebrow`.
 *
 * The chip sizes its own icon, so call sites pass a bare lucide element: one
 * forgotten `className="size-4"` used to render a 24px icon in a 28px chip.
 *
 * **Below `sm` the tile is a cell of a glance, not a card to read.** Four full
 * tiles were 264px of a phone screen above the one thing the page is for. There
 * the tile has the shape of a `DayGlance` cell: a 12px icon in place of the
 * chip, an 11px label in sentence case, the value at `text-lg`, 10px of
 * padding — about 60px a tile. It is the same element at both widths; only
 * classes change, and the chip and the small icon are both `aria-hidden`.
 */
export function StatTile({
  icon,
  label,
  value,
  unit,
  at,
  className,
}: {
  /** Bare lucide icon — the chip sizes it. */
  icon: ReactNode
  label: string
  value: string
  unit?: string
  /** A clock time that belongs to the value ("14:27"). It wraps under the value. */
  at?: string
  className?: string
}) {
  return (
    <Card
      className={cn(
        'group relative overflow-hidden bg-gradient-to-br from-card to-muted/30 [--card-spacing:--spacing(2.5)] sm:[--card-spacing:--spacing(4)] transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_12px_36px_-16px] hover:shadow-primary/40',
        className,
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -right-6 -top-6 size-20 rounded-full bg-primary/20 opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100"
      />
      <CardContent className="relative px-3 sm:px-4">
        {/* **The label wraps; it does not truncate.** Four tiles across a 390px
            phone leave each one about 80px of label, which is enough for "TODAY"
            and nothing else — in Greek the whole glance tier read "ΣΥΝΟΛΟ ΣΉ…",
            "ΣΤΌΧΟ…", "ΣΕΡΊ…", four tiles saying nothing. A wrapped label costs a
            line of height that the grid gives to every tile equally; a clipped
            one costs the tile its meaning.

            Still `items-center`: two lines of this label are 30px against the
            chip's 28, so centred and top-aligned are the same thing when it
            wraps — and centred is the only right answer when it does not. */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <IconChip size="sm" className="hidden sm:inline-flex">
            {icon}
          </IconChip>
          <span aria-hidden className="shrink-0 text-muted-foreground sm:hidden [&_svg]:size-3">
            {icon}
          </span>
          <Eyebrow
            as="span"
            tone="muted"
            className="min-w-0 leading-tight text-balance max-sm:text-[11px] max-sm:font-medium max-sm:tracking-normal max-sm:normal-case"
          >
            {label}
          </Eyebrow>
        </div>
        {/* **The clock time wraps; it is not cut.** "3h 7min · 14:27" does not
            fit a half-width tile on a phone, and one truncated line showed
            "3h 7min · 1…" — the time lost its meaning. `at` goes under the
            value when the line is full. Its dot sits in the 12px to its left;
            the row is pulled left by the same 12px and the wrapper clips it,
            so at the start of a line the dot is out of view and the time
            starts flush with the value. */}
        <div className="mt-1 overflow-hidden sm:mt-2">
          <div className="-ml-3 flex flex-wrap items-baseline font-heading text-lg leading-tight font-semibold text-foreground sm:text-2xl sm:leading-8">
            <span className="max-w-full truncate pl-3">
              {value}
              {unit && <span className="ml-1 text-xs font-medium text-muted-foreground sm:text-sm">{unit}</span>}
            </span>
            {at && (
              <span className="relative whitespace-nowrap pl-3 text-xs font-medium tabular-nums text-muted-foreground sm:text-sm">
                <span aria-hidden className="absolute left-0 w-3 text-center">
                  {'· '}
                </span>
                {at}
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
