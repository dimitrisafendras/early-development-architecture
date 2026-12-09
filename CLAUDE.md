# CLAUDE.md

Guidance for Claude Code sessions working in this repo.

## Project

**The Architecture of Early Development** — a React SPA:

- `/` — landing hub: a card grid linking to the seven infographic topics
- `/` — landing hub, split into **Your Day** (a prominent card → `/daily`) and **Learn** (the themed topic grid)
- `/daily` — the combined "Your Day" dashboard: live "what's now" routine + tummy-time widget + today's checklist + links to Full Day / routine
- `/learn/:group` — a whole theme group on one page (topics stacked + "on this page" jump nav + prev/next group pager). The hub's Learn area links here. Groups: `foundations`, `connection`, `rhythm` (see `learnGroups`)
- `/topic/:slug` — a single Learn topic on its own page (still used by deep links, the `/daily` links, and the topic pager)
- `/tracker` — full tummy-time session tracker (local-first, syncs to Supabase when signed in)
- `/sleep` — the sleep log: start/stop for a sleep in progress, or both times at once for one already finished
- `/baby` — baby profile (create/edit/delete) + weight/height/head growth monitoring
- `/family` — household sharing: create a family, invite parents, share babies
- `/export` — the printable care report: range + section controls over a live preview, exported via `window.print()`
- `/design-system` — a Liquid Glass design system documentation page

The Learn topics are defined once in `src/sections/registry.tsx` (slug, module, `group`, icon, i18n label/blurb getters, section component). That registry drives the hub grid (grouped by theme via `group` / `groupOrder`), the routes, the nav links, and the pager. Topic content/data lives in `src/data.ts` + `src/i18n.ts` (en + el must stay in sync — `Messages = typeof en`).

### Day programs (`/schedule`)

A **program** is a saved day that applies from a start age in months until the next program begins, so the effective day follows the child as they grow (`scheduleForAge`). The nine built-in sample days live in `dayTemplates` (`src/data.ts`), one per age band birth to three years and beyond; their boundaries are the ages at which the day actually changes shape (a nap is dropped, solids start, a wake window crosses into the next published range), and each is built to the AASM/AAP sleep totals, the age's wake-window range and the WHO movement targets.

**The newborn day is feeds and sleeps, with a bath every other evening** — this family's own day, not the literature's. It plans no tummy time, play, nappy or wind-down moment, so `/tracker` falls back to the age target there.

**A moment can happen every second day.** `ScheduleSlot.alternateFrom` is a date on which it happens; `occursOn(slot, day)` (`src/lib/schedule.ts`) decides, counted in calendar days of the day-cycle. `useLiveSchedule` drops the moment from the days between, so the Day timeline and the reminders never announce it then; `/schedule` always lists it. The editor's repeat button has three positions — every day, every other day with today as one, every other day with tomorrow as the next — because "is today one?" is the only question a caregiver can answer.

**The programs of a child are one list, on the child's account row.** `babies.day_programs` (jsonb, migration 0008) is the source for everybody who can see the baby; `customSchedules` in the store is its copy, kept so every reader stays synchronous and the app opens with no network. `useScheduleSync` (`src/lib/scheduleSync.ts`, mounted once in `Layout`) reads the row for the current child on load, when another child is selected and on each change of `babies` that `liveSync` announces (the other parent saved, or the app came back to the front), and writes an edit 800 ms after the last one. The store records whose list it holds (`scheduleBabyId`) and whether the account has it (`scheduleDirty`): an edit not yet saved is written, not replaced (last write wins, on the whole list); otherwise the account replaces the list, and programs of this device that belong to no child are dropped. Only programs from before this existed are uploaded, once, to a child that has none (`null`; `[]` means "all deleted"). Change the list only through `setCustomSchedules` — it is what marks it dirty; `adoptSchedules` is the sync's. `/schedule` reloads its rows when `scheduleRev` changes. Signed out, or with no child, the list is this device's own. The sync is not in the Playwright suite (it runs signed out); it was checked against a mocked API.

**A changed template does not reach a saved program.** "Create all nine" copies the built-in days into the store. When a built-in day changes in a way its saved copies must follow, add a store migration that replaces only a copy nobody edited (compare `time|type|mins` slot for slot, as v2 does with `LEGACY_NEWBORN_SIGNATURE`), and store the new slots with their `moment` key and empty text.

Two invariants that are easy to break:

- **Slot text is keyed, not positional — and the key survives being saved.** A template slot carries a `moment: MomentKey`, resolved against `fullDay.moments` in i18n. It used to be an array paired by index, so inserting one slot silently re-labelled every moment after it. Add a moment by adding a key, never by lining up two arrays. A *saved* program keeps the key too, and `localizeSlot` re-resolves it on every read: `title`/`detail` are stored as text, which is right for "Dad's turn" and wrong for "Long midday sleep", so a day authored in English used to stay English inside a Greek app for ever. Renaming a row clears its key — from then on the words are the caregiver's. Programs saved before the key existed are recognised by title against **both** catalogues; a title nobody's catalogue claims is left alone.
- **Adding a moment asks when, then what.** The add form opens on `firstFreeTime` — the first real gap in the day, not the end of the array (which on a clock-sorted day is the 02:00 night feed). Presets take that time rather than the one they were written with. Because a new moment files itself into the middle of a twenty-odd row list, every add ends by scrolling to the new row, focusing its name and lighting it briefly; don't add an insert path that skips that.
- **Clock time is the only ordering.** `/schedule` sorts by `sortByClock`, whose day cycle starts at the 06:00 anchor in `src/lib/schedule.ts` — so a 02:00 night feed files at the *end* of the day, not above the morning wake. There is deliberately no drag handle and no ↑↓: a second, hand-maintained order is what let the list and the times disagree. Moving a moment means changing its time. Edits autosave.

