import React from 'react';

const TONE_MAP = {
  primary: {
    pill: 'bg-lt-primary-tint text-lt-primary border-lt-primary-border',
    icon: 'text-lt-neutral-subtle',
  },
  secondary: {
    pill: 'bg-lt-secondary-tint text-lt-secondary-dark border-lt-secondary-border',
    icon: 'text-lt-neutral-subtle',
  },
  tertiary: {
    pill: 'bg-lt-tertiary-tint text-lt-tertiary-text border-lt-tertiary-border',
    icon: 'text-lt-neutral-subtle',
  },
  error: {
    pill: 'bg-lt-error-tint text-lt-error border-lt-error-border',
    icon: 'text-lt-error',
  },
  neutral: {
    pill: 'bg-lt-surface-canvas text-lt-neutral-muted border-lt-border',
    icon: 'text-lt-neutral-subtle',
  },
} as const;

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  eyebrowIcon?: string;
  eyebrowPulse?: boolean;
  eyebrowTone?: 'primary' | 'secondary' | 'tertiary';
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  eyebrow: _eyebrow,
  eyebrowIcon: _eyebrowIcon,
  eyebrowPulse: _eyebrowPulse = false,
  eyebrowTone: _eyebrowTone = 'primary',
  actions,
  children,
  className = '',
}) => {
  return (
    <section className={`pb-1 ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-xl lg:text-[22px] font-bold tracking-tight text-lt-neutral">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[13px] text-lt-neutral-muted leading-relaxed">{subtitle}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {children && <div className="mt-4 pt-4 border-t border-lt-border">{children}</div>}
    </section>
  );
};

export interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: string;
  tone?: keyof typeof TONE_MAP;
  onClick?: () => void;
  className?: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  sub,
  icon,
  tone = 'primary',
  onClick,
  className = '',
}) => {
  const interactiveCls = onClick
    ? 'text-left hover:border-lt-primary transition-colors cursor-pointer group w-full'
    : '';
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-lt-neutral-muted">
          {label}
        </span>
        {icon && (
          <span
            className={`material-symbols-outlined text-[18px] shrink-0 transition-colors ${
              tone === 'error'
                ? 'text-lt-error'
                : 'text-lt-neutral-subtle group-hover:text-lt-primary'
            }`}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2.5 text-2xl lg:text-[26px] font-bold text-lt-neutral font-mono tracking-tight">
        {value}
      </div>
      {sub && <div className="mt-2 text-[12px] text-lt-neutral-muted">{sub}</div>}
    </>
  );

  const baseCls = `bg-lt-surface-card border border-lt-border rounded-xl p-5 flex flex-col justify-between ${interactiveCls} ${className}`;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseCls}>
        {body}
      </button>
    );
  }

  return <div className={baseCls}>{body}</div>;
};

export interface SurfaceCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerRight?: React.ReactNode;
  accent?: 'none' | 'primary' | 'secondary' | 'error';
  noPadding?: boolean;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  title,
  subtitle,
  headerRight,
  accent = 'none',
  noPadding = false,
  className = '',
  bodyClassName = '',
  children,
}) => {
  const hasHeader = Boolean(title || subtitle || headerRight);
  const borderCls =
    accent === 'error' ? 'border-lt-error-border' : 'border-lt-border';

  return (
    <div
      className={`bg-lt-surface-card rounded-xl border ${borderCls} overflow-hidden ${className}`}
    >
      {hasHeader && (
        <div
          className={`px-5 py-4 border-b ${
            accent === 'error' ? 'border-lt-error-border bg-lt-error-tint' : 'border-lt-border/70 bg-lt-surface-card'
          } flex flex-wrap items-center justify-between gap-2`}
        >
          <div>
            {title && (
              <h2
                className={`text-[14.5px] font-bold ${
                  accent === 'error' ? 'text-lt-error' : 'text-lt-neutral'
                }`}
              >
                {title}
              </h2>
            )}
            {subtitle && <p className="text-[12px] text-lt-neutral-muted mt-0.5">{subtitle}</p>}
          </div>
          {headerRight && <div className="flex items-center gap-2 shrink-0">{headerRight}</div>}
        </div>
      )}
      <div className={`${noPadding ? '' : 'p-5'} ${bodyClassName}`}>{children}</div>
    </div>
  );
};

export interface StatePanelProps {
  variant: 'loading' | 'empty' | 'error';
  title: string;
  description?: string;
  icon?: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

export const StatePanel: React.FC<StatePanelProps> = ({
  variant,
  title,
  description,
  icon,
  action,
  compact = false,
  className = '',
}) => {
  const resolvedIcon =
    icon ||
    (variant === 'loading' ? 'progress_activity' : variant === 'error' ? 'error' : 'inbox');

  const toneCls =
    variant === 'error'
      ? 'bg-lt-error-tint border-lt-error-border text-lt-error'
      : 'bg-lt-surface-card border-lt-border text-lt-neutral-muted';

  return (
    <div
      className={`${
        compact ? 'py-8 px-4' : 'rounded-xl border p-8'
      } text-center space-y-2 ${compact ? '' : toneCls} ${className}`}
    >
      <span
        className={`material-symbols-outlined text-3xl ${
          variant === 'loading'
            ? 'animate-spin text-lt-primary'
            : variant === 'error'
              ? 'text-lt-error'
              : 'text-lt-neutral-subtle'
        }`}
      >
        {resolvedIcon}
      </span>
      <p
        className={`text-[13px] font-bold ${
          variant === 'error' ? 'text-lt-error' : 'text-lt-neutral'
        }`}
      >
        {title}
      </p>
      {description && <p className="text-[12px] text-lt-neutral-muted">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
};
