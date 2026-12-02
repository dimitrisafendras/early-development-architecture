import type { FormEvent, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/**
 * **What a log form does when a value is missing: it asks for it.**
 *
 * The form does not turn a field red and does not refuse the press. The press
 * on "Log feed" was the caregiver saying "save this"; if the amount is not
 * there, the next thing they see is one question — "How much was the feed?" —
 * with the field for the answer and the same button to finish. That is a step
 * forward in the task, where a red border is a step back to look for what went
 * wrong.
 *
 * The caller owns the fields (`children`) and their state; this component is
 * the frame: a title that is a question, one line of help, the fields, the
 * filled button that completes the log, and — only where the value is truly
 * optional — a quiet way to save without it (`onSkip`).
 *
 * Use it for a value that is **absent**. A value that is present but wrong (a
 * sleep that ends before it starts) is a different case and is not this.
 */
export function MissingValuesDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  canConfirm,
  onConfirm,
  skipLabel,
  onSkip,
  busy = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A question, in the caregiver's words: "How much was the feed?" */
  title: string
  description?: string
  /** The fields for the missing values. */
  children: ReactNode
  /** The same words as the button that opened it. */
  confirmLabel: ReactNode
  /** False until the fields hold what was asked for. */
  canConfirm: boolean
  onConfirm: () => void
  /** Present only where the log is valid without the value. */
  skipLabel?: string
  onSkip?: () => void
  busy?: boolean
}) {
  function submit(e: FormEvent) {
    e.preventDefault()
    // The dialog is portalled, but React events still bubble to the form that
    // rendered it — without this the outer form would submit a second time.
    e.stopPropagation()
    if (canConfirm && !busy) onConfirm()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="submit" variant="cta" size="lg" disabled={!canConfirm || busy} className="w-full">
              {confirmLabel}
            </Button>
            {onSkip && skipLabel && (
              <Button
                type="button"
                variant="ghost"
                size="md"
                disabled={busy}
                onClick={onSkip}
                className="w-full text-muted-foreground"
              >
                {skipLabel}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
