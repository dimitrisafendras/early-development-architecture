import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Baby as BabyIcon, Trash2, Ruler, Weight, Pencil, Check } from 'lucide-react'
import { ChoiceGroup } from '../components/ChoiceGroup'
import { SegmentedGroup } from '@/components/ui/segmented-group'
import { EmptyState } from '../components/EmptyState'
import { StatTile } from '../components/StatTile'
import { WidgetPage, WidgetCard, WidgetStatGrid, WidgetSplit } from '../components/WidgetPage'
import { GlassScrollArea } from '@dimitrisafendras/liquid-glass'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { NumberInput } from '@/components/ui/number-input'
import { MissingValuesDialog } from '../components/MissingValuesDialog'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { GrowthChart } from '../components/charts'
import { useBabies } from '../lib/useBabies'
import { useRemoteChanges } from '../lib/liveSync'
import { useHousehold } from '../lib/household'
import { useFieldLabels } from '../lib/useFieldLabels'
import { formatDateKey, useDateLocale } from '../lib/dates'
import { ageInMonths, todayKey } from '../lib/schedule'
import {
  listMeasurements,
  addMeasurement,
  updateMeasurement,
  deleteMeasurement,
  type Measurement,
  type Baby as BabyRecord,
} from '../lib/db'
import type { Palette } from '../store'
import { useT } from '../i18n'

export default function Baby() {
  const t = useT()
  const {
    babies,
    currentBaby,
    currentBabyId,
    setCurrentBabyId,
    createBaby,
    updateBaby,
    deleteBaby,
    ready,
    loading,
  } = useBabies()
  const { household } = useHousehold()

  // New babies join the family automatically when the user is in one.
  const onCreate = (input: { name: string; birth_date: string; palette: Palette }) =>
    createBaby({ ...input, household_id: household?.id ?? null })

  // Shared header props for every state below (gated / loading / first-run /
  // full). No age pill any more: the frame's header band already reads the
  // child's name and age on every route, so a second badge beside the title was
  // the same fact twice.
  const page = {
    title: t.baby.title,
  }

  const toolbar =
    babies.length > 1 ? (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">{t.baby.selectLabel}:</span>
        <ChoiceGroup
          ariaLabel={t.baby.selectLabel}
          size="default"
          value={currentBabyId ?? babies[0].id}
          onChange={setCurrentBabyId}
          options={babies.map((b) => ({ value: b.id, label: b.name }))}
        />
      </div>
    ) : null

  // Pre-tier states: gated, loading, and first-run all precede the glance →
  // input → detail rhythm, so they go in `children` rather than a tier.
  if (!ready) {
    return (
      <WidgetPage {...page}>
        <EmptyState icon={<BabyIcon />}>{t.baby.signInPrompt}</EmptyState>
      </WidgetPage>
    )
  }

  if (loading && babies.length === 0) {
    return (
      <WidgetPage {...page}>
        <div className="flex flex-col gap-6">
          {/* The real stat row's grid, so the skeleton can never drift from it. */}
          <WidgetStatGrid>
            {Array.from({ length: 4 }).map((_, i) => (
              <StatTileSkeleton key={i} />
            ))}
          </WidgetStatGrid>
          <Skeleton className="h-40" />
          <Skeleton className="h-56" />
        </div>
      </WidgetPage>
    )
  }

  if (!currentBaby) {
    return (
      <WidgetPage {...page} toolbar={toolbar}>
        <CreateBabyForm onCreate={onCreate} />
      </WidgetPage>
    )
  }

  return (
    <BabyDetail
      key={currentBaby.id}
      page={page}
      toolbar={toolbar}
      baby={currentBaby}
      updateBaby={updateBaby}
      deleteBaby={deleteBaby}
      onCreate={onCreate}
    />
  )
}

/**
 * The loading stand-in for one `StatTile`.
 *
 * It **mirrors the tile's box model instead of naming a height**, because a
 * height here is a copy of a number that lives in `StatTile`: it was
 * `<Skeleton className="h-20" />`, and when the audit dropped the tile's doubled
 * `CardContent` padding the tile went 136px → 104px while the 80px placeholder
 * stood still. Every version of that number is wrong the moment the tile is
 * touched, so this one derives it — same `Card` (16px of block padding), same
 * 32px `IconChip size="sm"` square beside its label, same 8px gap above the
 * value — and lands on the tile's height on its own.
 *
 * `h-[1lh]` is the whole trick for the two text rows: one line box of whatever
 * type the placeholder is set in, so `text-xs` measures 16px and `text-2xl`
 * measures 32px without either being written down.
 */
