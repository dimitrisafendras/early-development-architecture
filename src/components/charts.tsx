import {
  Chart as ChartJS,
  ArcElement,
  BarElement,
  BarController,
  LineController,
  CategoryScale,
  LinearScale,
  LineElement,
  PointElement,
  Filler,
  Legend,
  Tooltip,
} from 'chart.js'
import { Doughnut, Bar, Line } from 'react-chartjs-2'
import { palettes, type PaletteId } from '@dimitrisafendras/liquid-glass/tokens'
import { useAppStore } from '../store'
import { useT } from '../i18n'

ChartJS.register(
  ArcElement,
  BarElement,
  BarController,
  LineController,
  CategoryScale,
  LinearScale,
  LineElement,
  PointElement,
  Filler,
  Legend,
  Tooltip,
)

ChartJS.defaults.font.family = "'Comfortaa Variable', ui-rounded, system-ui, sans-serif"

/**
 * Palette + theme aware chart colors, read straight off the design system's
 * ramps rather than copied out of them — chart.js needs literal colors, not
 * `var(--primary)`, and a hand-copied hex table is exactly how the charts once
 * ended up drawing the old crimson beside an already-retuned pink badge.
 *
 * The step choice is the design decision worth keeping here: charts sit on the
 * page background, not on a tinted surface, so `primary` takes the ramp step
 * that reads as the accent at that size (600 in light, 400 in dark) and
 * `primarySoft` the neighbouring step used for secondary segments.
 */
const rampStep = (palette: PaletteId, step: string) => {
  const found = palettes[palette].ramp.find((s) => s.name === step)
  if (!found) throw new Error(`Liquid Glass ramp ${palette} has no step ${step}`)
  return found.hex
}

const CHART_STEPS = {
  primary: { light: '600', dark: '400' },
  soft: { light: '300', dark: '500' },
} as const

/**
 * `scheme` pins a chart to one colour scheme instead of following the app's.
 *
 * The printable report needs it. Chart.js paints to a canvas from JavaScript
 * values, so a `@media print` rule cannot reach these colours the way it
 * reaches the rest of the page — a dark-theme axis label is light grey, and on
 * white paper it is invisible. The report is a sheet of paper whether it is on
 * screen or in a printer, so it asks for `light` and gets it in both.
 */
export type ChartScheme = 'light' | 'dark'

/**
 * `tool` draws a chart in a tool page's hue instead of the palette's.
 *
 * `/feed`, `/sleep` and `/tracker` wear their activity's hue (`[data-tool]` in
 * `index.css`), and every token-coloured thing on them follows. A chart cannot:
 * chart.js needs a literal colour, so without this the week chart stayed the
 * palette's pink on an otherwise cyan page. These are the Tailwind steps the
 * CSS blocks were tuned to — 700 on light, 400 on dark — so the bars match the
 * buttons beside them. The printable report passes no `tool` and keeps the
 * palette: it is not a tool page.
 */
export type ChartTool = 'feed' | 'sleep' | 'tummy'

const TOOL_HUES: Record<ChartTool, Record<ChartScheme, string>> = {
  feed: { light: '#0e7490', dark: '#22d3ee' },
  sleep: { light: '#4338ca', dark: '#818cf8' },
  tummy: { light: '#4d7c0f', dark: '#a3e635' },
}

function useChartColors(scheme?: ChartScheme, tool?: ChartTool) {
  const themeDark = useAppStore((s) => s.dark)
  const palette = useAppStore((s) => s.palette)
  const dark = scheme ? scheme === 'dark' : themeDark
  const mode = dark ? 'dark' : 'light'
  return {
    text: dark ? '#cbd5e1' : '#475569',
    grid: dark ? 'rgba(148, 163, 184, 0.15)' : 'rgba(100, 116, 139, 0.15)',
    neutral: dark ? '#64748b' : '#cbd5e1',
    surface: dark ? '#262626' : '#ffffff',
    primary: tool ? TOOL_HUES[tool][mode] : rampStep(palette, CHART_STEPS.primary[mode]),
    primarySoft: rampStep(palette, CHART_STEPS.soft[mode]),
  }
}

