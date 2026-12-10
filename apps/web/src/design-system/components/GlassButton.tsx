import React from 'react';
import { SpecularButton } from '../../components/reactbits';

export interface GlassButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'ice' | 'icon';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  pill?: boolean;
  glow?: boolean;
  loading?: boolean;
  icon?: string; // bootstrap icon class name without 'bi '
  iconRight?: string;
  children?: React.ReactNode;
}

const VARIANT_SPECULAR_MAP: Record<
  NonNullable<GlassButtonProps['variant']>,
  {
    tint: string;
    tintOpacity: number;
    blur: number;
    textColor: string;
    lineColor: string;
    baseColor: string;
    intensity: number;
    idleIntensity: number;
    glow: number;
  }
> = {
  primary: {
    tint: '#3B82F6',
    tintOpacity: 0.62,
    blur: 14,
    textColor: '#E6F0FF',
    lineColor: '#E6F0FF',
    baseColor: '#1746A2',
    intensity: 1,
    idleIntensity: 0.42,
    glow: 0.9,
  },
  secondary: {
    tint: '#0D2C8E',
    tintOpacity: 0.36,
    blur: 18,
    textColor: '#E6F0FF',
    lineColor: '#7DB2FF',
    baseColor: '#1746A2',
    intensity: 0.85,
    idleIntensity: 0.32,
    glow: 0.55,
  },
  ice: {
    tint: '#7DB2FF',
    tintOpacity: 0.24,
    blur: 18,
    textColor: '#E6F0FF',
    lineColor: '#7DB2FF',
    baseColor: '#3B82F6',
    intensity: 0.95,
    idleIntensity: 0.38,
    glow: 0.85,
  },
  danger: {
    tint: '#FF536B',
    tintOpacity: 0.56,
    blur: 14,
    textColor: '#FFFFFF',
    lineColor: '#FF94A3',
    baseColor: '#8B1D2C',
    intensity: 0.95,
    idleIntensity: 0.38,
    glow: 0.85,
  },
  success: {
    tint: '#21D98B',
    tintOpacity: 0.46,
    blur: 14,
    textColor: '#E6F0FF',
    lineColor: '#8CF4C4',
    baseColor: '#0F6B43',
    intensity: 0.9,
    idleIntensity: 0.36,
    glow: 0.8,
  },
  ghost: {
    tint: '#1746A2',
    tintOpacity: 0.14,
    blur: 14,
    textColor: '#A9C5F5',
    lineColor: '#7DB2FF',
    baseColor: '#0D2C8E',
    intensity: 0.72,
    idleIntensity: 0.2,
    glow: 0.4,
  },
  icon: {
    tint: '#0D2C8E',
    tintOpacity: 0.4,
    blur: 16,
    textColor: '#E6F0FF',
    lineColor: '#7DB2FF',
    baseColor: '#1746A2',
    intensity: 0.85,
    idleIntensity: 0.3,
    glow: 0.65,
  },
};

export const GlassButton: React.FC<GlassButtonProps> = ({
  variant = 'primary',
  size = 'md',
  pill = true,
  glow = false,
  loading = false,
  icon,
  iconRight,
  children,
  className = '',
  disabled,
  style,
  type = 'button',
  ...props
}) => {
  const radiusMap: Record<string, number> = {
    xs: pill ? 999 : 10,
    sm: pill ? 999 : 12,
    md: pill ? 999 : 16,
    lg: pill ? 999 : 20,
    xl: pill ? 999 : 24,
  };
  const resolvedRadius = variant === 'icon' ? 999 : radiusMap[size] ?? (pill ? 999 : 16);
  const spec = VARIANT_SPECULAR_MAP[variant] || VARIANT_SPECULAR_MAP.primary;

  const iconDimensions: React.CSSProperties | undefined =
    variant === 'icon'
      ? {
          width: size === 'xs' ? '30px' : size === 'sm' ? '34px' : size === 'lg' ? '48px' : '40px',
          height: size === 'xs' ? '30px' : size === 'sm' ? '34px' : size === 'lg' ? '48px' : '40px',
          padding: 0,
        }
      : undefined;

  return (
    <SpecularButton
      type={type}
      size={variant === 'icon' ? 'icon' : size}
      radius={resolvedRadius}
      tint={spec.tint}
      tintOpacity={spec.tintOpacity}
      blur={spec.blur}
      textColor={spec.textColor}
      lineColor={spec.lineColor}
      baseColor={spec.baseColor}
      intensity={spec.intensity}
      idleIntensity={spec.idleIntensity}
      glow={glow ? Math.max(spec.glow, 1.1) : spec.glow}
      followMouse
      proximity={220}
      disabled={disabled || loading}
      className={`cp-specular-btn ${className}`.trim()}
      style={{
        ...iconDimensions,
        ...style,
      }}
      {...props}
    >
      {loading ? (
        <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true" />
      ) : icon ? (
        <i className={`bi bi-${icon}`} />
      ) : null}
      {children}
      {iconRight && !loading && <i className={`bi bi-${iconRight} ms-1`} />}
    </SpecularButton>
  );
};
