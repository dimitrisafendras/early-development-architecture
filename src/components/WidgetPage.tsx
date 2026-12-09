import type { ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { Eyebrow } from './Eyebrow'
import { PageFrame } from './PageFrame'
import { useT } from '../i18n'

/**
 * The widget-page shell. Every tool page (`/tracker`, `/feed`, `/baby`, …) is a
 * widget page, and a widget page always reads top-to-bottom in three tiers:
 *
 *   1. **glance**  — the four quick `StatTile`s, and nothing else. The answer to
 *      "where am I right now?" in one glance. No hero visuals, no forms: the
 *      input is the most important thing on the page, so the tiles are all that
 *      may stand above it.
 *   2. **input**   — the one thing you came to do: start the timer, log the
 *      feed, add the measurement. Reachable without scrolling, directly under
 *      the tiles. A hero visual that belongs with the action (the tracker's
 *      ring) goes *inside* this tier's card, not above it.
 *   3. **detail**  — extensive info. History lists, charts, guidance, profile
 *      editing and destructive actions. Everything you read rather than answer.
 *
 * The tiers are slots rather than children so the order can't be got wrong: you
 * cannot render the input above the glance. `children` is the escape hatch for
 * pre-tier states only (loading skeletons, sign-in gating, first-run forms).
 *
 * The page *frame* — max-width, gutter, padding, gap and the header/aside row —
 * is not this component's business: it delegates all of it to `PageFrame`, the
 * single canonical frame every route shares. Only the tiers below are the widget
 * page's own contribution.
 */
export function WidgetPage({
  title,
  aside,
  toolbar,
  className,
  glance,
  input,
  inputLabel,
  detail,
  detailLabel,
  children,
}: {
  title: string
  /** Trailing header content — a badge or small status, beside the title. */
  aside?: ReactNode
  /** Full-width context switcher under the header (e.g. which baby). */
  toolbar?: ReactNode
  /** Forwarded to `PageFrame`. Reserved for the frame's sanctioned width
   *  exception; widget pages should not normally need it. */
  className?: string
  /** Tier 1 — the quick stat tiles only. */
  glance?: ReactNode
  /** Tier 2 — the input. */
  input?: ReactNode
  /** Overrides the default "Log" eyebrow over the input tier. */
  inputLabel?: string
  /** Tier 3 — extensive info. */
  detail?: ReactNode
  /** Overrides the default "Details" eyebrow over the detail tier. */
  detailLabel?: string
  /** Loading / empty / gated states, rendered instead of the tiers. */
  children?: ReactNode
}) {
  const t = useT()

  return (
    <PageFrame
      title={title}
      aside={aside}
      toolbar={toolbar}
      // **On a phone the page ends at the button that logs.** Tiles, the
      // tier label and the input card must fit above the tab bar of a
      // 360x640 screen with no scroll — so below `sm` the blocks stand 12px
      // apart, the label of the input tier is `sr-only`, and the input card
      // has 12px of padding. `logs.spec.ts` holds the feed page to that screen.
      className={cn('max-sm:gap-3', className)}
    >
      {children}

      {/* All three tiers use the same `gap-4`. They used to be 4 / 3 / 4, so the
          input tier's eyebrow sat 12px above its card while the detail tier's sat
          16px above its first card — a 4px inconsistency between two adjacent,
          identically-structured tiers. */}
      {glance && <div className="flex flex-col gap-2 sm:gap-4">{glance}</div>}

      {input && (
        <section className="flex flex-col gap-2 sm:gap-4 max-sm:[&>[data-slot=card]]:[--card-spacing:--spacing(3)]">
          {/* Not drawn on a phone: the page title and the button in the card
              name the action, and its 24px are the difference between the
              button in view and the button under the tab bar. */}
          <Eyebrow className="text-primary/80 max-sm:sr-only">{inputLabel ?? t.widget.input}</Eyebrow>
          {input}
        </section>
      )}

      {detail && (
        <section className="flex flex-col gap-4 border-t border-border/70 pt-8">
          <Eyebrow className="text-primary/80">{detailLabel ?? t.widget.detail}</Eyebrow>
          {detail}
        </section>
      )}
    </PageFrame>
  )
}

/**
 * The glance strip: one surface that holds the four `StatTile` readings of a
 * glance tier, with a hairline between them. Two readings per row on a phone,
 * all four in one row from `sm`. Always holds `StatTile`s — nothing else.
 *
 * The hairlines are the 1px gaps of the grid, which show the strip's own tint
 * between the opaque cells. A `divide-x` would draw only the vertical ones, and
 * on a phone the strip is two rows.
 */
export function WidgetStatGrid({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('relative gap-0 bg-foreground/10 py-0', className)}>
      {/* The page's hue on the top edge: a tool page wears its activity's
          colour, and this is where the glance says which page it is. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 bg-gradient-to-r from-primary/70 via-primary/25 to-transparent"
      />
      <div className="grid grid-cols-2 gap-px sm:grid-cols-4">{children}</div>
    </Card>
  )
}

/**
 * A titled content card — the standard block inside an input or detail tier.
 * Pass a bare lucide icon; the card sizes and tints it.
 */
export function WidgetCard({
  icon,
  title,
  meta,
  footer,
  children,
  className,
  contentClassName,
}: {
  icon?: ReactNode
  title: ReactNode
  /** Small right-aligned counter/status beside the title. */
  meta?: ReactNode
  /** Summary line below the body, above a hairline rule. */
  footer?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
}) {
  return (
    <Card className={className}>
      <CardContent className={contentClassName}>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
            {icon && (
              <span aria-hidden className="text-primary [&_svg]:size-4">
                {icon}
              </span>
            )}
            {title}
          </p>
          {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
        </div>
        {children}
        {footer && <div className="mt-4 border-t border-border pt-3 text-sm">{footer}</div>}
      </CardContent>
    </Card>
  )
}

/** Two equal columns from `lg` — the usual shape for a list beside its chart. */
export function WidgetSplit({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-1 gap-6 lg:grid-cols-2', className)}>{children}</div>
}
