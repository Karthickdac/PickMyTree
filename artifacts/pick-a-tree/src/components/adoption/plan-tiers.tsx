import { type ReactNode } from 'react';
import { ArrowRight, Camera, Check, Coins, Heart, Leaf, MapPin, Minus, Sprout, Truck, Warehouse } from 'lucide-react';
import { formatPaise, IMAGES, SPECIES } from '@/lib/brand';
import { cn } from '@/lib/utils';
import { ALLOCATION, FULFIL, lines, type PlanView } from './plan-model';

const METHOD_ICON: Record<string, ReactNode> = {
  pickup: <Warehouse className="h-3.5 w-3.5" />, delivery: <Truck className="h-3.5 w-3.5" />, 'sale-settlement': <Coins className="h-3.5 w-3.5" />,
};

/** ₹5,999 — no trailing .00 when the fee is a whole number of rupees. */
export function formatFee(paise: number) {
  return paise % 100 === 0
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100)
    : formatPaise(paise);
}

/** Split an inclusions sentence into scannable rows ("a; b; c." → [a, b, c]). */
function inclusionRows(plan: PlanView): string[] {
  const rows = plan.inclusions.split(/[;\n]+/).map(s => s.replace(/^\s*[-*•]\s*/, '').trim().replace(/\.$/, '')).filter(Boolean);
  return rows
    // The harvest entitlement strip already carries the quantity / whole-tree promise.
    .filter(r => !/\bkg\b/i.test(r) && !/^(entire|full|whole)[-\s]/i.test(r))
    // Delivery-charge detail moves to the honest footnote under the checklist.
    .map(r => r.replace(/\s*\(delivery charges[^)]*\)/i, ''))
    .map(r => r.charAt(0).toUpperCase() + r.slice(1));
}

function rowIcon(row: string): ReactNode {
  const r = row.toLowerCase();
  if (r.includes('farm visit')) return <MapPin className="h-4 w-4" />;
  if (r.includes('photo') || r.includes('update')) return <Camera className="h-4 w-4" />;
  if (r.includes('surplus') || r.includes('sell') || r.includes('market')) return <Coins className="h-4 w-4" />;
  if (r.includes('deliver')) return <Truck className="h-4 w-4" />;
  if (r.includes('harvest') || r.includes('fruit')) return <Leaf className="h-4 w-4" />;
  return <Check className="h-4 w-4" />;
}