export function BrainGrowthChart() {
  const c = useChartColors()
  const t = useT()
  return (
    <div style={{ position: 'relative', height: 256 }}>
      <Doughnut
        data={{
          labels: [...t.charts.brainGrowth],
          datasets: [
            {
              data: [25, 45, 30],
              backgroundColor: [c.primary, c.primarySoft, c.neutral],
              borderWidth: 2,
              borderColor: c.surface,
              hoverOffset: 6,
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: { font: { size: 11 }, boxWidth: 12, color: c.text },
            },
            tooltip: {
              callbacks: {
                label: (context) => ` ${context.label}: ${context.raw}%`,
              },
            },
          },
          cutout: '65%',
        }}
      />
    </div>
  )
}

export function ParenteseChart() {
  const c = useChartColors()
  const t = useT()
  return (
    <div style={{ position: 'relative', height: 256 }}>
      <Bar
        data={{
          labels: [...t.charts.parenteseAxis],
          datasets: [
            {
              label: t.charts.parenteseSeries[0],
              data: [30, 25, 35, 40],
              backgroundColor: c.neutral,
              borderRadius: 6,
            },
            {
              label: t.charts.parenteseSeries[1],
              data: [90, 85, 92, 88],
              backgroundColor: c.primary,
              borderRadius: 6,
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              max: 100,
              ticks: { callback: (value) => `${value}%`, color: c.text },
              grid: { color: c.grid },
            },
            x: {
              ticks: { color: c.text },
              grid: { color: c.grid },
            },
          },
          plugins: {
            legend: { position: 'top', labels: { font: { size: 11 }, color: c.text } },
          },
        }}
      />
    </div>
  )
}

/**
 * Weekly tummy-time bars with a dashed daily-target reference line (mixed
 * bar+line). Palette/theme aware via useChartColors.
 */
export function TummyWeekChart({
  labels,
  minutes,
  target,
  scheme,
  tool,
  seriesLabel,
  tickSuffix,
}: {
  labels: string[]
  minutes: number[]
  target: number
  scheme?: ChartScheme
  /** The tool page this chart sits on, if any — see `ChartTool`. */
  tool?: ChartTool
  /**
   * What the bars are, when they are not minutes of tummy time.
   *
   * The sleep log draws the same chart in *hours* — a night is 600 minutes, and
   * an axis running to 900m says nothing a parent can read at a glance. Same
   * component rather than a second one: this is one bar series against one
   * dashed reference line, which is exactly what it already was.
   */
  seriesLabel?: string
  /** Unit appended to each y tick. Defaults to the minute mark. */
  tickSuffix?: string
}) {
  const c = useChartColors(scheme, tool)
  // The two series and the axis suffix are the only strings in this file that
  // were written inline rather than passed in, which is exactly why they were
  // the only ones never translated: a Greek `/tracker` drew a legend reading
  // "Target" and "Minutes" over Greek day names.
  const t = useT()
  const max = Math.max(target, ...minutes, 1)
  return (
    <div style={{ position: 'relative', height: 240 }}>
      <Bar
        data={
          {
            labels,
            datasets: [
              {
                type: 'line' as const,
                label: t.charts.weekTarget,
                data: labels.map(() => target),
                borderColor: c.neutral,
                borderDash: [6, 6],
                borderWidth: 2,
                pointRadius: 0,
                fill: false,
              },
              {
                type: 'bar' as const,
                label: seriesLabel ?? t.charts.weekMinutes,
                data: minutes,
                backgroundColor: c.primary,
                borderRadius: 6,
                maxBarThickness: 42,
              },
            ],
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any
        }
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              suggestedMax: Math.ceil((max * 1.2) / 10) * 10,
              ticks: { callback: (v) => `${v}${tickSuffix ?? t.charts.weekMinuteTick}`, color: c.text },
              grid: { color: c.grid },
            },
            x: { ticks: { color: c.text }, grid: { color: c.grid } },
          },
          plugins: { legend: { position: 'top', labels: { font: { size: 11 }, color: c.text } } },
        }}
      />
    </div>
  )
}

/**
 * Weekly feeding: per-day volume (bars, left axis) with the feed count overlaid
 * as a line (right axis). Palette/theme aware via useChartColors.
 */