function StatTileSkeleton() {
  return (
    <Card>
      <CardContent>
        <div className="flex items-center gap-2">
          {/* `IconChip size="sm"`: `rounded-lg`, `p-2` around a 16px icon. */}
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <Skeleton className="h-[1lh] w-2/3 text-xs" />
        </div>
        <Skeleton className="mt-2 h-[1lh] w-1/2 text-2xl" />
      </CardContent>
    </Card>
  )
}

function CreateBabyForm({
  onCreate,
  bare,
}: {
  onCreate: (i: { name: string; birth_date: string; palette: Palette }) => Promise<unknown>
  /** Set when this form is already inside a `Card` (the "add another baby"
   *  disclosure): keeps the header and the fields, drops the second edge and the
   *  second layer of padding. */
  bare?: boolean
}) {
  const t = useT()
  const fields = useFieldLabels()
  const [name, setName] = useState('')
  const [birthDate, setBirthDate] = useState(todayKey())
  const [palette, setPalette] = useState<Palette>('red')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError('')
    try {
      await onCreate({ name: name.trim(), birth_date: birthDate, palette })
      setName('')
    } catch {
      setError(t.baby.error)
    } finally {
      setBusy(false)
    }
  }

  // The form itself, so `bare` can skip the card and its title entirely: inside
  // the "add another baby" disclosure the `<summary>` already carries that exact
  // title, and with the inner surface gone the two sat 16px apart saying the same
  // thing. One title per block.
  const form = (
    <form onSubmit={submit} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="baby-name">{t.baby.nameLabel}</Label>
          <Input
            id="baby-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.baby.namePlaceholder}
            required
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="baby-birth">{t.baby.birthDateLabel}</Label>
          <DatePicker
            id="baby-birth"
            value={birthDate}
            onValueChange={setBirthDate}
            max={todayKey()}
            {...fields.datePicker}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{t.baby.paletteLabel}</Label>
          <SegmentedGroup
            value={palette}
            onValueChange={setPalette}
            options={[
              { value: 'blue', label: t.nav.boy },
              { value: 'red', label: t.nav.girl },
            ]}
          />
        </div>
        <div className="flex items-end">
          <Button type="submit" disabled={busy}>
            {busy ? t.baby.creating : t.baby.create}
          </Button>
        </div>
        {error && <p className="text-sm text-destructive sm:col-span-2">{error}</p>}
      </form>
  )

  if (bare) return form

  // `WidgetCard`, not a hand-rolled copy of its header: the icon + 15px semibold
  // title + `mb-4` here was the same block, spelled out a second time.
  return (
    <WidgetCard icon={<BabyIcon />} title={t.baby.addTitle}>
      {form}
    </WidgetCard>
  )
}

