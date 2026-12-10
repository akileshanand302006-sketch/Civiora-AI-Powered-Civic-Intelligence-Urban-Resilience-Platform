import React from 'react';
import { GlassSurface, type GlassTier, type GlassDepth } from './GlassSurface';
import { TiltedCard, TiltedCardLayer } from '../../components/reactbits';

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tier?: GlassTier;
  depth?: GlassDepth;
  tilt?: boolean;
  glow?: boolean;
  stepNumber?: string;
  statusDot?: 'ice' | 'primary' | 'success' | 'warning' | 'danger';
  captionText?: string;
  showTooltip?: boolean;
  rotateAmplitude?: number;
  scaleOnHover?: number;
  glare?: number;
  glareColor?: string;
  shadow?: number;
  backContent?: React.ReactNode;
  flipOnClick?: boolean;
  children: React.ReactNode;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  tier = 'floating',
  depth = 'subtle',
  tilt = true,
  glow = false,
  stepNumber,
  statusDot,
  captionText,
  showTooltip = false,
  rotateAmplitude = 8,
  scaleOnHover = 1.018,
  glare = 0.42,
  glareColor = '#7DB2FF',
  shadow = 0.45,
  backContent,
  flipOnClick = true,
  children,
  className = '',
  style,
  ...props
}) => {
  const fullHeight = /\bh-100\b/.test(className);

  const surfaceBody = (
    <GlassSurface
      tier={tier}
      depth={depth}
      glow={glow}
      className={className}
      style={{
        borderRadius: '20px',
        overflow: 'hidden',
        ...style,
      }}
      {...props}
    >
      {(stepNumber || statusDot) && (
        <div
          className="d-flex justify-content-between align-items-center mb-3 position-relative"
          style={{ zIndex: 2 }}
        >
          {stepNumber ? <span className="glass-step-num">{stepNumber}</span> : <span />}
          {statusDot && <span className={`glass-status-dot dot-${statusDot}`} />}
        </div>
      )}
      {tilt ? <TiltedCardLayer depth={12}>{children}</TiltedCardLayer> : children}
    </GlassSurface>
  );

  if (!tilt) {
    return (
      <div
        style={{
          position: 'relative',
          height: fullHeight ? '100%' : undefined,
        }}
      >
        {surfaceBody}
      </div>
    );
  }

  return (
    <TiltedCard
      containerWidth="100%"
      containerHeight="auto"
      imageWidth="100%"
      imageHeight="auto"
      radius={20}
      rotateAmplitude={rotateAmplitude}
      scaleOnHover={scaleOnHover}
      glare={glare}
      glareColor={glareColor}
      shadow={shadow}
      smoothness={0.62}
      intro={false}
      captionText={captionText}
      showTooltip={showTooltip}
      backContent={backContent}
      flipOnClick={flipOnClick}
      className={fullHeight ? 'h-100' : undefined}
    >
      {surfaceBody}
    </TiltedCard>
  );
};
