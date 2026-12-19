import * as React from 'react';
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: 'primary'|'secondary'|'ghost'|'danger'|'outline'; size?: 'xs'|'sm'|'md'|'lg'; loading?: boolean; }
export interface BadgeProps { children: React.ReactNode; severity?: 'critical'|'high'|'medium'|'low'; status?: 'open'|'resolved'|'ignored'|'ai_failed'|'dispatched'; className?: string; dot?: boolean; }
export interface CardProps extends React.HTMLAttributes<HTMLDivElement> { hover?: boolean; padding?: 'sm'|'md'|'lg'|'none'; }
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> { icon?: React.ReactNode; suffix?: React.ReactNode; }
export interface EmptyStateProps { icon?: React.ReactNode; title: string; description?: string; action?: React.ReactNode; className?: string; }
export interface SkeletonProps { className?: string; }
export interface JinniLogoProps { size?: number; variant?: 'full'|'icon'; className?: string; }

export interface JinniLoaderProps { variant?: 'float'|'rise'|'ring'|'fill'; size?: number; label?: string; className?: string; }