/** A premium pricing-tier card for one plan. Shows only configured data. */
export function PlanTier({ plan, selected, onSelect, onChoose, footer, badge, featured = false }: { plan: PlanView; selected?: boolean; onSelect?: () => void; onChoose?: () => void; footer?: ReactNode; badge?: ReactNode; featured?: boolean }) {
  const exc = lines(plan.exclusions);
  const allRows = inclusionRows(plan);
  const priority = (r: string) => /farm visit/i.test(r) ? 0 : /surplus|sell|market/i.test(r) ? 1 : /deliver/i.test(r) ? 2 : /photo|update|certificate/i.test(r) ? 3 : 4;
  const rows = [...allRows].sort((a, b) => priority(a) - priority(b)).slice(0, 3);
  const extraRows = allRows.filter(r => !rows.includes(r));
  const dark = featured;
  const image = SPECIES.find(s => s.key.toLowerCase() === plan.species.trim().toLowerCase())?.image ?? IMAGES.heroOrchard;
  const deliveryAtActuals = plan.fulfilmentMethods.includes('delivery')
    && /delivery charges/i.test(`${plan.inclusions} ${plan.exclusions} ${plan.fulfilmentPolicy}`)
    && /payable/i.test(`${plan.inclusions} ${plan.exclusions} ${plan.fulfilmentPolicy}`);
  const perSeasonPaise = plan.durationMonths > 12 ? Math.round(plan.feePaise / (plan.durationMonths / 12) / 100) * 100 : null;

  const Body = (
    <>
      {/* Image header with overlaid title */}
      <div className="relative h-28 shrink-0 overflow-hidden sm:h-36">
        <img src={image} alt="" aria-hidden className="h-full w-full scale-105 object-cover transition-transform duration-700 ease-out group-hover/card:scale-110 motion-reduce:transition-none" loading="lazy" />
        <div aria-hidden className={cn('absolute inset-0 bg-gradient-to-t via-transparent to-black/10',
          dark ? 'from-[#0d2b22] via-[#0d2b22]/25' : 'from-[#12382d]/90 via-[#12382d]/20')} />
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
            <Sprout className="h-3.5 w-3.5 text-[#f1dcae]" />
            {plan.allocationType ? (ALLOCATION[plan.allocationType] ?? plan.allocationType) : `Version ${plan.version}`}
          </span>
          {featured && <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#e8b45a] to-[#f5ce8b] px-2.5 py-1 text-[11px] font-bold text-[#173e31] shadow-lg shadow-black/25">
            <Heart className="h-3.5 w-3.5 fill-current" /><span>Most loved</span>
          </span>}
          {onSelect && <span aria-hidden className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 backdrop-blur-sm transition-all duration-300 motion-reduce:transition-none', selected ? 'scale-100 border-[#efbd68] bg-[#efbd68] text-[#173e31]' : 'scale-90 border-white/70 bg-black/25 text-transparent')}><Check className="h-4 w-4" /></span>}
        </div>
        <div className="absolute inset-x-0 bottom-0 p-4 pb-3.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#f1dcae]">{plan.species}{plan.variety ? ` · ${plan.variety}` : ''}{plan.species ? ' · ' : ''}<span className="font-semibold normal-case tracking-normal text-white/75">Species image</span></p>
          <h3 className="mt-0.5 font-display text-[1.5rem] font-semibold leading-[1.12] text-white drop-shadow-sm">{plan.name}</h3>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5 pt-4">
        {badge && <div className="mb-3">{badge}</div>}

        {/* Price hero */}
        <p className={cn('eyebrow text-[10px]', dark ? 'text-[#e8c987]' : 'text-[#a06a2c]')}>One-time adoption fee</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <p className={cn('font-display text-[2.65rem] font-semibold leading-none tracking-tight', dark ? 'text-white' : 'text-emerald')} data-testid={`text-fee-${plan.key}`}>{formatFee(plan.feePaise)}</p>
          <p className={cn('text-[13px] font-medium', dark ? 'text-white/70' : 'text-muted-foreground')}>
            <span>{plan.durationMonths}</span> <span>months</span>
            {perSeasonPaise !== null && <> · ≈ {formatFee(perSeasonPaise)} <span>per season</span></>}
          </p>
        </div>
        {plan.taxKnown && plan.taxBps > 0 && <p className={cn('mt-1.5 text-xs', dark ? 'text-white/65' : 'text-muted-foreground')}>Plus {plan.taxBps / 100}% tax</p>}

        {/* Harvest entitlement highlight */}
        {plan.entitlement && <div className={cn('mt-3.5 flex items-center gap-3 rounded-2xl border px-3.5 py-2.5',
          dark ? 'border-[#efbd68]/30 bg-[#efbd68]/10' : 'border-[#c5d8bf] bg-gradient-to-br from-[#eef5e9] to-[#dcebd6]')}>
          <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', dark ? 'bg-[#efbd68] text-[#173e31]' : 'bg-emerald text-ivory')}>
            <Leaf className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className={cn('eyebrow text-[9px]', dark ? 'text-[#e8c987]' : 'text-[#64805b]')}>Your harvest</p>
            <p className={cn('text-[15px] font-bold leading-snug', dark ? 'text-white' : 'text-emerald')}>{plan.entitlement}</p>
          </div>
        </div>}

        {/* Scannable inclusions */}
        {rows.length > 0 && <ul className={cn('mt-3.5 space-y-2 text-[13.5px] leading-snug', dark ? 'text-white/90' : 'text-foreground/90')}>
          {rows.map(r => <li key={r} className="flex items-start gap-2.5">
            <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full', dark ? 'bg-white/10 text-[#efbd68]' : 'bg-[#e9f1e5] text-leaf')}>{rowIcon(r)}</span>
            <span className="pt-0.5">{r}</span>
          </li>)}
        </ul>}

        {/* Fulfilment options */}
        {plan.fulfilmentMethods.length > 0 && <div className="mt-4">
          <p className={cn('eyebrow text-[9px]', dark ? 'text-white/55' : 'text-muted-foreground')}>Receive your harvest</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{plan.fulfilmentMethods.map(m => <span key={m} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold',
            dark ? 'border-white/20 bg-white/10 text-white' : 'border-leaf/25 bg-[#f2f7ee] text-emerald')}>
            {METHOD_ICON[m]}{FULFIL[m] ?? m}{m === 'delivery' && plan.deliveryFeePaise > 0 ? ` +${formatPaise(plan.deliveryFeePaise)}` : ''}</span>)}</div>
        </div>}

        {deliveryAtActuals && <p className={cn('mt-3 flex items-start gap-1.5 text-[11.5px] leading-snug', dark ? 'text-white/65' : 'text-muted-foreground')}>
          <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Delivery charges are payable at actuals at the time of delivery or pickup — not charged at checkout.</span>
        </p>}

        {(extraRows.length > 0 || exc.length > 0 || plan.risks || plan.shortfallPolicy || plan.cancellationPolicy || plan.disclosures) && <details className={cn('group mt-4 border-t pt-3 text-sm', dark ? 'border-white/15' : 'border-border')} onClick={e => e.stopPropagation()}>
          <summary className={cn('cursor-pointer list-none text-[13px] font-semibold underline-offset-4 hover:underline', dark ? 'text-white/85' : 'text-emerald')} data-testid={`button-disclosures-${plan.key}`}>Review exclusions and terms</summary>
          <div className={cn('mt-2 space-y-2 whitespace-pre-line text-xs leading-relaxed', dark ? 'text-white/75' : 'text-muted-foreground')}>
            {extraRows.map((line) => <p key={line} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />{line}</p>)}
            {exc.map((line) => <p key={line} className="flex gap-2"><Minus className="mt-0.5 h-3.5 w-3.5 shrink-0" />{line}</p>)}
            {[plan.risks, plan.shortfallPolicy, plan.cancellationPolicy, plan.disclosures].filter(Boolean).map((t, i) => <p key={i}>{t}</p>)}
          </div>
        </details>}

        {footer ? <div className="mt-auto pt-5">{footer}</div> : onSelect && <div className="mt-auto pt-5">
          <button type="button" aria-pressed={!!selected} data-testid={`button-choose-${plan.key}`}
            onClick={e => { e.stopPropagation(); (onChoose ?? onSelect)(); }}
            className={cn('flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-base font-bold shadow-lg transition-[transform,box-shadow,filter] duration-300 hover:-translate-y-0.5 hover:shadow-xl hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none',
              featured ? 'bg-gradient-to-r from-[#e8b45a] via-[#f0c677] to-[#e8b45a] text-[#173e31] shadow-[#e8b45a]/30'
                : 'bg-gradient-to-r from-[#173e31] via-[#1d5240] to-[#256b4f] text-ivory shadow-emerald/25')}>
            {selected ? <><Check className="h-5 w-5" /><span>Selected — continue</span></> : <><span>Choose this plan</span><ArrowRight className="h-5 w-5" /></>}
          </button>
        </div>}
      </div>
    </>
  );

  const cls = cn('group/card relative flex h-full flex-col overflow-hidden rounded-[1.6rem] border text-left',
    'transition-[transform,box-shadow,border-color] duration-300 ease-out motion-reduce:transition-none',
    dark
      ? 'border-[#245644] bg-gradient-to-b from-[#173e31] via-[#12382d] to-[#0d2b22] text-white shadow-[0_28px_60px_-24px_rgba(13,43,34,0.65)] lg:-translate-y-3 lg:hover:-translate-y-4'
      : 'border-[#e3ddc9] bg-gradient-to-b from-white via-[#fffefa] to-[#fdf8ec] text-foreground shadow-[0_14px_36px_-20px_rgba(23,62,49,0.35)] hover:-translate-y-1.5 hover:border-leaf/50 hover:shadow-[0_26px_48px_-22px_rgba(23,62,49,0.45)]',
    selected ? 'shadow-[0_28px_56px_-22px_rgba(13,43,34,0.55)] ring-4 ring-[#efbd68] ring-offset-2 ring-offset-background' : '');

  return onSelect
    ? <div onClick={onSelect} className={cn(cls, 'cursor-pointer')} data-testid={`option-plan-${plan.key}`} aria-current={selected || undefined}>{Body}</div>
    : <div className={cls} data-testid={`card-scheme-${plan.key}`}>{Body}</div>;
}

export function TierGrid({ children, count }: { children: ReactNode; count: number }) {
  // Vertical stack on mobile: every plan, price and Choose button is fully
  // visible by scrolling down — no horizontal hunting, nothing cut off.
  return <div className={cn('grid items-stretch gap-6 pt-2 lg:pt-5',
    count >= 4 ? 'md:grid-cols-2 xl:grid-cols-4' : count === 3 ? 'lg:grid-cols-3' : count === 2 ? 'md:grid-cols-2 lg:mx-auto lg:max-w-[920px]' : 'md:max-w-md md:grid-cols-1')}>{children}</div>;
}
export function TierSlot({ children, index = 0 }: { children: ReactNode; index?: number }) {
  return <div className="plan-card-enter w-full" style={{ animationDelay: `${index * 90}ms` }}>{children}</div>;
}
