import { useState } from 'react';
import {
  Axis,
  BarSeries,
  Chart,
  LineSeries,
  Position,
  ScaleType,
  Settings,
} from '@elastic/charts';
import '@elastic/charts/theme_light.css';
import { money } from '@fieldwork/shared/rental';

export default function ReportTimeChart({ rows, weekly, payments = false }) {
  const [hovered, setHovered] = useState(null);
  const title = payments ? 'Collections and refunds' : 'Booking requests';
  const frequency = weekly ? 'Weekly' : 'Daily';
  const axisMoney = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const activeRow = hovered ? rows.find((r) => r.start === hovered) : null;
  return (
    <article className="report-card report-time-series">
      <div className="report-card-head">
        <h2>{title}</h2>
        {payments && (
          <div className="report-legend">
            <span>
              <i style={{ background: '#297155' }} /> Collected
            </span>
            <span>
              <i style={{ background: '#ad5440' }} /> Refunded
            </span>
          </div>
        )}
      </div>
      <p>
        {activeRow ? (
          <strong>
            {activeRow.start}
            {weekly ? ' – ' + activeRow.end : ''} ·{' '}
            {payments
              ? `Collected ${money(Math.round(activeRow.collected * 100))} · Refunded ${money(Math.round(-activeRow.refundBar * 100))}`
              : `${activeRow.requests} requests`}
          </strong>
        ) : (
          <>
            {frequency} ·{' '}
            {payments
              ? 'Collections above zero, refunds below zero'
              : 'Requests by creation date'}{' '}
            · IST
          </>
        )}
      </p>
      <div className="report-canvas">
        <Chart>
          <Settings
            ariaLabel={frequency + ' ' + title}
            ariaUseDefaultSummary
            showLegend={false}
            onPointerUpdate={(event) => {
              if (event?.type === 'out') setHovered(null);
              else if (event?.value != null) setHovered(String(event.value));
            }}
          />
          <Axis
            id="dates"
            position={Position.Bottom}
            hideOverlappingTicks
            tickFormat={(day) => String(day).slice(8) + '/' + String(day).slice(5, 7)}
          />
          <Axis
            id="values"
            position={Position.Left}
            ticks={4}
            tickFormat={(n) =>
              payments ? axisMoney.format(n) : Number.isInteger(n) ? String(n) : ''
            }
          />
          {payments ? (
            <>
              <BarSeries
                id="Collected"
                data={rows}
                xScaleType={ScaleType.Ordinal}
                xAccessor="start"
                yAccessors={['collected']}
                color="#297155"
              />
              <BarSeries
                id="Refunded"
                data={rows}
                xScaleType={ScaleType.Ordinal}
                xAccessor="start"
                yAccessors={['refundBar']}
                color="#ad5440"
              />
            </>
          ) : (
            <LineSeries
              id="Requests"
              data={rows}
              xScaleType={ScaleType.Ordinal}
              xAccessor="start"
              yAccessors={['requests']}
              color="#277457"
              lineSeriesStyle={{ point: { visible: true, radius: 3 } }}
            />
          )}
        </Chart>
      </div>
      <details>
        <summary>View {weekly ? 'weekly' : 'daily'} figures</summary>
        <dl className="report-chart-figures">
          {rows.map((r) => (
            <div key={r.start}>
              <dt>
                {r.start}
                {weekly ? ' – ' + r.end : ''}
              </dt>
              <dd>
                {payments
                  ? money(Math.round(r.collected * 100)) +
                    ' collected · ' +
                    money(Math.round(-r.refundBar * 100)) +
                    ' refunded'
                  : r.requests + ' requests'}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </article>
  );
}
