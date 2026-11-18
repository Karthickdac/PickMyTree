import { type ReactNode } from 'react';
import { Check, Minus, Truck, Warehouse, Coins } from 'lucide-react';
import { formatPaise } from '@/lib/brand';
import { cn } from '@/lib/utils';
import { ALLOCATION, FULFIL, lines, type PlanView } from './plan-model';

const METHOD_ICON: Record<string, ReactNode> = {
  pickup: <Warehouse className="h-3.5 w-3.5" />, delivery: <Truck className="h-3.5 w-3.5" />, 'sale-settlement': <Coins className="h-3.5 w-3.5" />,
};

/** A pricing-tier style card for one plan. Shows only configured data. */
export function PlanTier({ plan, selected, onSelect, footer, badge }: { plan: PlanView; selected?: boolean; onSelect?: () => void; footer?: ReactNode; badge?: ReactNode }) {
  const inc = lines(plan.inclusions), exc = lines(plan.exclusions);
  const Body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-2xl leading-tight text-emerald">{plan.name}</h3>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">v{plan.version}{plan.allocationType ? ` · ${ALLOCATION[plan.allocationType] ?? plan.allocationType}` : ''}</p>
        </div>
        {onSelect && <span aria-hidden className={cn('mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 motion-reduce:transition-none', selected ? 'scale-100 border-harvest bg-harvest text-ivory' : 'scale-90 border-border bg-card text-transparent')}><Check className="h-3.5 w-3.5" /></span>}
      </div>
      {badge && <div className="mt-3">{badge}</div>}
      <div className="mt-5 border-y border-dashed border-border py-4">
        <p className="font-display text-4xl tracking-tight text-soil" data-testid={`text-fee-${plan.key}`}>{formatPaise(plan.feePaise)}</p>
        <p className="mt-1 text-xs text-muted-foreground">One-time adoption fee · {plan.durationMonths} months{plan.taxKnown && plan.taxBps > 0 ? ` · plus ${plan.taxBps / 100}% tax` : ''}</p>
      </div>
      {plan.entitlement && <div className="mt-4"><p className="eyebrow text-[10px] text-muted-foreground">Harvest entitlement</p><p className="mt-1 text-sm leading-relaxed text-foreground">{plan.entitlement}</p></div>}
      {plan.fulfilmentMethods.length > 0 && <div className="mt-4"><p className="eyebrow text-[10px] text-muted-foreground">Harvest options</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{plan.fulfilmentMethods.map(m => <span key={m} className="inline-flex items-center gap-1.5 rounded-full bg-sage/60 px-2.5 py-1 text-xs text-emerald">{METHOD_ICON[m]}{FULFIL[m] ?? m}{m === 'delivery' && plan.deliveryFeePaise > 0 ? ` +${formatPaise(plan.deliveryFeePaise)}` : ''}</span>)}</div></div>}
      {inc.length > 0 && <ul className="mt-4 space-y-1.5 text-sm">{inc.map(l => <li key={l} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf" />{l}</li>)}</ul>}
      {exc.length > 0 && <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">{exc.map(l => <li key={l} className="flex gap-2"><Minus className="mt-0.5 h-4 w-4 shrink-0" />{l}</li>)}</ul>}
      {(plan.risks || plan.shortfallPolicy || plan.cancellationPolicy || plan.disclosures) && <details className="group mt-4 text-sm" onClick={e => e.stopPropagation()}>
        <summary className="cursor-pointer list-none font-semibold text-emerald underline-offset-4 hover:underline" data-testid={`button-disclosures-${plan.key}`}>Risks, shortfall and cancellation</summary>
        <div className="mt-2 space-y-2 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
          {[plan.risks, plan.shortfallPolicy, plan.cancellationPolicy, plan.disclosures].filter(Boolean).map((t, i) => <p key={i}>{t}</p>)}
        </div>
      </details>}
    </>
  );
  const cls = cn('relative flex h-full flex-col rounded-[1.6rem] border bg-card p-6 text-left transition-[transform,box-shadow,border-color] duration-300 motion-reduce:transition-none',
    selected ? 'border-harvest shadow-[0_18px_40px_-20px_hsl(var(--harvest)/0.55)] ring-1 ring-harvest md:-translate-y-1' : 'border-border hover:border-leaf/60');
  return onSelect
    ? <div role="radio" aria-checked={!!selected} tabIndex={0} onClick={onSelect} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); onSelect(); } }} className={cn(cls, 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')} data-testid={`option-plan-${plan.key}`}>
        <div className="flex-1">{Body}</div>{footer && <div className="mt-6">{footer}</div>}
      </div>
    : <div className={cls} data-testid={`card-scheme-${plan.key}`}><div className="flex-1">{Body}</div>{footer && <div className="mt-6">{footer}</div>}</div>;
}

export function TierGrid({ children, count }: { children: ReactNode; count: number }) {
  return <div className={cn('-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:overflow-visible md:px-0',
    count >= 3 ? 'md:grid-cols-2 xl:grid-cols-3' : count === 2 ? 'md:grid-cols-2' : 'md:max-w-md md:grid-cols-1')}>{children}</div>;
}
export function TierSlot({ children }: { children: ReactNode }) {
  return <div className="w-[84%] shrink-0 snap-start sm:w-[60%] md:w-auto">{children}</div>;
}
