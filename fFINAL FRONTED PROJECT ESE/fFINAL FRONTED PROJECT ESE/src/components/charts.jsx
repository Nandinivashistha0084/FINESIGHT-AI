import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { inr, inrCompact, pct } from '../lib/format.js';

const axisTick = { fill: 'var(--chart-axis)', fontSize: 11.2, fontFamily: 'JetBrains Mono, monospace' };
const gridStroke = 'var(--chart-grid)';

export function ChartTip({ active, payload, label, total }) {
  if (!active || !payload || !payload.length) return null;
  const heading = label ?? payload[0]?.name ?? '';
  const rows = payload.filter(entry => entry && entry.value !== undefined && entry.value !== null);
  return (
    <div className="chart-tip">
      {heading !== '' && heading !== undefined ? <div className="chart-tip-title">{heading}</div> : null}
      {rows.map((entry, index) => {
        const color = entry.color || entry.fill || entry.payload?.fill || entry.payload?.color || 'var(--chart-1)';
        const name = entry.name || entry.payload?.category || entry.payload?.label || '';
        const value = Number(entry.value) || 0;
        return (
          <div className="chart-tip-row" key={`${name}-${index}`}>
            <span className="chart-tip-dot" style={{ background: color }} />
            <span>{name}</span>
            <b>
              {inr(value)}
              {total ? <span className="muted" style={{ fontWeight: 500 }}> · {pct(total > 0 ? (value / total) * 100 : 0)}</span> : null}
            </b>
          </div>
        );
      })}
    </div>
  );
}

const legendStyle = { fontSize: 12, color: 'var(--text-2)', paddingTop: 6 };
const legendFormatter = value => <span style={{ color: 'var(--text-2)', fontSize: 12.2, fontWeight: 600 }}>{value}</span>;

/**
 * Generic 6-month trend chart (bars for primary flows, a line for net).
 * series: [{ key, name, color, kind: 'bar' | 'line' }]
 */
