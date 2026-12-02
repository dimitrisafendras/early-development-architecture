import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpDown, Check, GripVertical, PanelLeftClose, PanelLeftOpen, RotateCcw } from 'lucide-react'
import { GlassSurface } from '@dimitrisafendras/liquid-glass'
import { cn } from '@/lib/utils'
import { AccountControl } from './AccountControl'
import { SettingsMenu } from './SettingsMenu'
import { NotificationBell } from './NotificationBell'
import { saveNavOrder, useNavItems } from '../lib/navOrder'
import { useReorder } from '../lib/useReorder'
import { useAppStore } from '../store'
import { useT } from '../i18n'

/**
 * The desktop navigation: a full-height glass rail on the left, so vertical space
 * belongs to the page instead of a top bar. Slim by default — icons only, labels
 * as tooltips — and expandable to labelled rows with the toggle at its head; the
 * choice persists. Destinations are `navDestinations` — the app areas plus the
 * day programs, the Wiki and the report — in the person's own order, the same
 * set and order as the mobile dropdown.
 *
 * **The order is the person's.** The button under the list turns the rows from
 * links into handles: drag one, or move it with the arrow keys. It is a mode
 * rather than always-on dragging because a link that starts a drag when the
 * pointer slips is a link that sometimes does not navigate. See `navOrder.ts`
 * for where the order is kept, and `useReorder.ts` for the dragging.
 *
 * Shown from `xl` up only; below that the floating `NavBar` (collapsed to a
 * hamburger) and the `BottomNav` tab bar take over.
 */