**The feed interval is one number, and `/feed` changes it in the program.** `FeedIntervalCard` (detail tier of `/feed`, so nothing is added above "Log feed") shows the interval of the program in effect (`feedIntervalOf`, `src/lib/rhythm.ts`: the median gap between milk feeds) and, on Apply, saves the day that `planFeedInterval` builds through `useSaveSchedule` (`src/lib/useSchedule.ts`). It writes the plan, never the live day; the timeline, the Next feed tile and the reminders follow because they read the plan. The rules of the rebuild:

- **One feed keeps its time and the others are counted from it** (`feedAnchorOf`): the feed after the night when the day has one; else the app's bedtime feed (`moment: 'feedBedtime'`); else the feed after the one odd gap; else the first feed. The number of feeds is the one that fills the day best, and the last gap back to the anchor takes the remainder (2 h 30 is ten feeds and a last gap of 1 h 30). A night with no feed stays a night.
- **The last sleep before a feed is "sleep until the next feed"** and is the only moment that changes length. A moment before it rides after its feed, a moment after it rides before the next feed (the bath before the bedtime feed), each at the same distance and length.
- **A moment with no room is left out and named before Apply** (`dropped`), never saved over silently. Nothing is written until Apply, and Undo puts the programs back while the screen is open.
- **A day with a `meal` has no interval** (`feedIntervalOf` is `null`, the card is not rendered): from about six months the feeds stand between meals and naps that have their own clock. Do not give that day an interval by counting meals as feeds.

Any other screen that changes the plan must also go through `useSaveSchedule`, which marks the list dirty for `scheduleSync` and takes the live-day fields (`planned`, `logged`, `loggedNote`) off.

**Each tool page tunes its own number of the plan, and all three are one card.** `/feed` has the feed interval, `/sleep` the awake time (`AwakeTimeCard`), `/tracker` the planned sessions (`SessionPlanCard`, tummy time under a year and active play after). Each is a `PlanTuner` (`src/components/PlanTuner.tsx`: the fields, the day that Apply will save, Apply, Undo) on `usePlanChange` (`src/lib/useSchedule.ts`); a fourth number is a fourth `PlanTuner`, not a new kind of card. The logic is in `src/lib/rhythm.ts`:

- **The night is not tuned.** A nap is a sleep that starts from 07:00 and before 19:00 (`isNap`). The awake time and the sessions change naps only: nobody keeps a child awake after a feed at 02:00 or plans tummy time before the night.
- **The awake time is from the start of a feed to the start of the nap that runs to the next feed** (`awakeTimeOf`, the median). `planAwakeTime` moves the start of that nap and keeps its end, so nothing else moves, and a nap does not start before the moment before it is over. `planFeedInterval` keeps that distance, so the two numbers do not undo each other. A day with a `meal` has no awake time, as it has no interval.
- **A session takes its time from the nap after it** (`planSessions`). A session that is there keeps its start; when its length changes, the moments that follow it with no pause move with its end as far as the nap. A new session stands at the start of a nap, one for each time awake. A removed session gives the time back. A feed or a meal never moves, a nap gives half of its length at most, and the card says so when the day can not give all that was asked (`planShort`). The card also shows the planned sleep before and after, because that is the one cost.
- **With the length field not touched, each session keeps its own length**: a toddler's three are 90, 105 and 120 minutes, and a change of the count must not level them.
- **A new session carries a `moment` key** (`tummyFirst`…, `activeMorning`…) while one is free, so its words follow the language of the app.

**The day program governs the tracker.** `/tracker`'s console is scaled by the sessions the caregiver's own day plans (`useSchedule()` — `tummy` slots, or `active` from twelve months): "done" means the plan filled, the bar's blocks are the plan's sessions, and the readout counts to the plan's total. The age-derived target (`activityTargetForAge` — the AAP ramp under a year, the WHO's 180 min after) governs only when the day plans nothing of that kind, and it still governs the tiles, the week chart and the streak. It judges *the plan* on `/schedule`, next to the day being authored — which is the only place the plan can still be changed. Scaling the console by both was what made the newborn day announce the target met with two of its three planned blocks still empty.

**A sleep is an interval; a feed is an event.** That is the whole shape of `/sleep` and why it carries a running state the feed log does not: a feed is stamped at a moment, a sleep has a start you know when it happens and an end you only learn later. Both ways in are first-class — start it at bedtime and stop it in the morning, or log the finished night with both times, which is what you actually do for a night nobody was awake to time. **A sleep belongs to the day it *started*** (`useSleepLog`): a night running 21:00–06:30 counted against the calendar day each half falls in would report every family as sleeping half as much as they do, twice. Night vs nap is **derived from the clock and never stored** — it is a caption, and every number on the page counts minutes, so if the rule is wrong it is wrong in the label and nowhere else.

**An average is over the days that have a log, and not over today.** `/feed`'s averages card (`feedAverages`, `src/lib/feedStats.ts`) shows volume per day, feeds per day and volume per feed for a week or a month. Dividing by the length of the period would tell a family that began logging on Monday that their baby drinks a seventh of what it does, and today is not over, so it is used only when it is the one day there is; the caption under the chart says which days were counted. `/feed` asks `useFeedLog` for thirty days (its third argument); every other reader keeps seven.

**Logs are scoped to one baby.** Reads used to ignore `baby_id` while writes carried it, so a second child's sessions and feeds counted as the first's. `listSessionsSince` / `findOpenSession` / `listFeedsSince` / `listSleepsSince` / `findOpenSleep` all take a baby now, and the local lists filter the same way — **including `useReportData`**, which omitted it longest: with no id the server query means *rows belonging to nobody*, so every signed-in household's `/export` report stated zero feeds and zero tummy time on the one page meant to be handed to a doctor. Rows with no `baby_id` are a legacy bucket that drains, since every new row is stamped. Both hooks ignore stale responses — `babyId` arrives asynchronously, so an unscoped load is always in flight beside the scoped one and used to win.

