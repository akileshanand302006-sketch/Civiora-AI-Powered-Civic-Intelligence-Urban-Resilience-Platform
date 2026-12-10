import React from 'react';
import {
  LiquidGlassSurface,
  type LiquidGlassSurfaceProps,
} from '../../components/reactbits';

export type GlassTier = 'ultra' | 'strong' | 'medium' | 'soft' | 'floating';
export type GlassDepth = 'flat' | 'subtle' | '3d';
export type GlassSurfaceMode = 'liquid' | 'frosted';

const GlassSurfaceModeContext = React.createContext<GlassSurfaceMode>('frosted');

export const GlassSurfaceModeProvider: React.FC<{
  mode: GlassSurfaceMode;
  children: React.ReactNode;
}> = ({ mode, children }) => (
  <GlassSurfaceModeContext.Provider value={mode}>{children}</GlassSurfaceModeContext.Provider>
);

export interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  tier?: GlassTier;
  depth?: GlassDepth;
  glow?: boolean;
  glowColor?: string;
  specular?: boolean;
  interactive?: boolean;
  refraction?: boolean;
  renderer?: LiquidGlassSurfaceProps['renderer'];
  distortionScale?: number;
  displace?: number;
  backgroundOpacity?: number;
  saturation?: number;
  brightness?: number;
  opacity?: number;
  blur?: number;
  borderWidth?: number;
  borderRadius?: number;
  width?: number | string;
  height?: number | string;
  backdrop?: LiquidGlassSurfaceProps['backdrop'];
  shape?: string;
  className?: string;
  children: React.ReactNode;
}

const TIER_PRESETS: Record<
  GlassTier,
  {
    distortionScale: number;
    displace: number;
    backgroundOpacity: number;
    blur: number;
    saturation: number;
    frostedBg: string;
    liquidBg: string;
  }
> = {
  ultra: {
    distortionScale: -48,
    displace: 0.45,
    backgroundOpacity: 0.22,
    blur: 11,
    saturation: 1.24,
    frostedBg: 'linear-gradient(145deg, rgba(16, 40, 108, 0.56) 0%, rgba(7, 18, 56, 0.78) 100%)',
    liquidBg: 'rgba(9, 23, 71, 0.46)',
  },
  strong: {
    distortionScale: -42,
    displace: 0.42,
    backgroundOpacity: 0.18,
    blur: 11,
    saturation: 1.2,
    frostedBg: 'linear-gradient(145deg, rgba(16, 40, 108, 0.48) 0%, rgba(7, 18, 56, 0.68) 100%)',
    liquidBg: 'rgba(9, 23, 71, 0.38)',
  },
  medium: {
    distortionScale: -36,
    displace: 0.38,
    backgroundOpacity: 0.14,
    blur: 10,
    saturation: 1.18,
    frostedBg: 'linear-gradient(145deg, rgba(16, 40, 108, 0.42) 0%, rgba(7, 18, 56, 0.62) 100%)',
    liquidBg: 'rgba(9, 23, 71, 0.34)',
  },
  soft: {
    distortionScale: -28,
    displace: 0.32,
    backgroundOpacity: 0.1,
    blur: 9,
    saturation: 1.14,
    frostedBg: 'linear-gradient(145deg, rgba(16, 40, 108, 0.3) 0%, rgba(7, 18, 56, 0.48) 100%)',
    liquidBg: 'rgba(9, 23, 71, 0.24)',
  },
  floating: {
    distortionScale: -40,
    displace: 0.4,
    backgroundOpacity: 0.18,
    blur: 11,
    saturation: 1.2,
    frostedBg: 'linear-gradient(145deg, rgba(16, 40, 108, 0.48) 0%, rgba(7, 18, 56, 0.68) 100%)',
    liquidBg: 'rgba(9, 23, 71, 0.38)',
  },
};

function resolveBorderRadius(
  explicitRadius: number | undefined,
  styleRadius: React.CSSProperties['borderRadius'],
): number {
  if (typeof explicitRadius === 'number') return explicitRadius;
  if (typeof styleRadius === 'number') return styleRadius;
  if (typeof styleRadius === 'string') {
    const parsed = parseInt(styleRadius, 10);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return 20;
}

export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  tier = 'medium',
  depth = 'subtle',
  glow = false,
  glowColor,
  specular = true,
  interactive = false,
  refraction,
  renderer = 'auto',
  distortionScale,
  displace,
  backgroundOpacity,
  saturation,
  brightness = 50,
  opacity = 0.93,
  blur,
  borderWidth = 0.07,
  borderRadius,
  width,
  height,
  backdrop,
  shape,
  className = '',
  children,
  style,
  ...props
}) => {
  const modeFromContext = React.useContext(GlassSurfaceModeContext);
  const effectiveRefraction = refraction ?? modeFromContext === 'liquid';
  const preset = TIER_PRESETS[tier];
  const resolvedRadius = resolveBorderRadius(borderRadius, style?.borderRadius);
  const fullHeight = /\bh-100\b/.test(className) || style?.height === '100%';

  const depthShadow =
    depth === '3d'
      ? '0 22px 52px -12px rgba(3, 8, 28, 0.62)'
      : depth === 'subtle'
      ? '0 12px 32px -10px rgba(3, 8, 28, 0.44)'
      : undefined;

  const customGlowShadow = glow
    ? `0 0 32px ${glowColor || 'var(--cp-ambient-glow)'}, 0 16px 40px -10px rgba(3, 8, 28, 0.52)`
    : undefined;

  const outerStyle: React.CSSProperties = {
    background: style?.background ?? style?.backgroundColor ?? (effectiveRefraction ? preset.liquidBg : preset.frostedBg),
    border: style?.border ?? 'none',
    borderColor: style?.borderColor,
    boxShadow: style?.boxShadow ?? customGlowShadow ?? depthShadow,
    borderRadius: style?.borderRadius ?? `${resolvedRadius}px`,
    overflow: style?.overflow,
    minHeight: style?.minHeight,
    maxHeight: style?.maxHeight,
    maxWidth: style?.maxWidth,
    transition: style?.transition,
  };

  const innerStyle: React.CSSProperties = {
    ...style,
    background: undefined,
    backgroundColor: undefined,
    border: undefined,
    borderColor: undefined,
    boxShadow: undefined,
    borderRadius: undefined,
    width: '100%',
    height: fullHeight ? '100%' : undefined,
  };

  return (
    <LiquidGlassSurface
      width={width ?? style?.width ?? '100%'}
      height={height ?? (fullHeight ? '100%' : style?.height ?? 'auto')}
      borderRadius={resolvedRadius}
      borderWidth={borderWidth}
      brightness={brightness}
      opacity={opacity}
      blur={blur ?? preset.blur}
      displace={displace ?? preset.displace}
      backgroundOpacity={backgroundOpacity ?? preset.backgroundOpacity}
      saturation={saturation ?? preset.saturation}
      distortionScale={distortionScale ?? preset.distortionScale}
      redOffset={0}
      greenOffset={2}
      blueOffset={4}
      refraction={effectiveRefraction}
      renderer={renderer}
      backdrop={backdrop}
      shape={shape}
      className={`cp-glass-surface ${interactive || tier === 'floating' ? 'glass-floating' : ''} ${fullHeight ? 'h-100' : ''} ${specular ? 'cp-glass-specular' : ''}`.trim()}
      style={outerStyle}
    >
      <div className={`cp-glass-inner ${className}`.trim()} style={innerStyle} {...props}>
        {children}
      </div>
    </LiquidGlassSurface>
  );
};