export function SideNav() {
  const t = useT()
  const { pathname } = useLocation()
  const collapsed = useAppStore((s) => s.navCollapsed)
  const toggleNav = useAppStore((s) => s.toggleNav)
  const customOrder = useAppStore((s) => s.navOrder.length > 0)

  const items = useNavItems()
  const [editing, setEditing] = useState(false)
  const reorder = useReorder(
    items.map((i) => i.to),
    saveNavOrder,
  )
  const byPath = new Map(items.map((i) => [i.to, i]))

  // One row shape for links, the settings trigger and the account control, so the
  // rail reads as a single column of controls in both states.
  const row = cn(
    'flex min-h-10 items-center rounded-xl text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
    collapsed ? 'w-10 justify-center px-0' : 'w-full gap-2.5 px-3',
  )
  const quiet = 'text-foreground/50 hover:bg-foreground/5 hover:text-foreground'
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose
  const movedLabel = reorder.moved ? byPath.get(reorder.moved.key)?.label(t) : null

  return (
    <aside
      className={cn(
        // The xl shell is exactly one viewport tall and doesn't scroll, so the
        // rail simply fills it — no sticky needed.
        'z-50 hidden h-svh shrink-0 transition-[width] duration-200 xl:block',
        // `w-68` (272px), not `w-60`. The expanded rail exists to say where each
        // link goes, and at 240px three of its eight Greek destinations were cut
        // mid-word — "Καταγραφή Ταΐσματ…", "Προγράμματα ημέρ…" — so the one state
        // whose entire purpose is the label was the state that hid it. The
        // truncation stays as the backstop it was meant to be; it is no longer
        // the normal case in one of the app's two languages.
        collapsed ? 'w-[4.5rem]' : 'w-68',
      )}
    >
      <GlassSurface
        radius={0}
        className="h-full border-r border-border/50"
        contentClassName={cn('flex h-full flex-col gap-5 py-4', collapsed ? 'px-4' : 'px-3')}
      >
        <div className={cn('flex items-center', collapsed ? 'flex-col gap-2' : 'gap-1')}>
          <Link
            to="/"
            aria-label={t.nav.brand}
            title={t.nav.brand}
            className={cn(
              'flex min-h-10 items-center gap-2.5 rounded-xl font-heading text-sm font-semibold tracking-tight text-foreground transition-colors hover:bg-foreground/5',
              collapsed ? 'w-10 justify-center' : 'min-w-0 flex-1 px-2',
            )}
          >
            <span className="text-lg leading-none" aria-hidden>
              🧠
            </span>
            {!collapsed && <span className="min-w-0 truncate">{t.nav.brand}</span>}
          </Link>
          <button
            type="button"
            onClick={toggleNav}
            aria-label={collapsed ? t.nav.expandNav : t.nav.collapseNav}
            title={collapsed ? t.nav.expandNav : t.nav.collapseNav}
            aria-expanded={!collapsed}
            className="grid size-10 shrink-0 place-items-center rounded-xl text-foreground/50 transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            <ToggleIcon className="size-4" aria-hidden />
          </button>
        </div>

        <nav aria-label={t.nav.sections}>
          <ul ref={reorder.listRef} className="flex flex-col gap-0.5">
            {reorder.shown.map((to) => {
              const item = byPath.get(to)
              if (!item) return null
              const { Icon } = item
              const label = item.label(t)
              // `/wiki` also owns its topic pages, so keep it lit while inside one.
              const active = pathname === to || (to === '/wiki' && pathname.startsWith('/wiki/'))
              const held = reorder.dragging === to
              return (
                <li key={to} data-reorder-key={to} className={collapsed ? 'flex justify-center' : undefined}>
                  {editing ? (
                    <button
                      type="button"
                      {...reorder.itemProps(to)}
                      aria-label={t.nav.reorderItem.replace('{label}', label)}
                      title={label}
                      className={cn(
                        row,
                        // `touch-none`: a finger on a handle is a drag, not a scroll.
                        'cursor-grab touch-none ring-1 ring-border/70 select-none ring-inset',
                        held
                          ? 'relative z-10 cursor-grabbing bg-primary/20 text-foreground shadow-lg ring-primary/60'
                          : 'text-foreground/80 hover:bg-foreground/5',
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', held ? 'text-primary' : 'text-foreground/50')} aria-hidden />
                      {!collapsed && (
                        <>
                          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
                          <GripVertical className="size-4 shrink-0 text-foreground/40" aria-hidden />
                        </>
                      )}
                    </button>
                  ) : (
                    <Link
                      to={to}
                      aria-current={active ? 'page' : undefined}
                      title={label}
                      className={cn(
                        row,
                        active
                          ? 'bg-primary/15 text-foreground'
                          : 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground',
                      )}
                    >
                      <Icon
                        className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-foreground/50')}
                        aria-hidden
                      />
                      {!collapsed && <span className="truncate">{label}</span>}
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>

          {/* Under the list it changes, and quiet: arranging the menu is a thing
              done once, and it must not compete with the menu. */}
          <div className={cn('mt-2 flex flex-col gap-0.5', collapsed && 'items-center')}>
            <button
              type="button"
              id="nav-reorder"
              onClick={() => setEditing((on) => !on)}
              aria-pressed={editing}
              aria-label={editing ? t.nav.reorderDone : t.nav.reorder}
              title={editing ? t.nav.reorderDone : t.nav.reorder}
              className={cn(row, editing ? 'bg-primary text-primary-foreground' : quiet)}
            >
              {editing ? (
                <Check className="size-4 shrink-0" aria-hidden />
              ) : (
                <ArrowUpDown className="size-4 shrink-0" aria-hidden />
              )}
              {!collapsed && <span className="truncate">{editing ? t.nav.reorderDone : t.nav.reorder}</span>}
            </button>
            {editing && customOrder && (
              <button
                type="button"
                id="nav-reorder-reset"
                onClick={() => saveNavOrder([])}
                aria-label={t.nav.reorderReset}
                title={t.nav.reorderReset}
                className={cn(row, quiet)}
              >
                <RotateCcw className="size-4 shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{t.nav.reorderReset}</span>}
              </button>
            )}
            {editing && !collapsed && (
              <p className="px-3 pt-1 text-xs leading-snug text-muted-foreground">{t.nav.reorderHint}</p>
            )}
          </div>
          {/* Where a keyboard move landed: the list moves silently otherwise. */}
          <p className="sr-only" aria-live="polite">
            {reorder.moved && movedLabel
              ? t.nav.reorderMoved
                  .replace('{label}', movedLabel)
                  .replace('{n}', String(reorder.moved.index + 1))
                  .replace('{total}', String(reorder.shown.length))
              : ''}
          </p>
        </nav>

        {/* Settings + account sit at the foot of the rail, out of the way. */}
        <div
          className={cn(
            'mt-auto flex flex-col gap-0.5 border-t border-border/50 pt-3',
            collapsed && 'items-center',
          )}
        >
          <NotificationBell
            align="start"
            withLabel={!collapsed}
            className={cn(row, 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground')}
          />
          <SettingsMenu
            align="end"
            side="right"
            withLabel={!collapsed}
            triggerClassName={cn(row, 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground')}
          />
          <AccountControl variant={collapsed ? 'rail' : 'row'} />
        </div>
      </GlassSurface>
    </aside>
  )
}
