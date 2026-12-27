import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'wouter';
import { ArrowLeft, ArrowRight, CalendarCheck, ChevronDown, MapPin, TreeDeciduous } from 'lucide-react';
import {
  getGetAdoptionCheckoutQueryKey, getGetPublicTreeQueryKey, getListPublicPlansQueryKey,
  useGetAdoptionCheckout, useGetPublicTree, useListPublicPlans, type CatalogueImage,
} from '@workspace/api-client-react';
import { errorMessage, errorStatus, formatDate, formatPaise, IMAGES, SPECIES, useSeo } from '@/lib/brand';
import { AvailabilityNote, EmptyState, ErrorState, Eyebrow, Section, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { buildTreePlans } from './plan-model';
import { PlanTier, TierGrid, TierSlot } from './plan-tiers';

const live = { staleTime: 15000, refetchInterval: 30000 };

export function TreeDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useGetPublicTree(id, { query: { enabled: !!id, queryKey: getGetPublicTreeQueryKey(id), ...live } });
  const checkout = useGetAdoptionCheckout(id, { query: { enabled: !!id, retry: false, queryKey: getGetAdoptionCheckoutQueryKey(id), ...live } });
  const plansQ = useListPublicPlans({ query: { queryKey: getListPublicPlansQueryKey(), ...live } });
  useSeo(data ? `${data.tree.name} (${data.tree.treeCode})` : 'Tree detail', data ? `${data.tree.species} · ${data.tree.variety} at ${data.tree.farmName}. Compare harvest plans.` : 'Tree listing on Pick My Tree.');

  const co = checkout.data;
  const { forTree, elsewhere } = useMemo(() => data ? buildTreePlans({ treeId: data.tree.id, species: data.tree.species, variety: data.tree.variety, plans: plansQ.data ?? [], schemes: data.schemes, offers: co?.offers ?? [] }) : { forTree: [], elsewhere: [] },
    [data, plansQ.data, co?.offers]);
  const all = useMemo(() => [...forTree, ...elsewhere], [forTree, elsewhere]);

  const [plansInView, setPlansInView] = useState(false);
  useEffect(() => {
    const el = document.getElementById('adoption-plans');
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPlansInView(e.isIntersecting), { rootMargin: '-80px 0px -40% 0px' });
    io.observe(el); return () => io.disconnect();
  }, [data]);
  if (isLoading) return <Section className="pt-6 md:pt-6"><Skeleton className="h-24 w-full rounded-2xl" /><div className="mt-8 grid gap-4 md:grid-cols-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-96 rounded-[1.6rem]" />)}</div></Section>;
  if (isError || !data) {
    return <Section>{errorStatus(error) === 404 || (!data && !isError)
      ? <EmptyState icon={<TreeDeciduous className="h-6 w-6" />} title="This tree is not currently listed." body="Explore the catalogue to find another tree, or contact us with its tree code.">
          <Link href="/adopt" className="rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-back-catalogue">Back to catalogue</Link>
        </EmptyState>
      : <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />}</Section>;
  }
  const { tree } = data;
  const open = !!co && co.offers.length > 0 && !!co.tree.adoptionEligible && co.payment.acceptingPayments && co.blockers.length === 0;
  const purchasablePlans = open ? forTree.filter((plan) => !!plan.offer) : [];
  const startingFeePaise = purchasablePlans.length ? Math.min(...purchasablePlans.map((plan) => plan.feePaise)) : null;
  const spotlightPlanKey = forTree.length === 1 ? forTree[0].key : forTree.length >= 3 ? forTree[1].key : null;

  return <>
    <Section className="pb-3 pt-4 md:pb-4 md:pt-5">
      <Link href="/adopt" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-emerald" data-testid="link-back"><ArrowLeft className="h-4 w-4" /> Catalogue</Link>
      <div className="mt-4 flex flex-col gap-4 rounded-[1.5rem] border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center md:p-5">
        <TreeThumb images={tree.images ?? []} fallback={tree.image} name={tree.name} species={tree.species} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm text-harvest" data-testid="text-tree-code">{tree.treeCode}</span><StatusPill status={tree.status} /></div>
          <h1 className="mt-1 text-[clamp(1.55rem,3vw,2rem)] font-medium leading-tight text-emerald" data-testid="text-tree-name">{tree.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"><span>{tree.species} · {tree.variety}</span><span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{tree.farmName}{tree.zone ? ` · ${tree.zone}` : ''}</span></p>
          <TreeFacts tree={tree} />
          {startingFeePaise !== null && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary/65 px-3.5 py-3 sm:max-w-xl">
            <div>
              <p className="text-[11px] text-muted-foreground">Plans from</p>
              <p className="font-display text-2xl leading-tight text-soil">{formatPaise(startingFeePaise)} <span className="font-sans text-xs text-muted-foreground">one-time fee</span></p>
            </div>
            <button type="button" onClick={() => document.getElementById('adoption-plans')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}
              className="inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              data-testid="button-view-plans">View plans <ArrowRight className="h-4 w-4" /></button>
          </div>}
        </div>
      </div>
    </Section>

    <Section id="adoption-plans" className="scroll-mt-24 pb-14 pt-4 md:pb-16 md:pt-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><Eyebrow>Harvest plans</Eyebrow><h2 className="mt-2 font-display text-[2rem] font-semibold leading-tight text-emerald sm:text-4xl">Choose your plan</h2>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted-foreground">One tree, one season at a time — pick how much of its harvest comes home to your family. Only {tree.species} plans appear here; other-tree offers identify the exact tree.</p></div>
      </div>
      <div className="mt-5" data-testid="text-adoption-availability">
        {checkout.isLoading ? <Skeleton className="h-12 rounded-2xl" />
          : checkout.isError ? <AvailabilityNote>Online availability could not be checked. <button type="button" onClick={() => checkout.refetch()} className="font-semibold underline" data-testid="button-retry-availability">Retry</button></AvailabilityNote>
          : co?.payment.mode === 'test' && !!co.testOffers?.length ? <AvailabilityNote><strong>Test checkout is available.</strong> No real money is collected and no adoption is created.</AvailabilityNote>
          : open ? <AvailabilityNote><strong>Online adoption is available.</strong> Choose a plan to review your total and continue.{co!.payment.mode === 'test' && ' Test mode: no real money is collected.'}</AvailabilityNote>
          : <AvailabilityNote><strong>Online checkout is not available for this tree yet.</strong> Compare the plans below or <Link href="/contact" className="font-semibold underline underline-offset-4" data-testid="link-register-interest">ask us about this tree</Link>.</AvailabilityNote>}
      </div>

      {plansQ.isLoading && all.length === 0 ? <div className="mt-8 grid gap-4 md:grid-cols-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-96 rounded-[1.6rem]" />)}</div>
        : all.length === 0 ? <div className="mt-8">
          {plansQ.isError ? <ErrorState message={errorMessage(plansQ.error)} onRetry={() => plansQ.refetch()} />
             : <EmptyState icon={<CalendarCheck className="h-6 w-6" />} title={`No ${tree.species} harvest plan is published yet.`} body="Tell us what you are looking for and our team will help, or explore other trees.">
                <Link href="/contact" className="rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-enquire-plans">Send an enquiry</Link>
                <Link href="/adopt" className="rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald">Other trees</Link>
              </EmptyState>}
        </div>
        : <div className="mt-8">
          {forTree.length === 0 && <p className="mb-4 rounded-xl bg-secondary/60 px-4 py-3 text-sm text-muted-foreground" data-testid="text-no-plan-this-tree">These plans are assigned to other {tree.species} trees. Plans for other tree types are kept separate; each card shows its exact tree.</p>}
          <TierGrid count={all.length}>
            {all.map((p, i) => {
              const mine = forTree.includes(p);
              const buyable = mine && open && !!p.offer;
              // Test-mode plans are choosable too: the CTA selects the plan and
              // checkout opens directly on Harvest & details.
              const testChoosable = mine && co?.payment.mode === 'test' && (co.testOffers ?? []).some((o: { schemeId: string; id: string }) => o.schemeId === p.key || o.id === p.key);
              const choosable = buyable || testChoosable;
              const featured = p.key === spotlightPlanKey && forTree.length >= 3;
              const cta = cn('group/cta flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-center text-[15px] font-bold shadow-lg transition-[transform,box-shadow,filter] duration-300 hover:-translate-y-0.5 hover:shadow-xl hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none',
                featured ? 'bg-gradient-to-r from-[#e8b45a] via-[#f0c677] to-[#e8b45a] text-[#173e31] shadow-[#e8b45a]/30'
                  : 'bg-gradient-to-r from-[#173e31] via-[#1d5240] to-[#256b4f] text-ivory shadow-emerald/25');
              const assigned = mine ? [{ id: tree.id, name: tree.name, treeCode: tree.treeCode }] : p.assignedTrees;
              const badge = <div className={cn('flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-xs', featured ? 'border-white/15 bg-white/[0.08]' : 'border-[#e3ddc9] bg-[#fdf8ec]')} data-testid={`text-assigned-${p.key}`}>
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', featured ? 'bg-[#efbd68]/20 text-[#efbd68]' : 'bg-[#e9f1e5] text-leaf')}><TreeDeciduous className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <span className={cn('eyebrow text-[9px]', featured ? 'text-white/55' : 'text-muted-foreground')}>{mine ? 'For this tree' : assigned.length ? 'Assigned to' : 'Assignment'}</span>
                  {assigned.length ? <ul className="mt-0.5 space-y-0.5">{assigned.map(t => <li key={t.id} className={cn('font-semibold leading-snug', featured ? 'text-white' : 'text-emerald')}><span className={cn('font-mono font-medium', featured ? 'text-[#efbd68]' : 'text-harvest')}>{t.treeCode}</span> {t.name}</li>)}</ul>
                    : <p className={cn('mt-0.5', featured ? 'text-white/70' : 'text-muted-foreground')}>No tree assigned yet</p>}
                </div>
              </div>;
              const footer = mine
                ? <Link href={`/checkout/${tree.id}?offer=${p.offer?.id ?? p.key}`} data-testid={`link-adopt-${p.key}`} className={cta}>{choosable ? 'Choose this plan' : 'View checkout details'}<ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover/cta:translate-x-1 motion-reduce:transition-none" /></Link>
                : assigned.length ? <div className="space-y-2">{assigned.map(t => <Link key={t.id} href={`/checkout/${t.id}?offer=${p.key}`} data-testid={`link-adopt-${p.key}-${t.id}`} className={cta}><span>Choose tree:</span> {t.name}<ArrowRight className="h-4 w-4" /></Link>)}</div>
                : <Link href="/contact" className={cta} data-testid={`link-enquire-${p.key}`}>Ask about this plan</Link>;
              return <TierSlot key={p.key} index={i}><PlanTier plan={p} badge={badge} footer={footer} featured={featured} /></TierSlot>;
            })}
          </TierGrid>
          {plansQ.isError && <p className="mt-3 text-xs text-muted-foreground">Some plan details could not be loaded. <button type="button" onClick={() => plansQ.refetch()} className="font-semibold underline">Retry</button></p>}
        </div>}
    </Section>
    <div className={cn("fixed inset-x-3 bottom-[calc(4.9rem+env(safe-area-inset-bottom))] z-30 transition-[opacity,transform] duration-300 motion-reduce:transition-none lg:hidden", plansInView && "pointer-events-none translate-y-3 opacity-0")}>
      <div className="hero-glass flex items-center justify-between gap-3 rounded-full py-2 pl-5 pr-2">
        <div className="min-w-0">
          <p className="truncate font-mono text-[11px] text-harvest">{tree.treeCode}</p>
          <p className="truncate text-sm font-bold text-emerald">{startingFeePaise !== null ? `Plans from ${formatPaise(startingFeePaise)}` : tree.variety}</p>
        </div>
        <button type="button" data-testid="button-sticky-plans"
          onClick={() => document.getElementById('adoption-plans')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}
          className="gold-cta inline-flex shrink-0 items-center gap-1.5 rounded-full px-5 py-3 text-sm font-bold">
          View plans <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  </>;
}