function BabyDetail({
  page,
  toolbar,
  baby,
  updateBaby,
  deleteBaby,
  onCreate,
}: {
  page: { title: string }
  toolbar: ReactNode
  baby: BabyRecord
  updateBaby: (id: string, patch: { name?: string; birth_date?: string; palette?: Palette }) => Promise<unknown>
  deleteBaby: (id: string) => Promise<unknown>
  onCreate: (i: { name: string; birth_date: string; palette: Palette }) => Promise<unknown>
}) {
  const t = useT()
  const locale = useDateLocale()
  const babyId = baby.id
  const birthDate = baby.birth_date
  const name = baby.name
  const householdId = baby.household_id
  const [rows, setRows] = useState<Measurement[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function refresh() {
    setLoading(true)
    try {
      setRows(await listMeasurements(babyId))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [babyId])

  // Read the list again with no loading state: the list on screen stays until
  // the new one is here. An edit uses it too. `refresh` puts skeletons in the
  // place of the list, which sends a caregiver who corrected a row far down
  // the history back to the top of it.
  const reload = useCallback(async () => {
    setRows(await listMeasurements(babyId))
  }, [babyId])

  // The other parent added, corrected or removed a measurement — see
  // `liveSync.ts`.
  const reloadRemote = useCallback(() => {
    reload().catch(() => {})
  }, [reload])
  useRemoteChanges('baby_measurements', reloadRemote)

  // Each chart is drawn over the rows that have *its* value. One shared axis
  // gave a row with only a weight a date on the height chart and no point
  // above it, so that line stopped short of the days after it.
  const series = (key: 'weight_kg' | 'height_cm') => {
    const measured = rows.filter((r) => r[key] != null)
    return {
      labels: measured.map((r) => formatDateKey(r.measured_on, locale, { month: 'short', day: 'numeric' })),
      data: measured.map((r) => r[key]),
    }
  }
  const weights = series('weight_kg')
  const heights = series('height_cm')
  const latestWeight = [...rows].reverse().find((r) => r.weight_kg != null)?.weight_kg ?? null
  const latestHeight = [...rows].reverse().find((r) => r.height_cm != null)?.height_cm ?? null
  const months = ageInMonths(birthDate)

  return (
    <WidgetPage
      {...page}
      toolbar={toolbar}
      inputLabel={t.baby.addMeasurement}
      glance={
        <WidgetStatGrid>
          <StatTile label={t.baby.ageLabel} value={`${months} ${t.baby.monthsShort}`} icon={<BabyIcon className="size-4" />} />
          <StatTile label={t.baby.latestWeight} value={latestWeight != null ? `${latestWeight} kg` : '—'} icon={<Weight className="size-4" />} />
          <StatTile label={t.baby.latestHeight} value={latestHeight != null ? `${latestHeight} cm` : '—'} icon={<Ruler className="size-4" />} />
          <StatTile label={t.baby.selectLabel} value={name} icon={<BabyIcon className="size-4" />} />
        </WidgetStatGrid>
      }
      input={<AddMeasurementForm babyId={babyId} householdId={householdId} rows={rows} onSaved={refresh} />}
      detail={
        <>
          {rows.length >= 1 && (
            <WidgetSplit>
              <WidgetCard title={t.baby.weightChart}>
                <GrowthChart {...weights} label={t.baby.weightChart} yTitle="kg" />
              </WidgetCard>
              <WidgetCard title={t.baby.heightChart}>
                <GrowthChart {...heights} label={t.baby.heightChart} yTitle="cm" />
              </WidgetCard>
            </WidgetSplit>
          )}

          <WidgetCard title={t.baby.measurementsTitle}>
            {loading ? (
              <div className="space-y-2">
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
              </div>
            ) : rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.baby.noMeasurements}</p>
            ) : (
              <GlassScrollArea className="max-h-[18rem]">
                <ul className="divide-y divide-border pr-1">
                  {[...rows].reverse().map((r) => (
                    <MeasurementRow
                      key={r.id}
                      row={r}
                      rows={rows}
                      onSaved={reload}
                      onRemove={() => void deleteMeasurement(r.id).then(refresh)}
                    />
                  ))}
                </ul>
              </GlassScrollArea>
            )}
          </WidgetCard>

          {/* Profile + danger zone — admin, so it sits below the reference data. */}
          <WidgetCard icon={<BabyIcon />} title={t.baby.profileTitle}>
            {editing ? (
              <EditBabyForm
                baby={baby}
                onSave={async (patch) => {
                  await updateBaby(baby.id, patch)
                  setEditing(false)
                }}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[15px] font-semibold text-foreground">{name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateKey(birthDate, locale)} · {baby.palette === 'blue' ? t.nav.boy : t.nav.girl}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                    <Pencil className="mr-1.5 size-3.5" /> {t.baby.editProfile}
                  </Button>
                  {confirmDelete ? (
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="hidden text-muted-foreground sm:inline">{t.baby.deleteBabyConfirm}</span>
                      <Button size="sm" variant="destructive" onClick={() => void deleteBaby(baby.id)}>
                        {t.baby.deleteBaby}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                        {t.baby.cancel}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 className="mr-1.5 size-3.5" /> {t.baby.deleteBaby}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </WidgetCard>

          {/* A real `Card`, not `rounded-xl border border-border bg-card p-4`: the
              same fix as the Wiki topic pager. That spelling matched the Card's
              radius and padding but drew a 1px `border-border` where every other
              surface on this page draws a `ring-1 ring-foreground/10`, so the one
              card at the bottom of the page read as a different kind of surface
              from the four above it. (Restating it as `border-*` on the `Card`
              would render nothing at all — Tailwind v4 zeroes border-width, and
              the Card's edge is the ring.)

              The form inside is `bare`: the disclosure's card is the only surface
              and its `<summary>` is the only title. It used to nest a full titled
              `Card` — two edges 16px apart, 32px of padding down the sides of the
              fields, and "Add a baby" printed twice. */}
          <Card>
            <CardContent>
              <details>
                <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
                  {t.baby.addTitle}
                </summary>
                <div className="mt-4">
                  <CreateBabyForm onCreate={onCreate} bare />
                </div>
              </details>
            </CardContent>
          </Card>
        </>
      }
    />
  )
}

function EditBabyForm({
  baby,
  onSave,
  onCancel,
}: {
  baby: BabyRecord
  onSave: (patch: { name: string; birth_date: string; palette: Palette }) => Promise<void>
  onCancel: () => void
}) {
  const t = useT()
  const fields = useFieldLabels()
  const [name, setName] = useState(baby.name)
  const [birthDate, setBirthDate] = useState(baby.birth_date)
  const [palette, setPalette] = useState<Palette>(baby.palette)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError('')
    try {
      await onSave({ name: name.trim(), birth_date: birthDate, palette })
    } catch {
      setError(t.baby.error)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="edit-name">{t.baby.nameLabel}</Label>
        <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="edit-birth">{t.baby.birthDateLabel}</Label>
        <DatePicker
          id="edit-birth"
          value={birthDate}
          onValueChange={setBirthDate}
          max={todayKey()}
          {...fields.datePicker}
        />
      </div>
      <div className="space-y-1.5">
        <Label>{t.baby.paletteLabel}</Label>
        <SegmentedGroup
          value={palette}
          onValueChange={setPalette}
          options={[
            { value: 'blue', label: t.nav.boy },
            { value: 'red', label: t.nav.girl },
          ]}
        />
      </div>
      <div className="flex items-end gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? t.baby.saving : t.baby.saveProfile}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t.baby.cancel}
        </Button>
      </div>
      {error && <p className="text-sm text-destructive sm:col-span-2">{error}</p>}
    </form>
  )
}

/** The three values of one measurement, as a form holds them. */
type Measures = { weight: number | null; height: number | null; head: number | null }
const NO_MEASURES: Measures = { weight: null, height: null, head: null }
const isEmpty = (m: Measures) => m.weight === null && m.height === null && m.head === null

/**
 * The three values of a measurement as three labelled steppers — one
 * definition for the add form, the edit row and the question each of them asks
 * when all three are empty. Before this the steps and the scales were written
 * out once for each of those places.
 *
 * It renders three cells and no wrapper, so the caller's grid or column lays
 * them out beside its own date field.
 *
 * An empty field shows the value it takes on save (`last`) as its placeholder,
 * and the caps start from it.
 *
 * The three `indicator*` scales are read-outs, not limits: they span the
 * plausible range of the first three years (WHO 0–36 months, boys and girls,
 * roughly 3rd–97th centile, rounded outward), so the bar under the value says
 * "about here in the range" while you step. Weight starts at 0 because a
 * newborn's 3kg genuinely belongs near the bottom of 0–15; height and head
 * start at their floors (40cm, 30cm), or every real reading would sit
 * two-thirds along and barely move.
 */
function MeasureFields({
  idPrefix,
  value,
  onChange,
  last,
}: {
  /** The ids are `${idPrefix}-weight`, `-height` and `-head`. */
  idPrefix: string
  value: Measures
  onChange: (patch: Partial<Measures>) => void
  last: Measures
}) {
  const t = useT()
  const fields = useFieldLabels()
  const text = (n: number | null) => (n === null ? undefined : String(n))

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-weight`}>{t.baby.weightLabel}</Label>
        <NumberInput
          id={`${idPrefix}-weight`}
          value={value.weight}
          onValueChange={(weight) => onChange({ weight })}
          placeholder={text(last.weight)}
          startFrom={last.weight ?? undefined}
          floor={0}
          step={0.1}
          smallStep={0.01}
          indicatorMax={20}
          {...fields.stepper}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-height`}>{t.baby.heightLabel}</Label>
        <NumberInput
          id={`${idPrefix}-height`}
          value={value.height}
          onValueChange={(height) => onChange({ height })}
          placeholder={text(last.height)}
          startFrom={last.height ?? undefined}
          floor={0}
          step={0.5}
          smallStep={0.1}
          indicatorMin={40}
          indicatorMax={110}
          {...fields.stepper}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-head`}>{t.baby.headLabel}</Label>
        <NumberInput
          id={`${idPrefix}-head`}
          value={value.head}
          onValueChange={(head) => onChange({ head })}
          placeholder={text(last.head)}
          startFrom={last.head ?? undefined}
          floor={0}
          step={0.5}
          smallStep={0.1}
          indicatorMin={30}
          indicatorMax={55}
          {...fields.stepper}
        />
      </div>
    </>
  )
}

/**
 * One measurement in the history. The pencil opens the same inline edit as a
 * row of `/feed` (`FeedRow`): the fields in the place of the row, then Save
 * and Cancel.
 *
 * The form is a component of its own that is there only while the row is
 * edited, so it opens on the row as it is *now*. State kept on the row itself
 * would open on the values from when the list was first drawn, and miss a
 * correction the other parent made in between.
 */
function MeasurementRow({
  row,
  rows,
  onSaved,
  onRemove,
}: {
  row: Measurement
  /** The child's measurements, oldest first. */
  rows: Measurement[]
  onSaved: () => Promise<void>
  onRemove: () => void
}) {
  const t = useT()
  const locale = useDateLocale()
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      // `px-1`: the scroll area cuts at its edge, and a focus ring is drawn
      // 3px outside its field.
      <li className="px-1 py-3">
        <EditMeasurementForm
          row={row}
          rows={rows}
          onSaved={async () => {
            await onSaved()
            setEditing(false)
          }}
          onCancel={() => setEditing(false)}
        />
      </li>
    )
  }

  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="text-muted-foreground">{formatDateKey(row.measured_on, locale)}</span>
      <span className="flex items-center gap-1.5">
        {/* The values wrap among themselves on a narrow phone, so the two
            buttons stay on the row and at its end. */}
        <span className="mr-1.5 flex flex-wrap justify-end gap-x-3 text-foreground">
          {row.weight_kg != null && <span>{row.weight_kg} kg</span>}
          {row.height_cm != null && <span>{row.height_cm} cm</span>}
          {row.head_cm != null && <span>{row.head_cm} cm ⌀</span>}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t.common.edit}
          onClick={() => setEditing(true)}
          className="shrink-0 text-muted-foreground hover:text-foreground"
        >
          <Pencil className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t.baby.delete}
          onClick={onRemove}
          className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </Button>
      </span>
    </li>
  )
}

/** The end of the screen that the phone's tab bar covers, in px. */
const TAB_BAR_ROOM = 96

/**
 * Correct a saved measurement: its date and its three values.
 *
 * **An empty field means here what it means in the add form.** The fields open
 * on the row's own values. One that the caregiver clears takes the newest
 * value of the *other* rows on or before the row's date, and shows it first as
 * its placeholder — so a value entered by mistake goes back to what the row
 * would hold if nobody had typed it. With no earlier value the row keeps none
 * for that measure. With all three empty nothing was measured, and the form
 * asks (`MissingValuesDialog`), as the add form does.
 *
 * The note of the row is not here and is not changed.
 */
function EditMeasurementForm({
  row,
  rows,
  onSaved,
  onCancel,
}: {
  row: Measurement
  /** The child's measurements, oldest first. */
  rows: Measurement[]
  onSaved: () => Promise<void>
  onCancel: () => void
}) {
  const t = useT()
  const fields = useFieldLabels()
  const num = (v: number | null) => (v == null ? null : Number(v))
  const [date, setDate] = useState(row.measured_on)
  const [values, setValues] = useState<Measures>({
    weight: num(row.weight_kg),
    height: num(row.height_cm),
    head: num(row.head_cm),
  })
  const change = (patch: Partial<Measures>) => setValues((v) => ({ ...v, ...patch }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(false)

  // The history scrolls inside its card, and the form is taller than the row
  // it replaces: opened on a row near the end of that window, its Save button
  // was below the cut. So the form comes into view as it opens — with the
  // least movement first, and to the middle only if that left its end where
  // the phone's tab bar stands.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const el = form.current
    if (!el) return
    el.scrollIntoView({ block: 'nearest' })
    if (el.getBoundingClientRect().bottom > window.innerHeight - TAB_BAR_ROOM) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [])

  // The other rows only: this row's own values are the ones in the fields.
  const last = lastValues(
    rows.filter((r) => r.id !== row.id),
    date,
  )
  const carries =
    (values.weight === null && last.weight !== null) ||
    (values.height === null && last.height !== null) ||
    (values.head === null && last.head !== null)
  const idPrefix = `m-${row.id}`

  function submit(e: FormEvent) {
    e.preventDefault()
    if (isEmpty(values)) return setAsk(true)
    void save()
  }

  async function save() {
    setBusy(true)
    setError('')
    try {
      await updateMeasurement(row.id, {
        measured_on: date,
        weight_kg: values.weight ?? last.weight,
        height_cm: values.height ?? last.height,
        head_cm: values.head ?? last.head,
      })
      setAsk(false)
      // The form is gone after this: the row closes it.
      await onSaved()
    } catch {
      setError(t.baby.error)
      setBusy(false)
    }
  }

  return (
    <form ref={form} onSubmit={submit} className="flex scroll-my-3 flex-col gap-3">
      <MissingValuesDialog
        open={ask}
        onOpenChange={setAsk}
        title={t.baby.askTitle}
        description={t.baby.askHint}
        confirmLabel={busy ? t.baby.saving : t.common.save}
        canConfirm={!isEmpty(values)}
        onConfirm={() => void save()}
        busy={busy}
      >
        <div className="flex flex-col gap-3">
          <MeasureFields idPrefix={`ask-${row.id}`} value={values} onChange={change} last={last} />
        </div>
      </MissingValuesDialog>
      {/* The add form's four fields in the add form's order, so that to
          correct a measurement is the same interaction as to log one. Two
          columns on a phone, one row from `sm`. */}
      <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-date`}>{t.baby.dateLabel}</Label>
          <DatePicker
            id={`${idPrefix}-date`}
            value={date}
            onValueChange={setDate}
            max={todayKey()}
            {...fields.datePicker}
          />
        </div>
        <MeasureFields idPrefix={idPrefix} value={values} onChange={change} last={last} />
      </div>
      {carries && <p className="text-xs text-muted-foreground">{t.baby.carryHint}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy}>
          <Check className="mr-1.5 size-4" /> {busy ? t.baby.saving : t.common.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t.common.cancel}
        </Button>
      </div>
    </form>
  )
}

/**
 * The newest value of each measure on or before `date`.
 *
 * "Before" and not "newest of all": a measurement entered for last month must
 * take what was true then, not what was measured last week.
 */
function lastValues(rows: Measurement[], date: string): Measures {
  const last: Measures = { ...NO_MEASURES }
  // `rows` are oldest first, so a later row replaces an earlier one.
  for (const r of rows) {
    if (r.measured_on > date) continue
    if (r.weight_kg != null) last.weight = Number(r.weight_kg)
    if (r.height_cm != null) last.height = Number(r.height_cm)
    if (r.head_cm != null) last.head = Number(r.head_cm)
  }
  return last
}

function AddMeasurementForm({
  babyId,
  householdId,
  rows,
  onSaved,
}: {
  babyId: string
  householdId: string | null
  /** The child's measurements, oldest first. */
  rows: Measurement[]
  onSaved: () => Promise<void>
}) {
  const t = useT()
  const fields = useFieldLabels()
  const [date, setDate] = useState(todayKey())
  const [values, setValues] = useState<Measures>(NO_MEASURES)
  const change = (patch: Partial<Measures>) => setValues((v) => ({ ...v, ...patch }))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // "Save measurement" with nothing measured used to do nothing at all — no
  // save and no word about why. It asks now: see `MissingValuesDialog`.
  const [ask, setAsk] = useState(false)
  const empty = isEmpty(values)

  // **A field left empty keeps its last value.** One visit weighs the child
  // and does not measure the height; the row must still say how tall they
  // are, or the list and the report have a hole on that day. Each empty field
  // shows the value it will take as its placeholder, and the caps start from
  // it. With all three empty nothing was measured, and the form still asks.
  const last = lastValues(rows, date)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (empty) return setAsk(true)
    void save()
  }

  async function save() {
    setBusy(true)
    setError('')
    try {
      await addMeasurement({
        baby_id: babyId,
        measured_on: date,
        weight_kg: values.weight ?? last.weight,
        height_cm: values.height ?? last.height,
        head_cm: values.head ?? last.head,
        note: note.trim() || null,
        household_id: householdId,
      })
      setValues(NO_MEASURES)
      setNote('')
      setAsk(false)
      await onSaved()
    } catch {
      setError(t.baby.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardContent>
        <MissingValuesDialog
          open={ask}
          onOpenChange={setAsk}
          title={t.baby.askTitle}
          description={t.baby.askHint}
          confirmLabel={busy ? t.baby.saving : t.baby.save}
          canConfirm={!empty}
          onConfirm={() => void save()}
          busy={busy}
        >
          {/* The same three values as the form, and the same state: what is
              entered here is what the form holds. */}
          <div className="flex flex-col gap-3">
            <MeasureFields idPrefix="ask" value={values} onChange={change} last={last} />
          </div>
        </MissingValuesDialog>
        {/* No card title — the input tier's eyebrow already names the action. */}
        {/*  Four field columns, then the submit button.
            The button only joins the fields' row from `lg`, and takes an `auto`
            track when it does. Five equal columns put it in a ~99px cell at
            640px and ~125px at 768px — narrower than its own `whitespace-nowrap`
            label ("Save measurement", 19 characters in Greek: ~153px), so it
            overflowed its track and dragged the row out of line, and the date
            trigger truncated to "25/07/20…" at the same widths. Four columns
            give every field 128px at 640px and 160px at 768px: one-line labels
            in both languages, and a date that fits.
            `items-start`, not `items-end`. Bottom-aligning looked like the way
            to keep controls on one baseline, and it did — but only by pushing
            *labels* out of line: the three steppers carry a range indicator
            under them, so their cells are ~14px taller than the date's, and in
            the two-column layout that shoved "Date" a line lower than "Weight"
            beside it. Aligning to the top lines up the labels, and the controls
            follow because every label is the same height; a label that does
            wrap now lengthens its own cell downward instead of displacing its
            neighbours. */}
        <form
          onSubmit={submit}
          className="grid grid-cols-2 items-start gap-4 sm:grid-cols-4 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="m-date">{t.baby.dateLabel}</Label>
            <DatePicker
              id="m-date"
              value={date}
              onValueChange={setDate}
              max={todayKey()}
              {...fields.datePicker}
            />
          </div>
          <MeasureFields idPrefix="m" value={values} onChange={change} last={last} />
          {/* Full width on a phone (never a lonely half cell), its own natural
              width on the row under the fields, then the last cell of the
              fields' row from `lg`, where it must line up with the *controls* —
              not with the labels above them. The cells are top-aligned, so this
              one reserves the label's line rather than nudging the button down
              with a margin: a spacer that is the same element as everything
              else's label cannot drift out of step with it. */}
          <div className="col-span-2 space-y-1.5 sm:col-span-4 lg:col-span-1">
            <Label aria-hidden className="invisible hidden lg:block">
              {t.baby.save}
            </Label>
            <Button
              type="submit"
              disabled={busy}
              className="w-full sm:w-auto sm:justify-self-start"
            >
              {busy ? t.baby.saving : t.baby.save}
            </Button>
          </div>
          <div className="col-span-2 space-y-1.5 sm:col-span-4 lg:col-span-5">
            <Label htmlFor="m-note">{t.baby.noteLabel}</Label>
            <Input id="m-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {(last.weight ?? last.height ?? last.head) !== null && (
            <p id="m-carry-hint" className="col-span-2 text-xs text-muted-foreground sm:col-span-4 lg:col-span-5">
              {t.baby.carryHint}
            </p>
          )}
          {error && (
            <p className="col-span-2 text-sm text-destructive sm:col-span-4 lg:col-span-5">{error}</p>
          )}
        </form>
      </CardContent>
    </Card>
  )
}
