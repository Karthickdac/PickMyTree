import { type ReactNode } from 'react';
import { Check, Minus, Truck, Warehouse, Coins, ArrowRight } from 'lucide-react';
import { formatPaise } from '@/lib/brand';
import { cn } from '@/lib/utils';
import { ALLOCATION, FULFIL, lines, type PlanView } from './plan-model';

const METHOD_ICON: Record<string, ReactNode> = {
  pickup: <Warehouse className="h-3.5 w-3.5" />, delivery: <Truck className="h-3.5 w-3.5" />, 'sale-settlement': <Coins className="h-3.5 w-3.5" />,
};
const METHOD_STYLE: Record<string, string> = {
  pickup: 'border-[#cbdcc6] bg-[#edf5e8] text-[#24513a]',
  delivery: 'border-[#c8dcdf] bg-[#edf6f6] text-[#285b63]',
  'sale-settlement': 'border-[#ead4af] bg-[#fff3df] text-[#76502f]',
};

/** A pricing-tier style card for one plan. Shows only configured data. */
export function PlanTier({ plan, selected, onSelect, footer, badge, featured = false }: { plan: PlanView; selected?: boolean; onSelect?: () => void; footer?: ReactNode; badge?: ReactNode; featured?: boolean }) {
  const inc = lines(plan.inclusions), exc = lines(plan.exclusions);
  const dark = !!selected || featured;
  const Body = (
    <>
      {featured && <div className="mb-2 inline-flex w-fit items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold text-white"><Check className="h-3 w-3" />For this tree</div>}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className={cn('font-display text-[1.15rem] leading-tight', dark ? 'text-white' : 'text-emerald')}>{plan.name}</h3>
          {plan.species && <p className={cn('mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium', dark ? 'text-white/75' : 'text-leaf')}><span className={cn('h-1.5 w-1.5 rounded-full', dark ? 'bg-[#e2b66b]' : 'bg-leaf')} />{plan.species}{plan.variety ? ` · ${plan.variety}` : ''}</p>}
          <p className={cn('mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold', dark ? 'border-white/15 bg-white/10 text-white' : 'border-leaf/15 bg-[#e9f1e5] text-emerald')}>
            {plan.allocationType ? (ALLOCATION[plan.allocationType] ?? plan.allocationType) : `Version ${plan.version}`}
          </p>
        </div>
        {onSelect && <span aria-hidden className={cn('mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 motion-reduce:transition-none', selected ? 'scale-100 border-[#efbd68] bg-[#efbd68] text-emerald' : dark ? 'scale-90 border-white/40 bg-transparent text-transparent' : 'scale-90 border-border bg-card text-transparent')}><Check className="h-3.5 w-3.5" /></span>}
      </div>
      {badge && <div className="mt-3">{badge}</div>}
      <div className={cn('mt-3 rounded-xl border p-3', dark ? 'border-white/15 bg-white/[0.08]' : 'border-[#ead5b8] bg-gradient-to-br from-[#fff1dc] via-[#fffaf2] to-[#f5e5d6] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]')}>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className={cn('eyebrow text-[9px]', dark ? 'text-white/65' : 'text-[#8a6038]')}>One-time adoption fee</p>
            <p className={cn('mt-1 font-display text-[1.8rem] leading-none tracking-tight sm:text-[2rem]', dark ? 'text-white' : 'text-[#874b2d]')} data-testid={`text-fee-${plan.key}`}>{formatPaise(plan.feePaise)}</p>
          </div>
          <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold', dark ? 'border-white/15 bg-white/10 text-white' : 'border-white/80 bg-white/80 text-[#74583f] shadow-sm')}>{plan.durationMonths} months</span>
        </div>
        {plan.taxKnown && plan.taxBps > 0 && <p className={cn('mt-2 text-xs', dark ? 'text-white/65' : 'text-muted-foreground')}>Plus {plan.taxBps / 100}% tax</p>}
      </div>
      {plan.entitlement && <div className={cn('mt-2 rounded-lg border p-3', dark ? 'border-white/10 bg-white/[0.08]' : 'border-[#c5d8bf] bg-gradient-to-br from-[#eef5e9] to-[#dcebdc]')}><p className={cn('eyebrow text-[9px]', dark ? 'text-white/60' : 'text-[#64805b]')}>Your harvest</p><p className={cn('mt-1 text-[13px] font-semibold leading-snug', dark ? 'text-white' : 'text-emerald')}>{plan.entitlement}</p></div>}
      {plan.fulfilmentMethods.length > 0 && <div className="mt-3">
        <p className={cn('eyebrow text-[9px]', dark ? 'text-white/60' : 'text-muted-foreground')}>Receive your harvest</p>
        <div className="mt-1.5 flex flex-wrap gap-1">{plan.fulfilmentMethods.map(m => <span key={m} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium', METHOD_STYLE[m] ?? 'border-border bg-card text-emerald')}>{METHOD_ICON[m]}{FULFIL[m] ?? m}{m === 'delivery' && plan.deliveryFeePaise > 0 ? ` +${formatPaise(plan.deliveryFeePaise)}` : ''}</span>)}</div>
      </div>}
      {inc.length > 0 && <ul className={cn('mt-3 space-y-1.5 text-[13px]', dark ? 'text-white/90' : 'text-foreground')}>{inc.map(l => <li key={l} className="flex gap-2"><Check className={cn('mt-0.5 h-4 w-4 shrink-0', dark ? 'text-[#efbd68]' : 'text-leaf')} />{l}</li>)}</ul>}
      {(exc.length > 0 || plan.risks || plan.shortfallPolicy || plan.cancellationPolicy || plan.disclosures) && <details className={cn('group mt-3 border-t pt-2.5 text-sm', dark ? 'border-white/15' : 'border-border')} onClick={e => e.stopPropagation()}>
        <summary className={cn('cursor-pointer list-none text-[13px] font-semibold underline-offset-4 hover:underline', dark ? 'text-white' : 'text-emerald')} data-testid={`button-disclosures-${plan.key}`}>Review exclusions and terms</summary>
        <div className={cn('mt-2 space-y-2 whitespace-pre-line text-xs leading-relaxed', dark ? 'text-white/75' : 'text-muted-foreground')}>
          {exc.map((line) => <p key={line} className="flex gap-2"><Minus className="mt-0.5 h-3.5 w-3.5 shrink-0" />{line}</p>)}
          {[plan.risks, plan.shortfallPolicy, plan.cancellationPolicy, plan.disclosures].filter(Boolean).map((t, i) => <p key={i}>{t}</p>)}
        </div>
      </details>}
      {footer && <div className="mt-auto pt-4">{footer}</div>}
    </>
  );
  const cls = cn('relative flex h-full flex-col overflow-hidden rounded-[1.35rem] border p-3.5 pt-4 text-left shadow-sm transition-[transform,box-shadow,border-color,background-color] duration-300 motion-reduce:transition-none sm:p-4',
    dark ? 'border-[#245644] bg-gradient-to-b from-[#173e31] via-[#12382d] to-[#0d2b22] text-white shadow-[0_22px_52px_-30px_rgba(13,43,34,0.8)] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-[#d8ad61] before:via-[#f1dcae] before:to-[#d8ad61]'
      : 'border-border bg-gradient-to-b from-white via-[#fffefa] to-[#fffdf8] text-foreground hover:border-leaf/60',
    selected ? 'ring-2 ring-[#efbd68] md:-translate-y-1'
      : featured ? 'shadow-[0_20px_50px_-32px_rgba(13,43,34,0.65)]'
        : '');
  return onSelect
    ? <div role="radio" aria-checked={!!selected} tabIndex={0} onClick={onSelect} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); onSelect(); } }} className={cn(cls, 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')} data-testid={`option-plan-${plan.key}`}>
        <div className="flex-1">{Body}</div>
      </div>
    : <div className={cls} data-testid={`card-scheme-${plan.key}`}><div className="flex-1">{Body}</div></div>;
}

export function TierGrid({ children, count }: { children: ReactNode; count: number }) {
  return <div className={cn('-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:overflow-visible md:px-0',
    count >= 4 ? 'md:grid-cols-2 lg:grid-cols-4' : count === 3 ? 'md:grid-cols-2 lg:grid-cols-3' : count === 2 ? 'md:grid-cols-2 lg:mx-auto lg:max-w-[920px]' : 'md:max-w-md md:grid-cols-1')}>{children}</div>;
}
export function TierSlot({ children }: { children: ReactNode }) {
  return <div className="w-[76%] shrink-0 snap-start sm:w-[56%] md:w-auto">{children}</div>;
}
