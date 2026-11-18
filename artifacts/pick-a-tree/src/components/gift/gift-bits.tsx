import { type ReactNode } from 'react';
import { FlaskConical, Users, Wheat } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MODE_LABEL } from '@/lib/gift-flow';

export const giftBtn = 'inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-6 py-3 text-sm font-semibold text-ivory transition-[opacity,transform] hover:-translate-y-0.5 hover:opacity-95 disabled:pointer-events-none disabled:opacity-45';
export const giftBtn2 = 'inline-flex items-center justify-center gap-2 rounded-full border border-emerald/70 bg-card px-5 py-2.5 text-sm font-semibold text-emerald transition-colors hover:bg-secondary disabled:pointer-events-none disabled:opacity-45';
export const giftInput = 'w-full rounded-xl border border-input bg-card px-4 py-3 text-sm outline-none transition-shadow focus:border-leaf focus:ring-4 focus:ring-leaf/15';

export function ModeChip({ mode, className }: { mode: string; className?: string }) {
  const Icon = mode === 'shared-tree' ? Users : Wheat;
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full border border-gift/30 bg-gift/8 px-3 py-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-gift', className)} data-testid={`chip-mode-${mode}`}><Icon className="h-3 w-3" />{MODE_LABEL[mode] ?? mode}</span>;
}

export function TestBanner({ children }: { children?: ReactNode }) {
  return <div role="note" className="flex items-start gap-3 rounded-2xl border border-harvest/45 bg-harvest/10 px-5 py-4 text-sm text-soil" data-testid="banner-test">
    <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
    <div>{children ?? 'Test mode. No real money is collected and no real harvest entitlement is created.'}</div>
  </div>;
}

export function Fact({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return <div className="min-w-0"><dt className="eyebrow text-[10px] text-muted-foreground">{k}</dt><dd className={cn('mt-1 break-words font-medium text-foreground', mono && 'font-mono text-[13px] break-all')}>{v}</dd></div>;
}

/** Thin gilt rule with a centred diamond, echoing the printed certificate. */
export function GiltRule({ className }: { className?: string }) {
  return <div aria-hidden className={cn('flex items-center gap-3 text-gift', className)}><span className="h-px flex-1 bg-current opacity-40" /><span className="h-1.5 w-1.5 rotate-45 bg-current" /><span className="h-px flex-1 bg-current opacity-40" /></div>;
}
