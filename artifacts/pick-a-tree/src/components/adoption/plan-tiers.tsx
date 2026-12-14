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
  const Body = (
    <>
      {featured && <div className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald px-3 py-1 text-[11px] font-semibold text-ivory"><Check className="h-3 w-3" />A fit for this tree</div>}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[1.3rem] leading-tight text-emerald">{plan.name}</h3>
          {plan.species && <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-leaf"><span className="h-1.5 w-1.5 rounded-full bg-leaf" />{plan.species}{plan.variety ? ` · ${plan.variety}` : ''}</p>}
          <p className="mt-1 inline-flex rounded-full border border-leaf/15 bg-[#e9f1e5] px-2.5 py-1 text-[11px] font-semibold text-emerald">
            {plan.allocationType ? (ALLOCATION[plan.allocationType] ?? plan.allocationType) : `Version ${plan.version}`}
          </p>
        </div>
        {onSelect && <span aria-hidden className={cn('mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 motion-reduce:transition-none', selected ? 'scale-100 border-harvest bg-harvest text-ivory' : 'scale-90 border-border bg-card text-transparent')}><Check className="h-3.5 w-3.5" /></span>}
      </div>
      {badge && <div className="mt-3">{badge}</div>}
      <div className="mt-4 rounded-2xl border border-[#ead5b8] bg-gradient-to-br from-[#fff1dc] via-[#fffaf2] to-[#f5e5d6] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow text-[10px] text-[#8a6038]">One-time adoption fee</p>
            <p className="mt-1 font-display text-[2rem] leading-none tracking-tight text-[#874b2d] sm:text-[2.2rem]" data-testid={`text-fee-${plan.key}`}>{formatPaise(plan.feePaise)}</p>
          </div>
          <span className="shrink-0 rounded-full border border-white/80 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[#74583f] shadow-sm">{plan.durationMonths} months</span>
        </div>
        {plan.taxKnown && plan.taxBps > 0 && <p className="mt-2 text-xs text-muted-foreground">Plus {plan.taxBps / 100}% tax</p>}
      </div>
      {plan.entitlement && <div className="mt-3 rounded-xl border border-[#c5d8bf] bg-gradient-to-br from-[#eef5e9] to-[#dcebdc] p-3.5"><p className="eyebrow text-[10px] text-[#64805b]">Your harvest</p><p className="mt-1 text-sm font-semibold leading-relaxed text-emerald">{plan.entitlement}</p></div>}
      {plan.fulfilmentMethods.length > 0 && <div className="mt-4">
        <p className="eyebrow text-[10px] text-muted-foreground">Receive your harvest</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{plan.fulfilmentMethods.map(m => <span key={m} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium', METHOD_STYLE[m] ?? 'border-border bg-card text-emerald')}>{METHOD_ICON[m]}{FULFIL[m] ?? m}{m === 'delivery' && plan.deliveryFeePaise > 0 ? ` +${formatPaise(plan.deliveryFeePaise)}` : ''}</span>)}</div>
      </div>}
      {inc.length > 0 && <ul className="mt-4 space-y-2 text-sm">{inc.map(l => <li key={l} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf" />{l}</li>)}</ul>}
      {(exc.length > 0 || plan.risks || plan.shortfallPolicy || plan.cancellationPolicy || plan.disclosures) && <details className="group mt-4 border-t border-border pt-3 text-sm" onClick={e => e.stopPropagation()}>
        <summary className="cursor-pointer list-none font-semibold text-emerald underline-offset-4 hover:underline" data-testid={`button-disclosures-${plan.key}`}>Review exclusions and terms</summary>
        <div className="mt-2 space-y-2 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
          {exc.map((line) => <p key={line} className="flex gap-2"><Minus className="mt-0.5 h-3.5 w-3.5 shrink-0" />{line}</p>)}
          {[plan.risks, plan.shortfallPolicy, plan.cancellationPolicy, plan.disclosures].filter(Boolean).map((t, i) => <p key={i}>{t}</p>)}
        </div>
      </details>}
      {footer && <div className="mt-auto pt-5">{footer}</div>}
    </>
  );
  const cls = cn('relative flex h-full flex-col rounded-[1.6rem] border bg-gradient-to-b from-[#f6f8f0] via-[#fffefa] to-[#fffdf8] p-4 pt-5 text-left shadow-sm transition-[transform,box-shadow,border-color] duration-300 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-1 before:rounded-t-[1.6rem] before:bg-gradient-to-r before:from-[#3f7952] before:via-[#d48642] before:to-[#d8b568] motion-reduce:transition-none sm:p-5 sm:pt-6',
    selected ? 'border-harvest shadow-[0_18px_40px_-20px_hsl(var(--harvest)/0.55)] ring-1 ring-harvest md:-translate-y-1'
      : featured ? 'border-emerald/35 shadow-[0_20px_50px_-32px_hsl(var(--emerald)/0.5)]'
        : 'border-border hover:border-leaf/60');
  return onSelect
    ? <div role="radio" aria-checked={!!selected} tabIndex={0} onClick={onSelect} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); onSelect(); } }} className={cn(cls, 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')} data-testid={`option-plan-${plan.key}`}>
        <div className="flex-1">{Body}</div>
      </div>
    : <div className={cls} data-testid={`card-scheme-${plan.key}`}><div className="flex-1">{Body}</div></div>;
}

export function TierGrid({ children, count }: { children: ReactNode; count: number }) {
  return <div className={cn('-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:overflow-visible md:px-0',
    count >= 3 ? 'md:grid-cols-2 lg:grid-cols-3' : count === 2 ? 'md:grid-cols-2' : 'md:max-w-md md:grid-cols-1')}>{children}</div>;
}
export function TierSlot({ children }: { children: ReactNode }) {
  return <div className="w-[84%] shrink-0 snap-start sm:w-[60%] md:w-auto">{children}</div>;
}