function TreeFacts({ tree }: { tree: { species: string; variety: string; farmName: string; zone: string; age?: string; inspectedAt?: string; description: string; productiveAssessment?: string } }) {
  const [open, setOpen] = useState(false);
  const facts = [['Species', tree.species], ['Variety', tree.variety], ['Farm', tree.farmName], ['Zone', tree.zone || 'Not recorded'], ['Estimated age', tree.age || 'Not recorded'], ['Last inspected', formatDate(tree.inspectedAt)]];
  return <div className="mt-3">
    <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="inline-flex items-center gap-1 text-sm font-semibold text-emerald" data-testid="button-tree-facts">
      Tree facts<ChevronDown className={cn('h-4 w-4 transition-transform motion-reduce:transition-none', open && 'rotate-180')} /></button>
    {open && <div className="mt-3">
      {tree.description && <p className="text-sm leading-relaxed text-muted-foreground">{tree.description}</p>}
      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
        {facts.map(([k, v]) => <div key={k} className="bg-background p-2.5"><dt className="eyebrow text-[10px] text-muted-foreground">{k}</dt><dd className="mt-0.5 text-sm">{v}</dd></div>)}
      </dl>
      {tree.productiveAssessment && <p className="mt-3 text-sm text-foreground/80"><span className="font-semibold text-emerald">Productive-stage assessment: </span>{tree.productiveAssessment}</p>}
    </div>}
  </div>;
}

function TreeThumb({ images, fallback, name, species }: { images: CatalogueImage[]; fallback?: string; name: string; species: string }) {
  const first = images[0];
  const src = first?.url ?? fallback ?? SPECIES.find(s => s.key === species)?.image ?? IMAGES.heroOrchard;
  const illustrative = first ? first.isIllustrative : !fallback;
  return <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-2xl bg-secondary sm:h-32 sm:w-40">
    <img src={src} alt={first?.name ?? name} className="h-full w-full object-cover" data-testid="img-tree" />
    {illustrative && <span className="absolute bottom-2 left-2 rounded-full bg-card/85 px-2 py-0.5 text-[10px] text-soil">Species image</span>}
  </div>;
}
