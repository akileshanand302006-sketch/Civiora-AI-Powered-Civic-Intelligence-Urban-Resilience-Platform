'use client';

import { useEffect, useRef } from 'react';
import './SpecularButton.css';

const PAD = 24;
const TAU = Math.PI * 2;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrap = value => value - Math.floor(value);

const parseRgb = value => {
  const text = String(value || '').trim();
  if (text === 'transparent') return [125, 178, 255];
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const full = hex[1].length === 3 ? hex[1].replace(/./g, ch => ch + ch) : hex[1];
    return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  if (rgb) return [rgb[1], rgb[2], rgb[3]].map(n => clamp(Math.round(parseFloat(n)), 0, 255));
  return [125, 178, 255];
};

const rgba = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1).toFixed(3)})`;

const loopPosition = (x, y, halfX, halfY, r) => {
  const innerX = Math.max(0, halfX - r);
  const innerY = Math.max(0, halfY - r);
  const arc = (Math.PI / 2) * r;
  const quarter = innerX + innerY + arc;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const qx = ax - innerX;
  const qy = ay - innerY;
  let s;
  if (qx > 0 && qy > 0) s = innerY + Math.atan2(qy, qx) * r;
  else if (qx > qy) s = Math.min(ay, innerY);
  else s = innerY + arc + innerX - Math.min(ax, innerX);
  if (x < 0) s = y >= 0 ? 2 * quarter - s : 2 * quarter + s;
  else if (y < 0) s = 4 * quarter - s;
  return wrap(s / Math.max(4 * quarter, 0.0001));
};

const rimPoint = (position, halfX, halfY, r) => {
  const innerX = Math.max(0, halfX - r);
  const innerY = Math.max(0, halfY - r);
  const arc = (Math.PI / 2) * r;
  const quarter = innerX + innerY + arc;
  let s = wrap(position) * 4 * quarter;
  let signX = 1;
  let signY = 1;
  if (s > 3 * quarter) {
    s = 4 * quarter - s;
    signY = -1;
  } else if (s > 2 * quarter) {
    s -= 2 * quarter;
    signX = -1;
    signY = -1;
  } else if (s > quarter) {
    s = 2 * quarter - s;
    signX = -1;
  }
  let x = innerX - (s - innerY - arc);
  let y = halfY;
  if (s <= innerY) {
    x = halfX;
    y = s;
  } else if (s <= innerY + arc) {
    const angle = (s - innerY) / Math.max(r, 0.0001);
    x = innerX + Math.cos(angle) * r;
    y = innerY + Math.sin(angle) * r;
  }
  return [x * signX, y * signY];
};

const traceRoundedBox = (ctx, x, y, w, h, r) => {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
};

const SpecularButton = ({
  children = 'Get Started',
  size = 'md',
  radius = 18,
  tint = '#3B82F6',
  tintOpacity = 0.24,
  blur = 14,
  textColor = '#E6F0FF',
  lineColor = '#7DB2FF',
  baseColor = '#1746A2',
  intensity = 0.95,
  idleIntensity = 0.35,
  shineSize = 12,
  shineFade = 36,
  thickness = 1.2,
  glow = 0.85,
  speed = 0.35,
  followMouse = true,
  proximity = 220,
  autoAnimate = false,
  disabled = false,
  onClick,
  className = '',
  type = 'button',
  style,
  ...rest
}) => {
  const buttonRef = useRef(null);
  const canvasRef = useRef(null);
  const wakeRef = useRef(null);
  const settings = {
    radius: Math.max(0, radius),
    lineColor: String(lineColor),
    baseColor: String(baseColor),
    intensity: Math.max(0, intensity),
    idleIntensity: clamp(idleIntensity, 0, 1),
    shineSize: Math.max(0, shineSize),
    shineFade: Math.max(0, shineFade),
    thickness: Math.max(0, thickness),
    glow: Math.max(0, glow),
    speed,
    followMouse,
    proximity: Math.max(1, proximity),
    autoAnimate,
    disabled
  };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const button = buttonRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!button || !canvas || !ctx) return undefined;

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const view = { width: 1, height: 1, ratio: 1 };
    const pointer = { x: 0, y: 0, known: false };
    const state = { spot: 0, level: 0, press: 0, ready: false };
    let raf = 0;
    let last = 0;
    let visible = true;

    const cornerRadius = s => Math.min(s.radius, view.width / 2, view.height / 2);

    const restSpot = s => {
      const r = cornerRadius(s);
      const inset = r * (1 - Math.SQRT1_2);
      return loopPosition(inset - view.width / 2, view.height / 2 - inset, view.width / 2, view.height / 2, r);
    };

    const aim = s => {
      if (!s.followMouse || s.disabled || !pointer.known) return null;
      const rect = button.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const scale = rect.width / view.width || 1;
      const halfX = view.width / 2;
      const halfY = view.height / 2;
      const x = (pointer.x - rect.left - rect.width / 2) / scale;
      const y = (rect.top + rect.height / 2 - pointer.y) / scale;
      const distance = Math.hypot(Math.max(Math.abs(x) - halfX, 0), Math.max(Math.abs(y) - halfY, 0));
      const t = clamp(1 - distance / s.proximity, 0, 1);
      const near = t * t * (3 - 2 * t);
      const nearest = loopPosition(x, y, halfX, halfY, cornerRadius(s));
      if (distance > 0) return { spot: nearest, near };
      const depth = clamp(Math.min(halfX - Math.abs(x), halfY - Math.abs(y)) / (Math.max(halfY, 1) * 0.8), 0, 1);
      const sway = restSpot(s) - (x / Math.max(halfX, 1)) * 0.06 - (y / Math.max(halfY, 1)) * 0.02;
      const offset = sway - nearest - Math.round(sway - nearest);
      return { spot: wrap(nearest + offset * depth * depth * (3 - 2 * depth)), near };
    };

    const draw = s => {
      const { width, height, ratio } = view;
      if (width < 2 || height < 2 || !canvas.width || !canvas.height) return;

      ctx.save();
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width + PAD * 2, height + PAD * 2);

      const x = PAD;
      const y = PAD;
      const r = cornerRadius(s);
      const cx = x + width / 2;
      const cy = y + height / 2;
      const lineRgb = parseRgb(s.lineColor);
      const baseRgb = parseRgb(s.baseColor);
      const activeAlpha = clamp(s.intensity * (state.level + state.press * 0.75), 0, 1);
      const [rimX, rimY] = rimPoint(state.spot, width / 2, height / 2, r);
      const angle = Math.atan2(-rimY, rimX);

      // Subtle hairline base contour
      traceRoundedBox(ctx, x, y, width, height, r);
      ctx.lineWidth = Math.max(0.75, s.thickness * 0.65);
      ctx.strokeStyle = rgba(baseRgb, 0.28);
      ctx.stroke();

      // Inner soft specular entry glow clipped cleanly inside the pill
      if (s.glow > 0 && activeAlpha > 0.01) {
        ctx.save();
        traceRoundedBox(ctx, x, y, width, height, r);
        ctx.clip();
        const entryX = cx + rimX * 0.72;
        const entryY = cy - rimY * 0.72;
        const poolR = Math.max(width, height) * 0.65;
        const pool = ctx.createRadialGradient(entryX, entryY, 0, entryX, entryY, poolR);
        pool.addColorStop(0, rgba(lineRgb, 0.16 * activeAlpha * Math.min(1.2, s.glow)));
        pool.addColorStop(0.55, rgba(lineRgb, 0.05 * activeAlpha * Math.min(1.2, s.glow)));
        pool.addColorStop(1, rgba(lineRgb, 0));
        ctx.fillStyle = pool;
        ctx.fillRect(x, y, width, height);
        ctx.restore();
      }

      // Specular key + back rim lobes along the rounded perimeter
      if (activeAlpha > 0.01) {
        const span = clamp((s.shineSize + s.shineFade) / 360 + state.press * 0.05, 0.06, 0.38);
        if (typeof ctx.createConicGradient === 'function') {
          const conic = ctx.createConicGradient(angle, cx, cy);
          conic.addColorStop(0, rgba(lineRgb, 0.85 * activeAlpha));
          conic.addColorStop(span, rgba(lineRgb, 0));
          conic.addColorStop(Math.max(span, 0.5 - span), rgba(lineRgb, 0));
          conic.addColorStop(0.5, rgba(lineRgb, 0.36 * activeAlpha));
          conic.addColorStop(Math.min(1, 0.5 + span), rgba(lineRgb, 0));
          conic.addColorStop(1 - span, rgba(lineRgb, 0));
          conic.addColorStop(1, rgba(lineRgb, 0.85 * activeAlpha));
          traceRoundedBox(ctx, x, y, width, height, r);
          if (s.glow > 0) {
            ctx.shadowColor = rgba(lineRgb, 0.45 * activeAlpha * Math.min(1.2, s.glow));
            ctx.shadowBlur = 8 * Math.min(1.4, s.glow);
          }
          ctx.lineWidth = Math.max(0.85, s.thickness);
          ctx.strokeStyle = conic;
          ctx.stroke();
        } else {
          traceRoundedBox(ctx, x, y, width, height, r);
          ctx.lineWidth = Math.max(0.85, s.thickness);
          ctx.strokeStyle = rgba(lineRgb, 0.5 * activeAlpha);
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    const frame = now => {
      raf = 0;
      if (!visible) return;
      const s = settingsRef.current;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const target = aim(s);
      const spinning = s.autoAnimate && !reduce;
      const steering = !!target && target.near > 0;
      if (!state.ready) {
        state.spot = restSpot(s);
        state.level = s.autoAnimate ? 1 : s.idleIntensity;
        state.ready = true;
      }
      let diff = 0;
      if (spinning && !steering) state.spot = wrap(state.spot + (s.speed / TAU) * dt);
      else {
        diff = (steering ? target.spot : restSpot(s)) - state.spot;
        diff -= Math.round(diff);
        state.spot = wrap(state.spot + diff * (1 - Math.exp(-dt * 8)));
      }
      const level = s.autoAnimate ? 1 : s.idleIntensity + (1 - s.idleIntensity) * (target ? target.near : 0);
      state.level += (level - state.level) * (1 - Math.exp(-dt * 7));
      state.press *= Math.exp(-dt * 5);
      draw(s);
      const settling = Math.abs(diff) > 0.0005 || Math.abs(level - state.level) > 0.002 || state.press > 0.005;
      if (settling || (spinning && !steering)) raf = requestAnimationFrame(frame);
      else last = 0;
    };

    const wake = () => {
      if (!raf && visible) raf = requestAnimationFrame(frame);
    };

    const measure = entry => {
      const box = entry?.borderBoxSize?.[0];
      const nextW = Math.max(1, box ? box.inlineSize : button.offsetWidth);
      const nextH = Math.max(1, box ? box.blockSize : button.offsetHeight);
      const nextRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (
        Math.abs(nextW - view.width) < 0.5 &&
        Math.abs(nextH - view.height) < 0.5 &&
        nextRatio === view.ratio &&
        state.ready
      ) {
        return;
      }
      view.width = nextW;
      view.height = nextH;
      view.ratio = nextRatio;
      canvas.width = Math.max(1, Math.round((view.width + PAD * 2) * view.ratio));
      canvas.height = Math.max(1, Math.round((view.height + PAD * 2) * view.ratio));
      if (state.ready) draw(settingsRef.current);
      wake();
    };

    const onPointerMove = event => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.known = true;
      wake();
    };

    const onPointerDown = event => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.known = true;
      if (!settingsRef.current.disabled) state.press = 1;
      wake();
    };

    const onPointerEnd = event => {
      if (event.pointerType === 'mouse') return;
      pointer.known = false;
      wake();
    };

    const onPointerLeave = () => {
      pointer.known = false;
      wake();
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(entries => measure(entries[entries.length - 1]))
        : null;
    resizeObserver?.observe(button);
    const intersection =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(entries => {
            visible = entries.some(entry => entry.isIntersecting);
            if (visible) {
              last = 0;
              wake();
            }
          })
        : null;
    intersection?.observe(button);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    button.addEventListener('pointerdown', onPointerDown);
    measure();
    wakeRef.current = wake;

    return () => {
      cancelAnimationFrame(raf);
      wakeRef.current = null;
      resizeObserver?.disconnect();
      intersection?.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      button.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  useEffect(() => {
    wakeRef.current?.();
  }, [lineColor, baseColor, intensity, idleIntensity, shineSize, shineFade, thickness, glow, autoAnimate, disabled, radius]);

  return (
    <button
      ref={buttonRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`specular-button specular-button--${size}${className ? ` ${className}` : ''}`}
      style={{
        '--sb-radius': `${radius}px`,
        '--sb-tint': tint,
        '--sb-tint-opacity': tintOpacity,
        '--sb-blur': `${blur}px`,
        '--sb-text-color': textColor,
        ...style
      }}
      {...rest}
    >
      <canvas ref={canvasRef} className="specular-button__light" aria-hidden="true" />
      <span className="specular-button__label">{children}</span>
    </button>
  );
};

export default SpecularButton;
