// Charts for the overview, drawn as plain SVG on the server. One series each, so no legend: the heading says
// what is plotted. Marks follow one small set of rules: columns at most 24 px wide with a rounded data end
// and a square foot on the baseline; hairline gridlines at round values; text in the page's text colours,
// never in the series colour; a value written on the latest and the highest column only. Every chart has its
// numbers as a table underneath ("Show the numbers"), and each mark says its value on hover.

/** The one series colour. Checked on the white card with the dataviz skill's validator: lightness, chroma and 3:1 contrast pass. */
const SERIES = "#455a61";
const GRID = "#e4e6e3";
const TEXT = "#5f6768";
const INK = "#182022";

export interface Point {
  /** Short text under the axis for this point ("7 Dec"). */
  label: string;
  /** What the point stands for, in words, for the tooltip and the table ("Week of 7 December"). */
  name: string;
  value: number;
}

/** A round number at or above `v`: 1, 2, 5 times a power of ten. */
export function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

function column(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, h, w / 2);
  const base = y + h;
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

/**
 * Columns over time. `format` writes a value in full (tooltip, table, the two labels); `tick` writes it short
 * for the axis. `unit` names what is counted, for the description read out to screen readers.
 */
export function Columns({
  points,
  format,
  tick = format,
  unit,
  id,
  whole = false,
}: {
  points: Point[];
  format: (v: number) => string;
  tick?: (v: number) => string;
  unit: string;
  id: string;
  /** The values are counts: the axis shows whole numbers only. */
  whole?: boolean;
}) {
  const W = 360;
  const H = 176;
  const left = 44;
  const right = 6;
  const top = 18;
  const bottom = 26;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const max = niceCeil(Math.max(0, ...points.map((p) => p.value)));
  const min = Math.min(0, ...points.map((p) => p.value));
  // A week with more refunded than received goes below the line: the baseline stays at zero.
  const low = min < 0 ? -niceCeil(-min) : 0;
  const span = max - low;
  const y = (v: number) => top + ((max - v) / span) * plotH;
  const slot = plotW / points.length;
  const bar = Math.min(24, slot - 6);
  const empty = points.every((p) => p.value === 0);
  // Round values only, each once: a count axis never shows "0.5", and an empty chart shows its baseline alone.
  const ticks = empty ? [0] : [...new Set(low < 0 ? [low, 0, max] : [0, max / 2, max])].filter((t) => !whole || Number.isInteger(t));
  const total = points.reduce((s, p) => s + p.value, 0);
  const peak = points.reduce((best, p, i) => (p.value > points[best].value ? i : best), 0);
  const last = points.length - 1;
  const labelled = new Set(total > 0 || min < 0 ? [last, peak] : []);
  const axisLabels = new Set([0, Math.floor(last / 2), last]);

  return (
    <figure className="chart" data-chart={id}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${unit}, ${points[0]?.name ?? ""} to ${points[last]?.name ?? ""}. Total ${format(total)}; highest ${format(points[peak]?.value ?? 0)}, ${points[peak]?.name ?? ""}.`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke={t === 0 ? TEXT : GRID} strokeWidth="1" />
            <text x={left - 8} y={y(t) + 3.5} textAnchor="end" fontSize="11" fill={TEXT} fontFamily="var(--font-mono)">
              {tick(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = left + i * slot + (slot - bar) / 2;
          const h = Math.abs(y(p.value) - y(0));
          const up = p.value >= 0;
          return (
            <g key={p.name}>
              {/* The whole slot answers the pointer, not only the thin mark. */}
              <rect x={left + i * slot} y={top} width={slot} height={plotH} fill="transparent">
                <title>{`${p.name}: ${format(p.value)}`}</title>
              </rect>
              {h > 0 &&
                (up ? (
                  <path className="chart-column" d={column(x, y(p.value), bar, h)} fill={SERIES} pointerEvents="none" />
                ) : (
                  <path className="chart-column" d={column(x, y(0), bar, h)} fill={SERIES} transform={`rotate(180 ${x + bar / 2} ${y(0) + h / 2})`} pointerEvents="none" />
                ))}
              {labelled.has(i) && p.value !== 0 && (
                <text x={x + bar / 2} y={up ? y(p.value) - 5 : y(p.value) + 13} textAnchor="middle" fontSize="11" fill={INK} fontFamily="var(--font-mono)" pointerEvents="none">
                  {format(p.value)}
                </text>
              )}
              {axisLabels.has(i) && (
                <text
                  x={x + bar / 2}
                  y={H - 8}
                  textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}
                  dx={i === 0 ? -bar / 2 : i === last ? bar / 2 : 0}
                  fontSize="11"
                  fill={TEXT}
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
        {empty && (
          <text x={left + plotW / 2} y={top + plotH / 2} textAnchor="middle" fontSize="12" fill={TEXT}>
            Nothing in these weeks yet
          </text>
        )}
      </svg>
      <details className="chart-data">
        <summary>Show the numbers</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Week</th>
              <th scope="col">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.name}>
                <td>{p.name}</td>
                <td>{format(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/**
 * A few ordered groups compared by size: one bar each, the count at its tip. Built from a table, so it reads
 * as one without the bars: group, bar, number.
 */
export function GroupBars({ rows, caption, unit }: { rows: { label: string; n: number }[]; caption: string; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <table className="group-bars">
      <caption className="sr-only">{caption}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Group</th>
          <th scope="col">{unit}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} title={`${r.label}: ${r.n} ${unit}`}>
            <th scope="row">{r.label}</th>
            <td>
              <span className="group-bars__track" aria-hidden="true">
                <span className="group-bars__bar" style={{ width: `${(r.n / max) * 100}%`, background: SERIES, opacity: r.n === 0 ? 0 : 1 }} />
              </span>
              <span className="group-bars__n">{r.n}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
