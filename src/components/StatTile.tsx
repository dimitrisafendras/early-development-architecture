import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * One reading of a glance strip: a small icon in the accent, a label, and the
 * value with an optional unit and clock time. It is a cell, not a card — the
 * surface and the hairlines between the cells are `WidgetStatGrid`'s.
 *
 * **The glance was four cards; it is one readout.** Four separate cards said
 * "four things to weigh", each with its own edge, chip and hover lift, and
 * they took 264px of a phone and 250px of a tablet for four short numbers. The
 * tier answers one question — where am I now? — so it is one object with four
 * readings in it, the shape the Today page already has in `DayGlance`. A
 * reading does not lift on hover: nothing here can be pressed.
 *
 * It is the same element at each width; only classes change. From `lg` the
 * value is one step larger and the cell has more room.
 */
export function StatTile({
  icon,
  label,
  value,
  unit,
  at,
  className,
}: {
  /** Bare lucide icon — the cell sizes it. */
  icon: ReactNode
  label: string
  value: string
  unit?: string
  /** A clock time that belongs to the value ("14:27"). It wraps under the value. */
  at?: string
  className?: string
}) {
  return (
    <div data-slot="stat" className={cn('flex min-w-0 flex-col gap-1 bg-card px-3 py-2.5 lg:gap-1.5 lg:px-4 lg:py-3', className)}>
      {/* **The label wraps; it does not truncate.** Two cells across a 360px
          phone leave a Greek label about 130px, and a clipped one ("ΣΥΝΟΛΟ
          ΣΉ…") costs the reading its meaning. A wrapped label costs a line of
          height that the grid gives to each cell of the row equally. */}
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="shrink-0 text-primary [&_svg]:size-3 lg:[&_svg]:size-3.5">
          {icon}
        </span>
        <span className="min-w-0 text-[11px] leading-tight font-medium text-balance text-muted-foreground lg:text-xs">
          {label}
        </span>
      </div>
      {/* **The clock time wraps; it is not cut.** "3h 7min · 14:27" does not
          fit a half-width cell on a phone, and one truncated line showed
          "3h 7min · 1…" — the time lost its meaning. `at` goes under the
          value when the line is full. Its dot sits in the 12px to its left;
          the row is pulled left by the same 12px and the wrapper clips it,
          so at the start of a line the dot is out of view and the time
          starts flush with the value. */}
      <div className="overflow-hidden">
        <div className="-ml-3 flex flex-wrap items-baseline font-heading text-lg leading-tight font-semibold text-foreground tabular-nums lg:text-2xl lg:leading-7">
          <span className="max-w-full truncate pl-3">
            {value}
            {unit && <span className="ml-1 text-xs font-medium text-muted-foreground lg:text-sm">{unit}</span>}
          </span>
          {at && (
            <span className="relative whitespace-nowrap pl-3 text-xs font-medium text-muted-foreground lg:text-sm">
              <span aria-hidden className="absolute left-0 w-3 text-center">
                {'· '}
              </span>
              {at}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
