import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Undo2 } from 'lucide-react'
import { WidgetCard } from './WidgetPage'
import { Button } from '@/components/ui/button'
import { useT } from '../i18n'

/**
 * The card that changes the day program from a tool page.
 *
 * The feed interval on `/feed`, the awake time on `/sleep` and the sessions on
 * `/tracker` are one transaction with different numbers: the fields, the day
 * that Apply will save, Apply, and Undo. They share this card so that the
 * three screens can not start to do it three ways. The state of the
 * transaction is `usePlanChange` (`src/lib/useSchedule.ts`).
 *
 * **Nothing is written until Apply.** A stepper that rewrote the program on
 * each press would rebuild the day three times on the way from 3.5 to 2, and
 * each rebuild starts from the one before it.
 *
 * It stands in the detail tier of its page, so no row is added above the
 * button that logs.
 */
export function PlanTuner({
  id,
  icon,
  title,
  children,
  changed,
  onApply,
  canUndo,
  onUndo,
  preview,
  warning,
  applied,
  note,
}: {
  /** Prefix of the ids of the preview (`${id}-preview`) and the warning (`${id}-warning`). */
  id: string
  icon: ReactNode
  title: string
  /** The fields: each a label over a control of size `md`. */
  children: ReactNode
  /** The fields ask for a day that is not the plan. */
  changed: boolean
  onApply: () => void
  canUndo: boolean
  onUndo: () => void
  /** The day that Apply saves, or the day as it is. */
  preview: ReactNode
  /** What the new day can not keep or can not give. */
  warning?: ReactNode
  /** Said after Apply, while Undo is there. */
  applied: string
  note: ReactNode
}) {
  const tf = useT().feed
  return (
    <WidgetCard icon={icon} title={title}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          {children}
          <Button size="md" disabled={!changed} onClick={onApply}>
            {tf.intervalApply}
          </Button>
          {canUndo && (
            <Button size="md" variant="ghost" onClick={onUndo}>
              <Undo2 /> {tf.intervalUndo}
            </Button>
          )}
        </div>

        {/* Polite, so a screen reader hears the new day after a step. */}
        <p id={`${id}-preview`} aria-live="polite" className="text-sm tabular-nums text-foreground">
          {preview}
        </p>
        {warning && (
          <p id={`${id}-warning`} className="text-xs text-warning">
            {warning}
          </p>
        )}
        {canUndo && !changed && (
          <p role="status" className="text-xs font-medium text-foreground">
            {applied}
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          {note}{' '}
          <Link to="/schedule" className="font-medium text-primary underline-offset-4 hover:underline">
            {tf.intervalEdit}
          </Link>
        </p>
      </div>
    </WidgetCard>
  )
}
