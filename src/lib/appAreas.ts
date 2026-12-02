import {
  BookOpen,
  CalendarCheck,
  CalendarRange,
  FileDown,
  Timer,
  Milk,
  Moon,
  Baby,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { Messages } from '../i18n'

export interface AppArea {
  to: string
  Icon: LucideIcon
  /** Full label — nav dropdown, aria-label, tooltips. */
  label: (t: Messages) => string
  /** Short label for the mobile bottom tab bar. */
  tabLabel: (t: Messages) => string
  /**
   * Whether this area gets a tab on the phone's bottom bar.
   *
   * Required, not optional: the bar divides the viewport evenly, so every area
   * that joins it makes every other tab narrower, and that is a decision about
   * the whole bar rather than about the area being added. An area with `false`
   * is still a first-class destination — it is in the rail, the hamburger and
   * the header title lookup, all of which read this list whole.
   */
  bottomTab: boolean
}

/**
 * The "do something" areas of the app, in the order they appear in both the
 * mobile bottom tab bar and the nav dropdown. Single source of truth so the two
 * navigations can never drift apart.
 *
 * Six areas, five of which take a bottom tab (`bottomTab`). Five is the
 * practical ceiling: the bar divides the viewport evenly, so at six the tabs
 * were ~65px on the narrowest phone and the longest Greek label ("Οικογένεια")
 * filled one edge to edge. Family is the one that comes off — it is the thing
 * you set up once and then hardly touch, unlike the four logs and the day —
 * and it keeps its place in the rail and the hamburger, the way `/schedule` and
 * `/export` do.
 */
export const appAreas: AppArea[] = [
  {
    to: '/',
    Icon: CalendarCheck,
    label: (t) => t.nav.today,
    tabLabel: (t) => t.nav.tabs.today,
    bottomTab: true,
  },
  {
    to: '/tracker',
    Icon: Timer,
    label: (t) => t.nav.tracker,
    tabLabel: (t) => t.nav.tabs.tracker,
    bottomTab: true,
  },
  { to: '/feed', Icon: Milk, label: (t) => t.nav.feed, tabLabel: (t) => t.nav.tabs.feed, bottomTab: true },
  { to: '/sleep', Icon: Moon, label: (t) => t.nav.sleep, tabLabel: (t) => t.nav.tabs.sleep, bottomTab: true },
  { to: '/baby', Icon: Baby, label: (t) => t.nav.baby, tabLabel: (t) => t.nav.tabs.baby, bottomTab: true },
  {
    to: '/family',
    Icon: Users,
    label: (t) => t.nav.family,
    tabLabel: (t) => t.nav.tabs.family,
    bottomTab: false,
  },
]

/** The areas that take a tab on the phone's bottom bar, in bar order. */
export const bottomTabs: AppArea[] = appAreas.filter((a) => a.bottomTab)

/** A place the navigation can take you: an app area, or one of the extras below. */
export interface NavDestination {
  to: string
  Icon: LucideIcon
  label: (t: Messages) => string
}

/**
 * Every destination of the desktop rail and of the phone's menu, in the default
 * order: the app areas, then the three that are not tabs.
 *
 * The extras sit here rather than in `appAreas` because that list drives the
 * five-column bottom tab bar, which is for the things you reach many times a
 * day. Editing the day programs, reading the Wiki and exporting a report are
 * not. The rail and the menu each used to spell this list out for themselves;
 * one list is what lets the person's own order (`navOrder.ts`) apply to both.
 */
export const navDestinations: NavDestination[] = [
  ...appAreas,
  { to: '/schedule', Icon: CalendarRange, label: (t) => t.nav.programs },
  { to: '/wiki', Icon: BookOpen, label: (t) => t.nav.wiki },
  { to: '/export', Icon: FileDown, label: (t) => t.report.title },
]

/**
 * `items` in the person's order.
 *
 * `order` is a list of paths. A destination it does not name — one added to the
 * app after the order was saved — keeps its default place after the named ones,
 * so a new page is never missing from the menu of someone who once rearranged
 * it. A path that names nothing is ignored.
 */
export function inNavOrder<T extends { to: string }>(items: T[], order: string[]): T[] {
  if (!order.length) return items
  const rank = (item: T, i: number) => {
    const at = order.indexOf(item.to)
    return at >= 0 ? at : order.length + i
  }
  return items
    .map((item, i) => ({ item, at: rank(item, i) }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item)
}
