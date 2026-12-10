import React, { useEffect, useRef } from 'react';
import {
  Chart,
  BarController,
  BarElement,
  DoughnutController,
  ArcElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler,
  type ChartConfiguration,
} from 'chart.js';
import { GlassSurface } from '../../design-system/components';
import { EmptyState } from '../shared/EmptyState';

Chart.register(
  BarController,
  BarElement,
  DoughnutController,
  ArcElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler,
);

const PALETTE = ['#3B82F6', '#7DB2FF', '#1746A2', '#0D2C8E', '#E6F0FF', '#21D98B', '#FFB547'];

interface BaseChartProps {
  title: string;
  icon?: string;
  height?: number;
}

const ChartCardShell: React.FC<
  BaseChartProps & { isEmpty: boolean; emptyMessage?: string; children: React.ReactNode }
> = ({ title, icon = 'bi-bar-chart-fill', isEmpty, emptyMessage, children }) => (
  <GlassSurface tier="medium" depth="subtle" glow className="p-3 p-md-4 h-100" style={{ borderRadius: '18px' }}>
    <h6 className="fw-bold mb-3 d-flex align-items-center gap-2 text-white">
      <i className={`bi ${icon} text-info`} />
      {title}
    </h6>
    {isEmpty ? (
      <EmptyState
        icon="bi-graph-up"
        title="Awaiting Real Telemetry"
        message={emptyMessage || 'No backend records available yet for this chart.'}
      />
    ) : (
      children
    )}
  </GlassSurface>
);

export const CategoryBarChart: React.FC<{
  title?: string;
  items: Array<{ category: string; count: number }>;
  height?: number;
}> = ({ title = 'Distribution Breakdown', items, height = 240 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || items.length === 0) return undefined;

    const labels = items.map((i) => i.category.replace(/_/g, ' '));
    const values = items.map((i) => i.count);

    const config: ChartConfiguration<'bar'> = {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Reports',
            data: values,
            backgroundColor: values.map((_, idx) => `${PALETTE[idx % PALETTE.length]}CC`),
            borderColor: values.map((_, idx) => PALETTE[idx % PALETTE.length]),
            borderWidth: 1.5,
            borderRadius: 8,
            maxBarThickness: 36,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(9, 23, 71, 0.95)',
            titleColor: '#E6F0FF',
            bodyColor: '#7DB2FF',
            borderColor: 'rgba(125, 178, 255, 0.35)',
            borderWidth: 1,
          },
        },
        scales: {
          x: {
            ticks: { color: '#A9C5F5', font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#A9C5F5', precision: 0, font: { size: 11 } },
            grid: { color: 'rgba(125, 178, 255, 0.14)' },
          },
        },
      },
    };

    const instance = new Chart(canvas, config);
    return () => instance.destroy();
  }, [items]);

  return (
    <ChartCardShell title={title} icon="bi-bar-chart-fill" isEmpty={items.length === 0}>
      <div style={{ height }}>
        <canvas ref={canvasRef} aria-label={title} />
      </div>
    </ChartCardShell>
  );
};

export const StatusDoughnutChart: React.FC<{
  title?: string;
  items: Array<{ status: string; count: number }>;
  height?: number;
}> = ({ title = 'Lifecycle Status Split', items, height = 240 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || items.length === 0) return undefined;

    const config: ChartConfiguration<'doughnut'> = {
      type: 'doughnut',
      data: {
        labels: items.map((i) => i.status.replace(/_/g, ' ')),
        datasets: [
          {
            data: items.map((i) => i.count),
            backgroundColor: items.map((_, idx) => `${PALETTE[idx % PALETTE.length]}D8`),
            borderColor: '#091747',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#A9C5F5', boxWidth: 10, padding: 14, font: { size: 11 } },
          },
          tooltip: {
            backgroundColor: 'rgba(9, 23, 71, 0.95)',
            titleColor: '#E6F0FF',
            bodyColor: '#7DB2FF',
            borderColor: 'rgba(125, 178, 255, 0.35)',
            borderWidth: 1,
          },
        },
      },
    };

    const instance = new Chart(canvas, config);
    return () => instance.destroy();
  }, [items]);

  return (
    <ChartCardShell title={title} icon="bi-pie-chart-fill" isEmpty={items.length === 0}>
      <div style={{ height }}>
        <canvas ref={canvasRef} aria-label={title} />
      </div>
    </ChartCardShell>
  );
};

export const TrendLineChart: React.FC<{
  title?: string;
  items: Array<{ label: string; count: number }>;
  height?: number;
}> = ({ title = 'Reporting & Resolution Trend', items, height = 240 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || items.length === 0) return undefined;

    const config: ChartConfiguration<'line'> = {
      type: 'line',
      data: {
        labels: items.map((i) => i.label),
        datasets: [
          {
            label: 'Volume',
            data: items.map((i) => i.count),
            borderColor: '#7DB2FF',
            backgroundColor: 'rgba(59, 130, 246, 0.22)',
            pointBackgroundColor: '#3B82F6',
            pointBorderColor: '#E6F0FF',
            tension: 0.35,
            fill: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(9, 23, 71, 0.95)',
            titleColor: '#E6F0FF',
            bodyColor: '#7DB2FF',
            borderColor: 'rgba(125, 178, 255, 0.35)',
            borderWidth: 1,
          },
        },
        scales: {
          x: {
            ticks: { color: '#A9C5F5', font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#A9C5F5', precision: 0, font: { size: 11 } },
            grid: { color: 'rgba(125, 178, 255, 0.14)' },
          },
        },
      },
    };

    const instance = new Chart(canvas, config);
    return () => instance.destroy();
  }, [items]);

  return (
    <ChartCardShell title={title} icon="bi-graph-up-arrow" isEmpty={items.length === 0}>
      <div style={{ height }}>
        <canvas ref={canvasRef} aria-label={title} />
      </div>
    </ChartCardShell>
  );
};
