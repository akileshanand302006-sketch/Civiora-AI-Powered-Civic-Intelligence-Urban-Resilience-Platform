import React from 'react';
import { GlassSurface } from '../../design-system/components';
import { AnimatedContent, TiltedCard, TiltedCardLayer } from '../reactbits';
import { CategoryBarChart } from '../charts/CosmicCharts';

export interface StatCardItem {
  label: string;
  value: string | number;
  icon: string;
  accent?: string;
  helper?: string;
}

export const MetricGrid: React.FC<{ items: StatCardItem[] }> = ({ items }) => (
  <AnimatedContent
    className="row g-3 mb-4"
    distance={20}
    duration={0.48}
    ease="power3.out"
    stagger={0.05}
    trigger="mount"
  >
    {items.map((item) => (
      <div
        key={item.label}
        className="col-6 col-md-4 col-xl-3"
      >
        <TiltedCard
          containerWidth="100%"
          containerHeight="auto"
          imageWidth="100%"
          imageHeight="auto"
          radius={18}
          rotateAmplitude={9}
          scaleOnHover={1.025}
          glare={0.44}
          glareColor={item.accent || '#7DB2FF'}
          shadow={0.42}
          smoothness={0.62}
          intro={false}
          className="h-100"
        >
          <GlassSurface
            tier="medium"
            depth="subtle"
            glow
            className="p-3 h-100 d-flex flex-column justify-content-between"
            style={{ borderRadius: '18px' }}
          >
            <TiltedCardLayer depth={10} className="d-flex flex-column justify-content-between h-100">
              <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                <span className="small text-secondary fw-medium">{item.label}</span>
                <span
                  className="rounded-3 d-inline-flex align-items-center justify-content-center flex-shrink-0"
                  style={{
                    width: 34,
                    height: 34,
                    background: `${item.accent || '#3B82F6'}24`,
                    color: item.accent || '#7DB2FF',
                  }}
                >
                  <i className={`bi ${item.icon}`} />
                </span>
              </div>
              <div className="fs-3 fw-bold cp-metric-num" style={{ color: item.accent || '#E6F0FF' }}>
                {item.value}
              </div>
              {item.helper && <div className="text-secondary mt-1" style={{ fontSize: '0.72rem' }}>{item.helper}</div>}
            </TiltedCardLayer>
          </GlassSurface>
        </TiltedCard>
      </div>
    ))}
  </AnimatedContent>
);

export const CategoryDistributionChart: React.FC<{
  title?: string;
  items: Array<{ category: string; count: number }>;
}> = ({ title = 'Distribution Breakdown', items }) => (
  <CategoryBarChart title={title} items={items} />
);
