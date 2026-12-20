import React from 'react';

/* ---------- 按钮 ---------- */
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'soft' | 'danger-soft';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
};
export function Button({
  variant = 'primary',
  size = 'md',
  block,
  className = '',
  ...rest
}: BtnProps) {
  return (
    <button
      className={`btn btn-${variant} btn-${size} ${block ? 'btn-block' : ''} ${className}`}
      {...rest}
    />
  );
}

/* ---------- 徽章 ---------- */
type Tone = 'success' | 'warning' | 'error' | 'info' | 'primary' | 'neutral';
export function Badge({
  tone = 'neutral',
  children,
  className = '',
  style,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span className={`badge badge-${tone} ${className}`} style={style}>
      {children}
    </span>
  );
}

/* ---------- 玻璃卡片 ---------- */
export function GlassCard({
  children,
  className = '',
  hoverable,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { hoverable?: boolean }) {
  return (
    <div className={`glass-card ${hoverable ? 'hoverable' : ''} ${className}`} {...rest}>
      {children}
    </div>
  );
}

/* ---------- 进度条 ---------- */
export function Progress({ value, success }: { value: number; success?: boolean }) {
  return (
    <div className={`progress ${success ? 'success' : ''}`}>
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

/* ---------- 迷你趋势线 ---------- */
export function Sparkline({
  data,
  color = 'var(--primary)',
  height = 34,
}: {
  data: number[];
  color?: string;
  height?: number;
}) {
  const w = 120;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const pts = data.map((v, i) => {
    const x = (i / Math.max(data.length - 1, 1)) * w;
    const y = height - 3 - ((v - min) / range) * (height - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const gid = `sg-${color.replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${pts.join(' ')} ${w},${height}`} fill={`url(#${gid})`} />
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ---------- 数值显示 ---------- */
export function Num({ children }: { children: React.ReactNode }) {
  return <span className="num">{children}</span>;
}
