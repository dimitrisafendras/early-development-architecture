import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpDown, Check, GripVertical, RotateCcw } from 'lucide-react'
import { GlassNav } from '@dimitrisafendras/liquid-glass'
import { cn } from '@/lib/utils'
import { AccountControl } from './AccountControl'
import { SettingsMenu } from './SettingsMenu'
import { HeaderInfo, HeaderIdentity } from './HeaderContext'
import { NotificationBell } from './NotificationBell'
import { saveNavOrder, useNavItems } from '../lib/navOrder'
import { useReorder } from '../lib/useReorder'
import { useAppStore } from '../store'
import { useT } from '../i18n'

/**
 * The floating top bar — brand + "you are here" title and a hamburger holding
 * every destination and control. It is the navigation below `xl` only: from `xl`
 * up the `SideNav` rail takes over and this bar hides, so the page keeps the
 * vertical space. The core areas are also one tap away in the `BottomNav`.
 */
export function NavBar() {
  const t = useT()
  const { pathname } = useLocation()

  // The two top-level destinations. Everything else is a tool area (icons).
  const links = [
    { href: '/', label: t.nav.day },
    { href: '/wiki', label: t.nav.wiki },
  ]

  return (
    <GlassNav
      // **Remounted per route, which is how the dropdown closes.**
      //
      // `GlassNav` owns `open` and closes it on the two things it can see: an
      // outside tap, and the `onNavigate` it hands to `renderLink`. The
      // destinations grid is `mobileActions` — an opaque `ReactNode`, so those
      // rows get no `onNavigate` — and every one of them is *inside* the panel,
      // so the outside-tap guard does not fire either. Tapping "Sleep" therefore
      // navigated and left the menu sitting open over the page you had just
      // asked for. Keying on the path makes arriving somewhere new a fresh nav,
      // which is closed. Anything that opens *without* changing the route — the
      // settings popover, the account menu — keeps the panel open, which is the
      // behaviour those need.
      key={pathname}
      className="xl:hidden"
      activeHref={pathname}
      menuLabelOpen={t.nav.menuOpen}
      menuLabelClose={t.nav.menuClose}
      sectionsLabel={t.nav.sections}
      links={links}
      renderLink={({ link, active, className, onNavigate }) => (
        <Link
          to={link.href}
          aria-current={active ? 'true' : undefined}
          onClick={onNavigate}
          className={className}
        >
          {link.label}
        </Link>
      )}
      brand={
        <>
          <Link
            to="/"
            aria-label={t.nav.brand}
            className="flex min-h-11 min-w-11 shrink-0 items-center gap-2 text-foreground sm:min-h-0 sm:min-w-0"
          >
            <span aria-hidden>🧠</span>
            <span className="hidden truncate lg:inline">{t.nav.brand}</span>
          </Link>
          <HeaderInfo />
        </>
      }
      // In the bar itself rather than the hamburger: an unread count is only
      // useful if it can be seen without opening anything.
      inlineActions={
        <NotificationBell className="grid size-11 shrink-0 place-items-center rounded-full text-foreground/80 transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70 active:bg-foreground/10 sm:size-9" />
      }
      mobileActions={<MobileActions activeHref={pathname} />}
    />
  )
}

/**
 * Dropdown controls: the five app areas as a two-column grid of labelled 44px
 * rows, then the settings + account controls.
 */
function MobileActions({ activeHref }: { activeHref: string }) {
  const t = useT()
  // Every destination, in the person's own order — the rail's list, and the
  // rail's way of rearranging it (see SideNav). Two columns here, so Up and
  // Down move an item by a row.
  const items = useNavItems()
  const customOrder = useAppStore((s) => s.navOrder.length > 0)
  const [editing, setEditing] = useState(false)
  const reorder = useReorder(
    items.map((i) => i.to),
    saveNavOrder,
    2,
  )
  const byPath = new Map(items.map((i) => [i.to, i]))
  const movedLabel = reorder.moved ? byPath.get(reorder.moved.key)?.label(t) : null
  const rowShape =
    'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/70'
  const control =
    'inline-flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/70'
  return (
    <div className="flex flex-col gap-3">
      <HeaderIdentity />
      <ul ref={reorder.listRef} className="grid grid-cols-2 gap-1">
        {reorder.shown.map((to) => {
          const item = byPath.get(to)
          if (!item) return null
          const { Icon } = item
          const label = item.label(t)
          const active = activeHref === to
          const held = reorder.dragging === to
          return (
            <li key={to} data-reorder-key={to}>
              {editing ? (
                <button
                  type="button"
                  {...reorder.itemProps(to)}
                  aria-label={t.nav.reorderItem.replace('{label}', label)}
                  className={cn(
                    rowShape,
                    // `touch-none`: a finger on a handle is a drag, not a scroll.
                    'cursor-grab touch-none ring-1 ring-border/70 select-none ring-inset',
                    held
                      ? 'relative z-10 cursor-grabbing bg-primary/20 text-foreground shadow-lg ring-primary/60'
                      : 'text-foreground/80',
                  )}
                >
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-left">{label}</span>
                  <GripVertical className="size-4 shrink-0 text-foreground/40" aria-hidden />
                </button>
              ) : (
                <Link
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    rowShape,
                    active
                      ? 'bg-primary/15 text-foreground'
                      : 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10',
                  )}
                >
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                  <span className="truncate">{label}</span>
                </Link>
              )}
            </li>
          )
        })}
      </ul>
      {editing && <p className="px-3 text-xs leading-snug text-muted-foreground">{t.nav.reorderHint}</p>}
      {/* Where a keyboard move landed: the list moves silently otherwise. */}
      <p className="sr-only" aria-live="polite">
        {reorder.moved && movedLabel
          ? t.nav.reorderMoved
              .replace('{label}', movedLabel)
              .replace('{n}', String(reorder.moved.index + 1))
              .replace('{total}', String(reorder.shown.length))
          : ''}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        <SettingsMenu
          withLabel
          triggerClassName="inline-flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-foreground/70 transition-colors hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10"
        />
        <AccountControl variant="row" />
        <button
          type="button"
          id="menu-reorder"
          onClick={() => setEditing((on) => !on)}
          aria-pressed={editing}
          className={cn(
            control,
            editing
              ? 'bg-primary text-primary-foreground'
              : 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10',
          )}
        >
          {editing ? <Check className="size-4 shrink-0" aria-hidden /> : <ArrowUpDown className="size-4 shrink-0" aria-hidden />}
          {editing ? t.nav.reorderDone : t.nav.reorder}
        </button>
        {editing && customOrder && (
          <button
            type="button"
            id="menu-reorder-reset"
            onClick={() => saveNavOrder([])}
            className={cn(control, 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10')}
          >
            <RotateCcw className="size-4 shrink-0" aria-hidden />
            {t.nav.reorderReset}
          </button>
        )}
      </div>
    </div>
  )
}
