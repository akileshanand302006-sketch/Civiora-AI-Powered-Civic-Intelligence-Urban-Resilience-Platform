import React from 'react';
import { GlassSurface, type GlassTier, type GlassDepth } from './GlassSurface';

export interface GlassPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'subtle' | 'interactive';
  glow?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const GlassPanel: React.FC<GlassPanelProps> = ({
  variant = 'default',
  glow = false,
  className = '',
  children,
  style,
  ...props
}) => {
  const tier: GlassTier =
    variant === 'subtle' ? 'soft' : variant === 'interactive' ? 'floating' : 'strong';
  const depth: GlassDepth = variant === 'subtle' ? 'flat' : 'subtle';

  return (
    <GlassSurface
      tier={tier}
      depth={depth}
      glow={glow}
      interactive={variant === 'interactive'}
      className={className}
      style={{ borderRadius: '20px', ...style }}
      {...props}
    >
      {children}
    </GlassSurface>
  );
};