export function FeedWeekChart({
  labels,
  ml,
  counts,
  mlLabel,
  feedsLabel,
  average,
  scheme,
  tool,
}: {
  labels: string[]
  ml: number[]
  counts: number[]
  mlLabel: string
  feedsLabel: string
  /** The average volume per day, drawn as a dashed line across the bars. */
  average?: { value: number; label: string }
  scheme?: ChartScheme
  /** The tool page this chart sits on, if any — see `ChartTool`. */
  tool?: ChartTool
}) {
  const c = useChartColors(scheme, tool)
  // Thirty days of points and rounded bars are noise; seven are not.
  const dense = labels.length > 14
  return (
    <div style={{ position: 'relative', height: 240 }}>
      <Bar
        data={
          {
            labels,
            datasets: [
              {
                type: 'line' as const,
                label: feedsLabel,
                data: counts,
                yAxisID: 'y1',
                borderColor: c.neutral,
                borderWidth: 2,
                pointRadius: dense ? 0 : 3,
                pointBackgroundColor: c.neutral,
                tension: 0.35,
                fill: false,
              },
              ...(average
                ? [
                    {
                      type: 'line' as const,
                      label: average.label,
                      data: labels.map(() => average.value),
                      yAxisID: 'y',
                      borderColor: c.text,
                      borderWidth: 1.5,
                      borderDash: [6, 4],
                      pointRadius: 0,
                      pointHitRadius: 0,
                      fill: false,
                    },
                  ]
                : []),
              {
                type: 'bar' as const,
                label: mlLabel,
                data: ml,
                backgroundColor: c.primary,
                borderRadius: dense ? 3 : 6,
                maxBarThickness: 42,
                yAxisID: 'y',
              },
            ],
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any
        }
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              position: 'left',
              title: { display: true, text: mlLabel, font: { size: 11 }, color: c.text },
              ticks: { color: c.text },
              grid: { color: c.grid },
            },
            y1: {
              beginAtZero: true,
              position: 'right',
              ticks: { stepSize: 1, precision: 0, color: c.text },
              grid: { drawOnChartArea: false },
            },
            x: { ticks: { color: c.text, maxRotation: 0, autoSkipPadding: 12 }, grid: { color: c.grid } },
          },
          plugins: { legend: { position: 'top', labels: { font: { size: 11 }, color: c.text } } },
        }}
      />
    </div>
  )
}

/** Generic growth line (weight or height) over measurement dates. */
export function GrowthChart({
  labels,
  data,
  label,
  yTitle,
  scheme,
}: {
  labels: string[]
  data: (number | null)[]
  label: string
  yTitle: string
  scheme?: ChartScheme
}) {
  const c = useChartColors(scheme)
  return (
    <div style={{ position: 'relative', height: 240 }}>
      <Line
        data={{
          labels,
          datasets: [
            {
              label,
              data,
              borderColor: c.primary,
              backgroundColor: `${c.primary}26`,
              fill: true,
              tension: 0.35,
              spanGaps: true,
              pointBackgroundColor: c.primary,
              pointRadius: 4,
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              title: { display: true, text: yTitle, font: { size: 11 }, color: c.text },
              ticks: { color: c.text },
              grid: { color: c.grid },
            },
            x: { ticks: { color: c.text }, grid: { color: c.grid } },
          },
          plugins: { legend: { display: false } },
        }}
      />
    </div>
  )
}

export function TummyTimeChart() {
  const c = useChartColors()
  const t = useT()
  return (
    <div style={{ position: 'relative', height: 256 }}>
      <Line
        data={{
          labels: [...t.charts.tummyAxis],
          datasets: [
            {
              label: t.charts.tummySeries,
              data: [5, 15, 30, 45, 60],
              borderColor: c.primary,
              backgroundColor: `${c.primary}26`,
              fill: true,
              tension: 0.35,
              pointBackgroundColor: c.primary,
              pointRadius: 5,
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              max: 70,
              title: { display: true, text: t.charts.tummyYTitle, font: { size: 11 }, color: c.text },
              ticks: { color: c.text },
              grid: { color: c.grid },
            },
            x: {
              ticks: { color: c.text },
              grid: { color: c.grid },
            },
          },
          plugins: { legend: { display: false } },
        }}
      />
    </div>
  )
}