The tracker reads the day program too. `/tracker`'s target is age-derived (`activityTargetForAge` — the AAP ramp under a year, the WHO's 180 min from the first birthday), but the sessions the caregiver's own day *plans* come from `useSchedule()` — the `tummy` slots, or `active` from twelve months. The console's bar is drawn in *sessions*, not minutes: one section per planned session, each as wide as that session is long, filled as you log them and outlined while still to come. It states both totals, because they can disagree — the newborn sample day plans 15 min against a 5 min target, and while the two lived on separate pages nothing said so.

**The installed app opens on `/feed` on a phone** (`src/main.tsx`, before the router): only the launch, once a session, below `lg`, and only installed (`display-mode: standalone` or the manifest's `?source=pwa`). A browser tab, a desktop and the Today tab are not changed, so the Playwright suite does not see it.

**The phone's home screen is a glance.** Below `lg` the moment card shows what is now, then `DayGlance` (`src/components/DayGlance.tsx`: last feed, next feed from `nextFeedOf`, asleep or awake — each cell links to its log), then what is next and the moment's logger. The live moment's description, the tips (`#moment-tips-toggle`) and the past-sleep form (`#day-past-sleep`) are folded there and open from `lg`; the tips heading stays visible because some are safety rules. Where a breakpoint changes what an element *is* (a heading that is a button on a phone), use `useIsWide()` (`src/lib/useMediaQuery.ts`) and do not render the other form — a CSS-hidden copy of the day's times is the first match for every test that looks a time up on the page. Layout-only differences stay in `lg:` classes. The card of the day is headed by its title alone there: `Timeline` renders its "Jump to now", the Edit link and the note about a moved day (`#day-shift-note`) from `lg` only. The moment card keeps its own "Jump to now" at every width, so there is always a way back.

**The day follows the last entry.** `useLiveSchedule(now)` (`src/lib/useLiveSchedule.ts`) is the program from `useSchedule()` moved by `shiftScheduleToLog`: the newest feed, sleep or tummy log of the current day-cycle is matched to the nearest planned moment of its kind, and the day is rebuilt around it. **A finished log finishes its moment**: a feed just logged is over, so the moment *after* it starts at the log and is "now" at once (a pause of up to 15 planned minutes is slack and closes); a sleep or session still running starts at the log and stays "now". A moment the log interrupted is cut at the log, one it overtook is dropped. **The past is what was logged**: earlier logs of the cycle are moments of their own (`logged: true`, marked on the timeline) and replace the planned moments of their kind before the newest log; a kind nobody logged keeps its plan, cut where a logged moment starts inside it. A logged moment carries the log's own numbers (`loggedNote`: "15:02 · Bottle · 120 ml" — the stamp, the method, the amount — or "1h 20m" for a sleep or a session, whose range is already the real one), worded in `useLiveSchedule` and shown under the time range; a log within five minutes of its plan moves nothing but is still marked. A log from the current minute counts at once — `now` ticks rarely, so comparing against it left the day unmoved for up to a minute after the tap. **The next feed has one source**: `nextFeedOf(live, plan, now)` (`src/lib/schedule.ts`) — the first feed on the live day that nobody logged, after the last one somebody did; overdue is "now", never skipped. `/feed`'s Next feed tile reads only that. It used to add the program's median gap to the last feed, which disagreed with the timeline as soon as a sleep was the newest log; do not give any screen its own sum. The newest entry is the single source of truth — there is no upper limit on the shift, and each log re-anchors against the *plan*, never against the previous shift. The Day dashboard and the reminders read the live day; `/schedule` and `/tracker` read the plan, so a shifted time can never be saved into a program. Every log hook announces its changes through `logSync.ts`, because each mounted copy keeps its own list — without it the schedule beside the form stays where it was until a reload.

**A logger belongs to an activity kind, or it is unreachable.** The Day dashboard's tool zone is this app's central promise: at 12:30 the moment card shows the feed, and the feed form is *inside it* — you never navigate to log the thing you are doing. That promise is kept by two mappings that must agree, and both are exhaustive by type so neither can be forgotten:

- **`dayActivityMeta[kind].tool`** (`src/components/dayActivity.tsx`) — the link out to the full widget page, or `null`.
- **`momentWidgets[kind]`** (`src/pages/Day.tsx`) — the widget rendered *in* the moment card, typed `Record<DayActivity, … | null>`, so adding a `DayActivity` fails the build until you say what logs it and `null` is a decision rather than an omission.

So: **shipping a logging page means wiring it to every activity kind it logs, in the same change.** A page that exists but has no kind pointing at it is a page the caregiver can only reach by leaving the moment it belongs to — which is exactly how the sleep log shipped, as a route the dashboard had no branch for. `sleep` points at `/sleep`, `feed` and `meal` at `/feed`, `tummy` and `active` at `/tracker`; `play`, `care` and `wind` are `null` because nothing logs them, and the topic's guidance stands in. **Wind-down is `null` on purpose**: it carried the sleep console because it ends in a sleep, but that sleep has its own moment half an hour later, and a timer started here would record the bath-and-lullaby half hour as sleep — the card announced "0min slept today" over a routine that is not sleep at all.

**Every moment card is tool *then* tips, for all nine kinds.** `momentTips[kind]` (`src/pages/Day.tsx`) is the third exhaustive `Record<DayActivity, …>` — a heading and a set of title-then-sentence points, rendered by `MomentTips` under the widget with a rule above it, by `MomentTool` rather than by each widget. The safe-sleep rules used to hang off `SleepWidget`, so the app's one piece of "while you are doing this, here is what matters" reached exactly one of nine activities and the other eight ended at a logger or a one-line blurb. **The tips add no strings**: every list is already written, sourced and translated for the Wiki topic the activity maps to (`dayActivityMeta[kind].wiki`) — `feeding.cues*` for a feed, `soothing.practices` for wind-down, `bathing.safety` for care. Authoring dashboard-only copy here is how the two start to disagree, and `design.spec.ts` asserts the headings verbatim to catch it. `safety: true` swaps the lamp for the shield, and is for directives, not advice.

**A widget that appears on both a page and the dashboard is one component, not two.** `/feed` and `/daily` share `FeedProgress` + `AddFeedForm`; `/tracker` and `/daily` share `TummyConsole`; `/sleep` and `/daily` share `SleepConsole` + `AddSleepForm`. Each takes a `compact` prop for the dashboard, and that prop is a *density* switch only — smaller type, a shorter caption. If the two screens would say different things, that belongs in the caller. The tummy pair spent a while as two different instruments (a session bar on the page, a progress ring with its own clock and labels on the dashboard), which is exactly the drift this rule exists to stop.

**What another device writes arrives without a reload.** `useLiveSync` (`src/lib/liveSync.ts`, mounted once in `Layout`) holds one Supabase Realtime channel for the signed-in account, with a `postgres_changes` listener for each table in `LIVE_TABLES` — `feed_logs`, `sleep_logs`, `tummy_sessions`, `baby_measurements`, `babies` — which migration 0009 puts in the `supabase_realtime` publication. Row-level security decides who receives a change; there is no new policy. Three rules:

- **An event is a signal, never data.** The payload is not read. A reader subscribes with `useRemoteChanges(table, reload)` (`onRemoteChange` outside React) and reads its own list again, with its own child and window. So a DELETE (which carries an id and nothing else), a late event and this device's own write coming back are all the same harmless case. Do not patch a list from a payload.
- **Coming back reads everything again.** A phone suspends the socket of an app in the background, and Realtime has no history. When the app comes to the front, the network returns or the channel joins again, `liveSync` announces "everything" (`null`). This is also what keeps the app correct where the migration was not applied. Do not add a `visibilitychange` listener to a reader; subscribe to its table.
- **A remote reload is quiet.** No loading state and no skeleton: nothing the person did started it (`useReportData`'s `load(true)`, `/baby`'s `reloadRemote`).

A new shared table needs all three of: the publication (a migration), `LIVE_TABLES`, and a `useRemoteChanges` in each reader. `logSync.ts` stays what it was — the copies of a hook on *this* device — and the two are separate on purpose. The tummy timer is the one reader that needs more than its list: it lives in this device's storage, so `syncRemote` in `useTummyTracker` starts it for a session the other parent started and stops it only when the row it followed is no longer open. `checklist_entries` and the household tables are not live: the first is one person's, the second changes a few times in a family's life. Migrations reach the hosted project through the dashboard's SQL editor, so 0009 must be run there once.

Shared daily logic is hook-first: `useDailyChecklist` (checklist + streak + sync), `useTummyTracker`, `useSleepLog`, `useFeedLog`, `useBabies`, `useHousehold`, `useBabyAge` (age-band highlighting). Both the `/daily` widgets and the standalone sections/pages reuse these — don't duplicate the state.

## Stack

- **Vite + React 18 + TypeScript** (strict mode; `noUnusedLocals` / `noUnusedParameters` are on — unused imports fail `npm run build`)
- **Tailwind CSS v4** via `@tailwindcss/vite` plugin — CSS-first config lives in `src/index.css`; there is no `tailwind.config.*` file
- **shadcn/ui** (style `base-nova`, base-ui primitives) — components are vendored source in `src/components/ui/`, configured by `components.json`, added with `npx shadcn@latest add <name>`
  - `cn()` utility: `src/lib/utils.ts`
  - Path alias `@/` → `src/` (see `vite.config.ts` and the tsconfig files)
- **`@dimitrisafendras/liquid-glass`** — the Liquid Glass material, an **external package** pinned to a git tag (see "Liquid Glass" below). Not editable from here
- **shadcn MCP server** configured in `.mcp.json` — use it to browse/search/install registry components
- **zustand** — single global store at `src/store.ts`
- **react-router-dom** — routing; `src/App.tsx` holds the `<Routes>`, pages live in `src/pages/`
- **chart.js + react-chartjs-2** — all charts go through `src/components/charts.tsx`
- **lucide-react** — all icons

## Structure

| Path | Purpose |
|---|---|
| `src/pages/` | Route components (`Day.tsx` = home split view, `Wiki.tsx` / `WikiTopic.tsx`, `Tracker.tsx`, `FeedLog.tsx`, `SleepLog.tsx`, `Baby.tsx`, `Family.tsx`, `Export.tsx`, `Auth.tsx`, `DesignSystem.tsx`) |
| `src/components/report/` | `ReportDocument` — the `/export` document. It is **both** the on-screen preview and the printed page; never add a second print-only layout. It carries its own light tokens (`.report-document` in `index.css`) and pins its charts with `scheme="light"`, because chart.js paints from JS values a print stylesheet cannot reach. Printing is isolated by the `@media print` block in `index.css`, which hides the whole page and un-hides `#report-document` alone — so new app chrome never leaks onto paper and needs no `print:hidden` annotation |
| `src/components/` | Shared app components — `FactList` (a titled list of points inside one surface — see `src/sections/`), `Layout` (app shell), `SideNav` (desktop rail) / `NavBar` (mobile bar) / `BottomNav`, `SettingsMenu`, `AuroraBackground`, `PageFrame`, `WidgetPage`, `SectionHeader`, `StatTile`, `AgeBadge`, `ProgressRing`, `ActivityLink` (every link out of a moment — the timeline's Wiki chip and the dashboard's tool links are one component in the activity's own hue), `ErrorBoundary` (mounted above the router in `main.tsx` — an SPA render error otherwise leaves a blank page that still returns 200), `dayActivity`, `charts.tsx` |
| `src/components/ui/` | Vendored shadcn primitives. These are **owned source, not a dependency** — edit them directly to extend variants/behavior |
| `src/sections/` | The Wiki topic sections (registry-driven, rendered on the Wiki topic pages). **A card is for an object you compare — an age band, a stat. A list of points is a `FactList` inside one card**: half of these were grids of four-to-six identical mini-cards, each holding an icon chip, a four-word title and one sentence, which made a six-point list read as six things to weigh and ran the interaction topic to eight phone viewports. Colour here is semantic only (`statusTone` — success/warning/danger); the `scheduleTone` table that gave age bands and day blocks a hue each is gone, because nothing let a reader decode it and six at once hid the colours that do mean something |
| `src/design-system/docs/` | Sections rendered by the `/design-system` route. These document *this app* — its shell, its widget-page rhythm, its control scale — as much as the glass material, which is why they stayed when the material left (see "Liquid Glass") |
| `src/data.ts` | All infographic content/data |
| `src/store.ts` | zustand store — `dark` / `toggleTheme`, `palette` (`'blue' | 'red'`) / `setPalette`, `navCollapsed` / `toggleNav` (sidebar), `navOrder` (the person's order of the navigation — write it with `saveNavOrder`), `customSchedules` (the day programs — a copy of the child's account row, see "Day programs"), latency simulator state, checklist state |

## Liquid Glass (external design system)

The glass material lives in its own public repo — **[dimitrisafendras/liquid-glass](https://github.com/dimitrisafendras/liquid-glass)** — and is consumed here as a git dependency pinned to a tag:

```json
"@dimitrisafendras/liquid-glass": "github:dimitrisafendras/liquid-glass#v0.2.0"
```

It ships TypeScript source and builds itself on `npm install` (a `prepare` script), so there is no committed `dist` to go stale — and no `--ignore-scripts` anywhere in CI, or the package arrives unbuilt.

**Nothing the package owns is duplicated here.** If you find yourself writing a glass component, a `cn`, or a palette value in this repo, it already exists over there:

| The app has | Because |
|---|---|
| `src/lib/utils.ts` | A one-line re-export of the package's `cn`. The path must stay — `components.json` names it as the `utils` alias, so every primitive `npx shadcn add` generates imports from it |
| No `[data-palette]` blocks | They come from `palettes.css` (below). `src/index.css` keeps only the neutral base |
| No chart hex table | `charts.tsx` reads the ramps off `palettes` in the package's tokens; chart.js needs literal colors, so it looks up a ramp *step*, never a copied hex |

- **Import from the package**, never from a local path: `import { GlassSurface, GlassNav, GlassButton, GlassToggleGroup, GlassScrollArea } from '@dimitrisafendras/liquid-glass'`. Design tokens are on the `/tokens` subpath.
- **Two stylesheets, imported once each in `src/main.tsx`** — `styles.css` (the material) and `palettes.css` (the accent roles per theme × palette). Never re-import either per component.
- **Tailwind must be told the package exists.** `src/index.css` carries `@source "../node_modules/@dimitrisafendras/liquid-glass/dist"`. Tailwind v4 skips git-ignored directories when it scans for sources, so without that line the package's utility classes are silently never generated and the whole nav layer renders unstyled. Don't remove it.
- **The neutral base is still this app's** — `--background`, `--foreground`, `--card`, `--popover`, `--border`, `--muted`, `--destructive`, `--success`, `--warning` live in `src/index.css`. `palettes.css` deliberately overrides only the five accent roles, so the two compose rather than fight.
- **To change a glass component or a palette value, change it in the other repo**, tag a release, and bump the `#v…` ref here. Editing anything under `node_modules/` is not a fix.

## Theming

Theming is a **dual axis**: theme (light/dark) × palette (soft blue "boy" / soft red "girl").

- `App.tsx` has an effect that reads the store and sets `data-theme`, the `.dark` class, and `data-palette` on `<html>`
- the neutral shadcn CSS variables live in `src/index.css`
- the `[data-palette='blue']` / `[data-palette='red']` blocks that override `--primary`, `--accent`, `--ring` (each with light and dark values) come from `@dimitrisafendras/liquid-glass/palettes.css` — **not** from `src/index.css`. Change a palette in that repo and release it
- Tailwind's `dark:` variant is a custom variant (defined in `src/index.css`) that matches both `.dark` and `[data-theme='dark']`

When adding UI, always test both palettes × both themes (4 combinations).

**A tool page wears its activity's hue.** While `/feed`, `/sleep` or `/tracker` is open, `App.tsx` sets `data-tool` on `<html>` and the `[data-tool]` blocks in `src/index.css` replace the palette's five accent roles with that activity's hue from `dayActivityMeta` — cyan, indigo, lime. It is on `<html>` rather than the page so that portalled popovers are tinted too. **The Today page wears the hue of the moment it is showing** — it reports that activity through `dayTool` in the store, and all eight kinds have a `[data-tool]` block. Every other page keeps the palette. **The hue changes in one frame.** It was a 700 ms transition of the five accent roles on `:root`; they are inherited, so each frame restyled the document and repainted the blurred aurora, and a page change lagged and flickered on a phone. Do not put a transition on a colour token of `:root`. `App.tsx` sets `data-tool` in a layout effect, so the first frame of a page has its own colour. Token classes (`bg-primary`, `text-primary`) therefore pick the hue up for free; a tool page needs no raw palette class.

**Date and time are two fields, and the time is a clock dial.** `DateTimePicker` renders a date field (calendar) beside a time field (`TimeClock`, an Android-style dial: tap or drag the hour, then the minute, then OK). `id` is the date field; the time field is `${id}-time`. `TimePicker` opens the same dial. Nothing commits until OK, so tests use `pickHour` from `tests/helpers.ts`. **A picker popup is `<PopoverContent keepInView>`**: the dial is 450px tall, and a popup that fits neither above nor below its trigger was put where it overflowed least, so a phone lost the first row or the OK button off the screen. With `keepInView` the popup slides along its side until it is in the viewport (over the trigger if it must) and is capped at the viewport's height. On a screen too short for the stacked dial (the `short:` variant in `src/index.css`: a phone on its side) the readout and the buttons stand beside the dial. `logs.spec.ts` holds both sizes to it.

## App shell & page frame

- `Layout` is the shell. Navigation has **two forms, one per breakpoint**: the `SideNav` glass rail from `xl` up (slim icon rail by default, expandable to labelled rows — the choice persists via `navCollapsed` in the store), and the floating `NavBar` (collapsed to a hamburger) + `BottomNav` tab bar below `xl`. There is no footer.
- **The navigation is in the person's order.** `navDestinations` (`src/lib/appAreas.ts`) is the one list of destinations; `useNavItems()` / `useBottomTabs()` (`src/lib/navOrder.ts`) return it in the order saved in `navOrder` (store, a list of paths; empty = default; a destination the order does not name keeps its default place after the named ones). The rail, the phone menu and the bottom tab bar all read it — do not spell the list out in a component again. The **Reorder menu** button turns the rows into handles (`useReorder`: drag, or arrow keys; the drop target comes from the slots measured when the drag began, never from the element under the pointer, which is mid-slide). Write the order only through `saveNavOrder`: it also saves it to the Supabase account (`user_metadata.nav_order`, no table and no migration), and `useNavOrderSync` (mounted once in `Layout`) takes the account's order on sign-in, on load and when the app comes back to the front. The sync is not covered by the Playwright suite (it runs signed out); it was checked against a mocked auth API.
- **The height model and the navigation switch at different breakpoints, deliberately.** From **`lg`** the shell is exactly **one viewport tall and never scrolls itself** (`lg:h-svh lg:overflow-hidden`); the content column scrolls (`#app-scroll`, see `APP_SCROLL_ID`). A page that fills the column (the Day dashboard) therefore keeps a stable height and scrolls **inside its cards**; long documents scroll the column. Below `lg` the document scrolls normally. Anything that resets or measures scroll must handle the column, not just `window`.
- The height model must not drift back to `xl`: the Day dashboard switches to its two-column, fills-the-height layout at `lg` and uncaps its inner scroll areas there. When the shell only fixed the height at `xl`, every landscape tablet (1024–1279px) laid out for a height nothing provided — the cards grew to full content and the page ran to ~4 viewports. If you change one breakpoint, change both.
- `AuroraBackground` is mounted **once** in `Layout`: a fixed, palette-tinted, slowly drifting aurora behind everything. **It drifts only on a wide screen with a mouse** (`DRIFT_MEDIA`); on a phone or a tablet it stands still, because the drift held the whole app near 18 frames a second there. Pages must not add their own background glow, and nothing in the shell may create a containing block for `position: fixed` (no `transform`/`filter`/`contain` on an ancestor).
- **`PageFrame` is the one page frame** — `max-w-6xl`, `page-px`, `py-10`, `gap-8`, plus the canonical header row (`SectionHeader` + optional `aside`) and an optional full-width `toolbar` under it. Every route uses it (`WidgetPage` is built on top of it); `/signin` is the only sanctioned width exception (`className="max-w-md"`). Never hand-roll a `<main>` frame in a page — that is what made titles and card edges jump by up to 256px between routes.

## Widget page pattern (glance → input → detail)

**Every logging page is a widget page** — any page whose job is "check one thing, then record one thing": `/tracker`, `/feed`, `/sleep`, `/baby`, and any new one. (`/daily` and `/routine` are dashboards, not widget pages.) A widget page always reads top-to-bottom in three tiers:

1. **glance — the four quick tiles, nothing else.** Where am I right now, in one glance: a `WidgetStatGrid` of `StatTile`s. Read-only; no hero visuals, no forms, history or charts — the input is the page's most important thing, so the tiles are all that may stand above it.
2. **input — the one thing you came to do.** Start the timer, log the feed, add the measurement. Sits directly under the tiles. The tier's eyebrow names the action, so the card inside carries **no title of its own**; a hero visual that belongs with the action (the tracker's session bar) lives *inside* this card, with its control.
3. **detail — extensive info.** History lists, charts, guidance, profile editing and destructive actions. Everything you read rather than answer.

Build it with `WidgetPage` (`src/components/WidgetPage.tsx`), which takes the tiers as **slot props** (`glance` / `input` / `detail`) so the order can't be got wrong, adds the tier eyebrows and divider, and delegates the page frame itself to `PageFrame`. Never hand-roll that frame in a page.

- `toolbar` — full-width context switcher under the header (e.g. which baby).
- `aside` — small trailing header content (e.g. `AgeBadge`).
- `children` — **only** for states that precede the rhythm: loading skeletons, sign-in gating, first-run forms.
- **On a phone a logging page ends at its button: no scroll to add.** On a 360x640 screen "Log feed", "Start sleep", "Log sleep" and "Start session" are above the tab bar (`logs.spec.ts` holds the first, second and fourth to it). What buys the room, all below `sm` and all in classes: a `StatTile` is a compact cell (a 12px icon, an 11px label in sentence case, the value at `text-lg`; 56px a tile, as a `DayGlance` cell) in a grid with a 6px gap; the blocks of the page stand 12px apart; the label of the input tier is `sr-only`; the input card has 12px of padding; in the feed and sleep forms the labels a field makes obvious are `sr-only` and the optional note is an icon at the end of the time row. From `sm` nothing of this applies. Before you add a row above one of those buttons, measure the page at 360x640.
- A `StatTile` takes a clock time that belongs to its value as `at` ("3h 7min" + `at="14:27"`), not inside `unit`: `at` wraps under the value when the tile is narrow and is never cut.
- Inside a tier: `WidgetStatGrid` (stat row), `WidgetCard` (titled block, optional `icon` / `meta` / `footer`), `WidgetSplit` (a list beside its chart).
- Tiers are opaque content surfaces (shadcn `Card`) — never the glass material.

Documented on `/design-system` under **Patterns** (`src/design-system/docs/PatternsSection.tsx`) — update that section when the pattern changes.

## When to use which technology

- **Design system first (respect the DS)** — always reach for an existing shared component before writing markup: shadcn primitives in `src/components/ui/*`, the Liquid Glass components from `@dimitrisafendras/liquid-glass`, and the shared app components in `src/components/*` (`PageFrame`, `WidgetPage`, `SectionHeader`, `StatTile`, `AgeBadge`, `ProgressRing`, `GlassScrollArea`, charts, …). If a component almost fits but lacks a variant or behavior, **extend that component** (it's owned source) rather than hand-rolling a one-off. If a pattern is used on more than one screen (stat tiles, scroll regions, page headers, empty states), **extract it into a shared component** instead of duplicating it per page. Never reintroduce a bespoke version of something the DS already provides.
- **shadcn primitives (`src/components/ui/*`)** — default for all standard UI: buttons, cards, form controls, overlays, etc. Never hand-roll a raw `<button>` or `<input>` when a primitive already exists.
- **Control sizes — one scale, one size per row.** Every control (`Button`, `Input`, `NumberInput`, `DatePicker`, `TimePicker`, `DateTimePicker`, `Toggle`/`ToggleGroup`/`ChoiceGroup`/`SegmentedGroup`) takes the same three sizes — `sm` / `md` / `lg` — and at a given size they are **exactly the same height**. The scale is defined once in **`src/components/ui/control-size.ts`** (`sm` 36→28px, `md` 44→32px, `lg` 48→40px; mobile-first, so `md` meets the 44px touch minimum on phones). Rules: give every control standing side by side in a row the **same** size; make one stand out with its **`variant`**, never by being taller; never patch a height with a `className` (`h-10`, `sm:h-9`) — if a size is wrong, fix the scale. `default` is the legacy alias of `md` (~60 call sites); new code says `md`. **The corner is part of the scale too** — every control takes its radius from `controlSizes[size].radius`, so a `SegmentedGroup` track, an `Input` and a `Button` standing in a row share one shape; `SegmentedGroup`'s thumb and items take the concentric inner radius (`rounded-sm` = the track's radius less its own padding), and its items reclaim that padding as tap area with an `after` layer, because the scale puts the 44px touch height on the *track*. There are no capsule controls left in a field row — `Toggle`'s `pill` variant is a fill, not a shape. **The button that logs is `variant="cta"` at `lg`, on a row of its own** ("Log feed", "Log sleep", "Start sleep", "Start session"): the fill of `default` plus weight and a glow in the accent. It is the one filled button of its card, full width on a phone and `sm:min-w-64` from `sm`; because it has the row to itself it does not break the one-size-per-row rule. Do not put `cta` beside a field, and do not add a second filled button to that card: the feed form's repeat ("Repeat Bottle · 120 ml" — the method, then the amount, so it says what it logs) is `secondary` at `md`, on a row of its own under "Log feed". `Button`'s `xs`/`icon-xs` are deliberately off-scale dense chips — never put one in a row beside a field. The Liquid Glass nav layer (`GlassButton`, `GlassToggleGroup`) keeps its own chunkier scale; it never shares a row with a field.
- **Liquid Glass material (`GlassSurface` / `GlassNav` / `GlassButton` / `GlassToggleGroup`, from `@dimitrisafendras/liquid-glass`)** — only for the floating navigation/control layer (nav bars, floating toolbars, capsule controls), per Liquid Glass guidance. Never use the glass *material* for content surfaces, and never stack glass on glass. (`GlassScrollArea` is a content utility — a scroll viewport with edge fades + a frosted self-hiding scrollbar — not a glass material surface; use it for any in-card scroll region.)
- **Plain Tailwind + semantic HTML** — layout, typography, one-off decorative elements only. If it's reusable, promote it to a shared component (see "Design system first").
- **Bullets** — one list marker, `BulletList` (`src/components/BulletList.tsx`). The app had three: a real dot span, a typed `•` glyph sitting on the text baseline, and the browser's `list-disc` whose size, colour and indent are the user agent's. `dotClassName` is for a list whose colour **carries meaning** — semantic (the hunger vs fullness cues on `/wiki/feeding`) or an identity the rest of the surface already wears (a moment card's tips take that activity's hue from `dayActivityMeta`, as its mark, rail, halo and links all do; `--primary` there was the one element tracking the *palette* on a card that tracks the *activity*). Everything else takes the accent.
- **A field wrapper is `flex flex-col gap-*`, never `space-y-*`.** base-ui renders a popover's focus guards as `position: fixed` spans *beside* the trigger, inside the field's own wrapper. Tailwind's `space-y-*` keys off `:last-child`, so the moment those guards appeared the real control stopped being the last child, picked up a 6px margin, and the field grew — pushing every field after it down the row while the caregiver was mid-tap. `gap` is only drawn between *flex items*, and an out-of-flow span is not one. This applies to any wrapper holding a `DatePicker` / `TimePicker` / `DateTimePicker` / `Popover` / `Select`; `design.spec.ts` opens one and asserts the row's `offsetHeight` is unchanged (layout-relative, because opening a popover scrolls the page on a phone).
- **Every history is `HistoryList`** (`src/components/HistoryList.tsx`) — newest first, grouped by day with Today / Yesterday / the date, inside one capped `GlassScrollArea`. `/tracker` had this; `/feed` and `/sleep` each listed *today only* and grew with it, so a feed at 23:50 or a night that ran to 06:00 left the page at midnight and a newborn's eight feeds pushed the chart and the guidance off the bottom of a phone. `at` is the instant that decides the day — for a sleep the **start**, so a night files under the day it began. The rows stay the caller's: three different facts with three different edit forms, sharing only the shape of the list around them.
- **Selection must not animate geometry.** Selecting a step on the Day timeline grows the cell, its padding and its mark *while* the timeline smooth-scrolls to centre it — so anything geometric in a `transition-*` list puts a moving target under that scroll, and the mark (which has never been transitioned) snaps while the card glides. Colour, border and shadow animate; width, padding, margin and font-size do not. `design.spec.ts` asserts it on computed style, because headless Chromium does not animate `scrollIntoView` and cannot see the jank itself.
- **Color** — always use shadcn token classes (`bg-background`, `text-muted-foreground`, `bg-primary`, `border-border`, ...) so both themes and both palettes work correctly. Raw Tailwind palette classes (e.g. `bg-red-500`) are only for semantically fixed colors like success/warning/danger.
- **State** — zustand for anything shared across components/routes (theme, palette, checklist, simulator). Local `useState` for everything component-local. Don't add a new state library.
- **Charts** — chart.js via `react-chartjs-2` for any chart; pull theme-aware colors from the store's `dark` flag via `useChartColors` in `src/components/charts.tsx`.
- **Icons** — lucide-react only.
- **A missing value in a log form is a question, not an error** — when the caregiver presses the log button and a value is absent (the amount of a feed, all three numbers of a measurement), open `MissingValuesDialog` (`src/components/MissingValuesDialog.tsx`, on the `Dialog` primitive in `ui/dialog.tsx`): a title that is a question, the field, and the same button to finish. Do not mark the field `invalid`, do not disable the log button, and do not save silently with a hole. Pass `onSkip` only where the log is valid without the value (a feed is; a measurement with no number is not). `invalid` stays for a value that is present but wrong (a sleep that ends before it starts).
- **A number field has one notation, and both `.` and `,` are its decimal point.** `NumberInput` is pinned to `en-US` with no grouping. Base UI reads the text in the *browser's* locale when it is given none, so on a phone set to Greek "7.25" was saved as 725 kg (the dot is the thousands separator there) and in an English browser "7,25" was. A typed comma becomes a dot in the capture phase, before the field reads it. Do not pass a `locale` or a grouped `format` to a field that takes a measurement. `startFrom` is where the caps start on an empty field (the last value, not 0).
- **A measurement field left empty keeps its last value** (`/baby`, `lastValues` in `src/pages/Baby.tsx`): the newest value on or before the row's date, shown as the placeholder before the save. With all three empty nothing was measured, and `MissingValuesDialog` still asks. Each growth chart is drawn over the rows that have its own value, so a row from before this rule, with one measure alone, does not cut the other line short.
- **Units — SI only, no exceptions.** Every quantity the app shows or stores is metric: **ml** (volume), **g / kg** (mass), **cm** (length), **°C** (temperature), **min / h** (time). Never add an imperial unit — not as the primary value, not as a parenthetical conversion, not "for US readers". That means no `oz`, `fl oz`, `lb`, `inch`/`"`, `ft`, `°F`. This applies to i18n strings in **both** locales, `src/data.ts`, chart axes, input labels/placeholders, and `unit` props. There is no unit-preference setting and none should be added.
- **New dependencies** — check the shadcn registry for an existing component before adding a new npm UI package.

## Commands

```
npm run dev       # Vite dev server
npm run build     # tsc -b && vite build — this is the verification gate; run it after any non-trivial change
npm run preview   # preview the production build
npm test          # Playwright end-to-end suite (chromium + mobile); starts the dev server itself
npm run test:ui   # the same suite in Playwright's watch UI

./scripts/dev-stack.sh up     # Docker + local Supabase, seeded (idempotent)
./scripts/dev-stack.sh test   # the same, then the whole suite incl. the signed-in specs
./scripts/dev-stack.sh reset  # wipe the local database, re-apply migrations + seed

npm run stack:up              # the same script through `scripts/dev-stack.mjs` — use
npm run dev:local             # these on Windows, where cmd.exe cannot run a .sh and a
npm run test:local            # bare `bash` is often WSL's launcher, not Git Bash
```

Tests live in `tests/`; **`tests/README.md` is the test plan** — what each spec
covers, what is deliberately not covered, and the conventions for adding one
(seed state before `goto`, `hideOverlays` for the fixed banners, `openSettings`
because both navigations are in the DOM at every width).

### The local stack

`npm test` runs signed out, which is most of the app but not the half where its
worst bugs have lived. `tests/signed-in.spec.ts` covers that half and needs a
database: **`./scripts/dev-stack.sh test`** brings up Docker and a local
Supabase seeded from `supabase/seed.sql`, and points the dev server at it by
exporting `VITE_*` inline — Vite gives inline vars priority over `.env.local`,
so the hosted credentials on disk are never touched or overwritten. Without a
local stack those specs skip themselves, and the gate is *"is the URL
localhost"* rather than *"is Supabase configured"*, so they can never run
against the hosted project.

The fixture is two parents sharing a household and two children straddling the
first birthday — the age where the app changes what it measures. The stack
listens on **544xx**, not the Supabase defaults, because another local project
on this machine holds those; the offsets live in `supabase/config.toml` and are
read back with `supabase status -o env`, never re-typed.

`.claude/skills/dev-stack/SKILL.md` documents the rest, including how to tell a
load flake from a regression — this machine turns a 30-second suite into 45
minutes under load and fails a *different* handful of tests every run, always on
timeouts rather than assertions. `dev-stack.sh test` re-runs failures serially
and says which of the two it was.

## Deployment

- Hosted on **GitHub Pages** at `https://dimitrisafendras.github.io/early-development-architecture/`.
- Deploys automatically on every push to `main` via `.github/workflows/deploy.yml` (build → upload → deploy-pages).
- `vite.config.ts` sets `base: '/early-development-architecture/'` and the router gets `basename={import.meta.env.BASE_URL}` in `src/main.tsx` — keep both in sync if the repo is ever renamed.
- SPA deep links (e.g. `/design-system`) work via the `404.html` fallback the workflow copies from `index.html`.