export function TrendChart({ data, series, height = 280 }) {
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 6, left: -6, bottom: 0 }} barGap={5}>
          <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="4 4" />
          <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={56} tickFormatter={inrCompact} />
          <Tooltip content={<ChartTip />} cursor={{ fill: 'var(--surface-3)', opacity: 0.55 }} />
          {series.map(item =>
            item.kind === 'line' ? (
              <Line
                key={item.key}
                type="monotone"
                dataKey={item.key}
                name={item.name}
                stroke={item.color}
                strokeWidth={2.6}
                dot={{ r: 3, strokeWidth: 2, fill: 'var(--surface)', stroke: item.color }}
                activeDot={{ r: 5 }}
              />
            ) : (
              <Bar key={item.key} dataKey={item.key} name={item.name} fill={item.color} radius={[5, 5, 2, 2]} maxBarSize={22} />
            )
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendLegend({ series }) {
  return (
    <div className="row" style={{ gap: 14, marginTop: 8, fontSize: 12.2, color: 'var(--text-2)', fontWeight: 600 }}>
      {series.map(item => (
        <span key={item.key} className="row-tight">
          <span className="legend-dot" style={{ background: item.color, width: 9, height: 9 }} />
          {item.name}
        </span>
      ))}
    </div>
  );
}

const DONUT_FALLBACK = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#84cc16', '#f97316', '#64748b', '#0ea5e9', '#22c55e'];

export function CategoryDonut({ data, total, centerLabel = 'Spent' }) {
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length) {
    return (
      <div className="empty sm">
        <div className="empty-title">No spending yet this month</div>
        <p className="empty-text">Add an expense to see where your money goes.</p>
      </div>
    );
  }
  const sum = total ?? rows.reduce((acc, row) => acc + (Number(row.amount) || 0), 0);
  const colored = rows.map((row, index) => ({ ...row, fill: row.color || DONUT_FALLBACK[index % DONUT_FALLBACK.length] }));
  return (
    <div className="row" style={{ gap: 16, alignItems: 'center', flexWrap: 'nowrap' }}>
      <div className="donut-wrap" style={{ width: 200, flexShrink: 0, maxWidth: '45%' }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={colored}
              dataKey="amount"
              nameKey="category"
              cx="50%"
              cy="50%"
              innerRadius="66%"
              outerRadius="94%"
              paddingAngle={2}
              stroke="none"
            >
              {colored.map(row => (
                <Cell key={row.category} fill={row.fill} />
              ))}
            </Pie>
            <Tooltip content={<ChartTip total={sum} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center">
          <span className="k">{centerLabel}</span>
          <span className="v">{inrCompact(sum)}</span>
        </div>
      </div>
      <div className="legend" style={{ flex: 1, minWidth: 0, marginTop: 0, maxHeight: 224, overflowY: 'auto' }}>
        {colored.slice(0, 8).map(row => (
          <div className="legend-item" key={row.category}>
            <span className="legend-dot" style={{ background: row.fill }} />
            <span className="legend-name">{row.category}</span>
            <span className="legend-val">{inr(row.amount)}</span>
            <span className="legend-pct">{pct(row.percent ?? (sum > 0 ? ((Number(row.amount) || 0) / sum) * 100 : 0))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DailyBars({ data }) {
  const rows = Array.isArray(data) ? data : [];
  const todayRow = rows.find(row => row.isToday);
  return (
    <div className="chart-box" style={{ height: 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 4, left: -10, bottom: 0 }} barCategoryGap="18%">
          <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="4 4" />
          <XAxis
            dataKey="day"
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            interval={Math.max(0, Math.floor(rows.length / 12) - 1)}
            tickMargin={6}
          />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={50} tickFormatter={inrCompact} />
          <Tooltip content={<ChartTip />} cursor={{ fill: 'var(--surface-3)', opacity: 0.55 }} />
          <Bar dataKey="flexible" name="Flexible" stackId="spend" maxBarSize={16}>
            {rows.map(row => (
              <Cell key={row.date} fill={row.isToday ? '#34d399' : row.isFuture ? 'var(--surface-3)' : '#10b981'} />
            ))}
          </Bar>
          <Bar dataKey="fixed" name="Fixed" stackId="spend" radius={[4, 4, 0, 0]} maxBarSize={16}>
            {rows.map(row => (
              <Cell key={row.date} fill={row.isFuture ? 'var(--surface-3)' : '#6366f1'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      {todayRow ? (
        <div className="hint" style={{ marginTop: 6, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <span className="row-tight"><span className="legend-dot" style={{ background: '#10b981', width: 8, height: 8 }} /> Flexible spend</span>
          <span className="row-tight"><span className="legend-dot" style={{ background: '#6366f1', width: 8, height: 8 }} /> Fixed bills</span>
          <span className="row-tight"><span className="legend-dot" style={{ background: '#34d399', width: 8, height: 8 }} /> Today (day {todayRow.day})</span>
        </div>
      ) : null}
    </div>
  );
}

/** Bar chart where each step is coloured independently (cash bridge / ageing). */
export function ColoredBars({ data, height = 250, xKey = 'name', dataKey = 'value', name = 'Amount', showXAxis = true }) {
  const rows = Array.isArray(data) ? data : [];
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 6, left: -8, bottom: 0 }}>
          <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="4 4" />
          {showXAxis ? <XAxis dataKey={xKey} tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }} tickLine={false} axisLine={false} tickMargin={8} interval={0} /> : null}
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={56} tickFormatter={inrCompact} />
          <Tooltip content={<ChartTip />} cursor={{ fill: 'var(--surface-3)', opacity: 0.55 }} />
          <Bar dataKey={dataKey} name={name} radius={[6, 6, 2, 2]} maxBarSize={54}>
            {rows.map((row, index) => (
              <Cell key={`${row[xKey]}-${index}`} fill={row.fill || DONUT_FALLBACK[index % DONUT_FALLBACK.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
