import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, FlaskConical, Info, Loader2, Lock, MessageCircle, Smartphone, Truck } from 'lucide-react';
import {
  getGetAdoptionCheckoutQueryKey, getGetAdoptionOrderQueryKey, getGetCustomerDashboardQueryKey, getGetMeQueryKey,
  useGetMe, useReserveAdoption, useCreateRazorpayTestOrder, getGetRazorpayTestOrderQueryKey,
  type AdoptionCheckout, type AdoptionReservationInputFulfilment, type PublishedPlan, type Scheme,
} from '@workspace/api-client-react';
import { EmptyState } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { errorMessage, errorStatus, formatPaise } from '@/lib/brand';
import { markAgentAssistedOrder, trackEvent } from '@/lib/analytics';
import { invalidateCatalogue } from '@/lib/manage';
import { adoptionDetailsError, adoptionEstimate, deliveryAddressError, canReserveAdoption, canStartTestPayment, clearAdoptionRequest, prepareAdoptionRequest, requestAdoptionPayment, resolveAdoptionOffer } from '@/lib/adoption-flow';
import { cn } from '@/lib/utils';
import { buildTreePlans, FULFIL, FULFIL_NOTE } from './plan-model';
import { formatFee, PlanTier, TierGrid, TierSlot } from './plan-tiers';
import { StepRail } from './step-rail';
import { AgreementText } from './agreement';
import { clearDraft, readDraft, writeDraft } from './draft';

const STEPS = ['Choose plan', 'Harvest & details', 'Review & pay'];
const primary = 'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#173e31] via-[#1d5240] to-[#256b4f] px-7 py-3.5 text-[15px] font-bold text-ivory shadow-lg shadow-emerald/25 transition-[transform,box-shadow,filter] duration-300 hover:-translate-y-0.5 hover:shadow-xl hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0 motion-reduce:transition-none';
const ghost = 'inline-flex items-center justify-center gap-2 rounded-full border border-border px-5 py-3 text-sm font-semibold text-emerald hover:border-emerald';

export function GuidedCheckout({ data, plans, schemes, preferred, salesBookingToken, officeBookingToken, officeCashPayment = false, plansFailed, retryPlans }: {
  data: AdoptionCheckout; plans: PublishedPlan[]; schemes: Scheme[]; preferred: string | null; salesBookingToken?: string | null; officeBookingToken?: string | null; officeCashPayment?: boolean; plansFailed: boolean; retryPlans: () => void;
}) {
  const { tree, payment, blockers } = data;
  const steps = officeCashPayment ? ['Choose plan', 'Harvest & details', 'Review & confirm'] : STEPS;
  const testMode = payment.mode === 'test' && (data.testOffers?.length ?? 0) > 0;
  const agentLinkBlocked = !!salesBookingToken && testMode;
  const allOffers = testMode ? data.testOffers! : data.offers;
  const pinnedOfficeOffer = officeBookingToken && preferred ? resolveAdoptionOffer(allOffers, preferred) : null;
  const offers = officeBookingToken ? (pinnedOfficeOffer ? allOffers.filter((item) => item.id === pinnedOfficeOffer.id) : []) : allOffers;
  const { forTree } = useMemo(() => buildTreePlans({ treeId: tree.id, species: tree.species, variety: tree.variety, plans, schemes, offers }), [tree.id, tree.species, tree.variety, plans, schemes, offers]);
  const open = !agentLinkBlocked && offers.length > 0 && payment.acceptingPayments && (testMode || (tree.adoptionEligible === true && blockers.length === 0));

  const [init] = useState(() => {
    const d = readDraft(tree.id);
    const keys = forTree.map(p => p.key);
    const q = preferred ? (resolveAdoptionOffer(offers, preferred)?.schemeId ?? resolveAdoptionOffer(data.offers, preferred)?.schemeId ?? preferred) : null;
    const preferredKey = q && keys.includes(q) ? q : null;
    const scheme = preferredKey ?? (d && keys.includes(d.scheme) ? d.scheme : '');
    const v = forTree.find(p => p.key === scheme);
    const same = !!d && d.scheme === scheme;
    const method = v && same && v.fulfilmentMethods.includes(d!.method) ? d!.method : '';
    // An explicit plan choice (tree-page CTA, office/sales link, sign-in return)
    // already answered step 0, so land on Harvest & details with that plan
    // selected; Back / the step rail still allow changing it. Only skip when
    // the chosen plan is actually purchasable here (live offer or test offer,
    // checkout open) — enquiry-only or stale selections keep the plan step
    // with its availability notice. A saved draft for the same plan keeps its
    // harvest method; the explicit URL choice wins over the draft's step.
    const chosenOnTreePage = !!preferredKey && !!v?.offer && open;
    return { scheme, method, step: chosenOnTreePage ? 1 : scheme && same ? Math.min(d!.step, 1) : 0 };
  });
  const [selected, setSelected] = useState(init.scheme);
  const [method, setMethod] = useState(init.method);
  const [step, setStep] = useState(init.step);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState(''), [address, setAddress] = useState('');
  const [addr, setAddr] = useState({ line1: '', line2: '', pin: '', city: '', state: '' });
  const [pinNote, setPinNote] = useState('');
  const cityEdited = useRef(false), stateEdited = useRef(false), lastPinLookup = useRef('');
  const composeAddress = (a: typeof addr) => [a.line1.trim(), a.line2.trim(), a.city.trim(), a.state.trim()].filter(Boolean).join(', ') + (a.pin.trim() ? ` – ${a.pin.trim()}` : '');
  const updateAddr = (patch: Partial<typeof addr>) => {
    setAddr(prev => { const next = { ...prev, ...patch }; setAddress(composeAddress(next)); return next; });
    setSelectedSavedAddressId('');
  };
  const parseAddress = (raw: string, recipient = '') => {
    const pin = raw.match(/(?:^|\D)([1-9]\d{5})(?:\D|$)/)?.[1] ?? '';
    const lines = raw.split('\n').map(s => s.trim()).filter(Boolean);
    const body = lines.filter((line, i) => !(i === 0 && recipient && line.toLowerCase() === recipient.toLowerCase())).join(', ');
    const parts = body.replace(pin, '').split(',').map(s => s.replace(/[–-]\s*$/, '').trim()).filter(Boolean);
    const next = { line1: parts[0] ?? '', line2: parts.length > 3 ? parts.slice(1, -2).join(', ') : '', pin,
      city: parts.length >= 3 ? parts[parts.length - 2] : parts.length === 2 ? parts[1] : '',
      state: parts.length >= 3 ? parts[parts.length - 1] : '' };
    cityEdited.current = !!next.city; stateEdited.current = !!next.state; lastPinLookup.current = '';
    setAddr(next); setAddress(composeAddress(next)); setPinNote('');
  };
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState('');
  const [acceptedFor, setAcceptedFor] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const submissionLock = useRef(false);
  const [preparationError, setPreparationError] = useState('');
  const reduce = useReducedMotion();
  const topRef = useRef<HTMLDivElement>(null);

  const plan = forTree.find(p => p.key === selected);
  const offer = plan?.offer;
  const consentKey = JSON.stringify([selected, offer?.id, offer?.version, offer?.agreementVersion, method, name, address]);
  const accepted = acceptedFor === consentKey;
  const purchasable = open && !!offer;
  const methodOk = !!plan && plan.fulfilmentMethods.includes(method);
  const isDelivery = method === 'delivery';

  // Discard selections that no longer exist in current data.
  useEffect(() => { if (selected && !plan) { setSelected(''); setStep(0); } }, [selected, plan]);
  useEffect(() => {
    if (!plan) return;
    if (method && !plan.fulfilmentMethods.includes(method)) setMethod('');
    else if (!method && plan.fulfilmentMethods.length === 1) setMethod(plan.fulfilmentMethods[0]);
  }, [plan, method]);
  useEffect(() => { writeDraft(tree.id, { scheme: selected, method, step }); }, [tree.id, selected, method, step]);
  // Consent never survives a change of agreement.
  useEffect(() => { setAcceptedFor(null); }, [selected, offer?.id, offer?.version, offer?.agreementVersion, method, name, address]);

  const me = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  const signedIn = !!me.data;
  const savedAddresses = me.data?.profile.addresses ?? [];
  useEffect(() => { if (me.data && !name) setName(me.data.profile.displayName || me.data.displayName || ''); }, [me.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (address) return;
    const defaultAddress = me.data?.profile.addresses?.find(item => item.isDefault);
    if (defaultAddress) {
      setSelectedSavedAddressId(defaultAddress.id);
      parseAddress(defaultAddress.address, defaultAddress.recipient);
    } else if (me.data?.profile.address) parseAddress(me.data.profile.address);
  }, [me.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const pin = addr.pin.trim();
    if (!/^[1-9]\d{5}$/.test(pin) || lastPinLookup.current === pin) return;
    const timer = setTimeout(async () => {
      lastPinLookup.current = pin;
      try {
        const res = await fetch(`/api/v1/public/pincode/${pin}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.city || !data?.state) throw new Error(data?.error || 'lookup failed');
        setAddr(prev => {
          if (prev.pin.trim() !== pin) return prev;
          const next = { ...prev, city: cityEdited.current ? prev.city : data.city, state: stateEdited.current ? prev.state : data.state };
          setAddress(composeAddress(next)); return next;
        });
        setPinNote(`City and state auto-filled from PIN ${pin}. You can edit them if needed.`);
      } catch (error) {
        setPinNote(error instanceof Error && /could not find/i.test(error.message)
          ? 'We could not find that PIN code. Check it, or type your city and state yourself.'
          : 'We could not auto-fill city/state right now. Please type them yourself.');
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [addr.pin]); // eslint-disable-line react-hooks/exhaustive-deps

  const reserveAdoption = useReserveAdoption(), reserveTest = useCreateRazorpayTestOrder();
  const reserve = testMode ? reserveTest : reserveAdoption;
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const estimate = plan && methodOk ? adoptionEstimate(plan, method) : null;

  const structuredAddressError = !isDelivery ? null
    : !addr.line1.trim() ? 'Enter address line 1 (house number and street).'
    : !/^[1-9]\d{5}$/.test(addr.pin.trim()) ? 'Enter your 6-digit PIN code — city and state will auto-fill.'
    : !addr.city.trim() || !addr.state.trim() ? 'Enter your city and state (they auto-fill from the PIN code).'
    : deliveryAddressError(address);
  const stepError = step === 0 ? (plan ? null : 'Choose a plan to continue.')
    : step === 1 ? (!methodOk ? 'Choose how to receive your harvest.' : purchasable ? (signedIn ? (adoptionDetailsError(method, name, address) ?? structuredAddressError) : 'Sign in with your mobile number to continue.') : null)
    : null;
  const canPay = purchasable && !!offer && !structuredAddressError && (testMode ? canStartTestPayment : canReserveAdoption)(data, offer.id, method, name, address, accepted);

  function go(n: number) {
    if (submissionLock.current || n < 0 || n > 2 || (n > step && stepError)) return;
    setDir(n > step ? 1 : -1); setStep(n);
    topRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  async function pay() {
    if (step !== 2 || !signedIn || !offer || !canPay || reserve.isPending || submitted || submissionLock.current) return;
    const payload = { treeId: tree.id, offerId: offer.id, offerVersion: offer.version, fulfilment: method as AdoptionReservationInputFulfilment, name: name.trim(), ...(isDelivery ? { deliveryAddress: address.trim() } : {}), ...(salesBookingToken ? { salesBookingToken } : {}), ...(officeBookingToken ? { officeBookingToken } : {}), acceptedTerms: true as const };
    const fingerprint = JSON.stringify([testMode ? 'test-payment' : 'adoption', payload, offer.version, offer.agreementVersion]);
    submissionLock.current = true;
    setSubmitted(true); setPreparationError('');
    try {
      const request = await prepareAdoptionRequest(fingerprint);
      reserve.mutate({ data: { ...payload, idempotencyKey: request.idempotencyKey } }, {
        onSuccess: (order) => {
          trackEvent('adoption_checkout_started', {
            tree_species: tree.species.trim().toLocaleLowerCase(),
            allocation_type: plan?.allocationType ?? 'unspecified',
            fulfilment: method,
            payment_mode: order.paymentMode,
          });
          if (salesBookingToken && !testMode && order.paymentMode === 'live') markAgentAssistedOrder(order.id);
          clearAdoptionRequest(request.storageKey);
          clearDraft(tree.id);
          qc.setQueryData(testMode ? getGetRazorpayTestOrderQueryKey(order.id) : getGetAdoptionOrderQueryKey(order.id), order);
          void qc.invalidateQueries({ queryKey: getGetAdoptionCheckoutQueryKey(tree.id) });
          void qc.invalidateQueries({ queryKey: getGetCustomerDashboardQueryKey() });
          void invalidateCatalogue(qc);
          if (order.paymentMethod !== 'cash-pending') requestAdoptionPayment(order.id);
          navigate(`/${testMode ? 'payment-tests' : 'adoption-orders'}/${order.id}`);
        },
        onError: (error) => {
          submissionLock.current = false; setSubmitted(false);
          const fields = (error as { data?: { fields?: { path?: string }[] } })?.data?.fields ?? [];
          if (fields.some(f => f.path === 'deliveryAddress' || f.path === 'name') || /delivery address|PIN code/i.test(errorMessage(error))) setStep(1);
        },
      });
    } catch (error) {
      submissionLock.current = false; setSubmitted(false); setPreparationError(errorMessage(error));
    }
  }

  const returnTo = `/checkout/${tree.id}?offer=${encodeURIComponent(offer?.id ?? selected)}${salesBookingToken ? `&sales=${encodeURIComponent(salesBookingToken)}` : ''}${officeBookingToken ? `&officeBooking=${encodeURIComponent(officeBookingToken)}` : ''}${officeCashPayment ? '&officePayment=cash' : ''}`;
  const unavailable = !open
    ? agentLinkBlocked ? 'This Agent booking link cannot be used in Razorpay Test Mode. Test payments never create commission.' : 'Online adoption is not open for this tree right now. You can explore every plan and its options, then send us an enquiry.'
    : officeBookingToken && (!pinnedOfficeOffer || !selected || !offer || offer.id !== pinnedOfficeOffer.id)
      ? 'This office booking link is limited to the tree and offer selected by staff. Ask staff for a fresh link if the selection is no longer available.'
      : plan && !offer ? 'This plan cannot be adopted online for this tree right now. Explore it, then send us an enquiry.' : '';


  const deliveryAtActuals = !!plan && plan.deliveryFeePaise === 0 && /delivery charges/i.test(`${plan.inclusions} ${plan.exclusions} ${plan.fulfilmentPolicy}`) && /payable/i.test(`${plan.inclusions} ${plan.exclusions} ${plan.fulfilmentPolicy}`);
  const summary = (variant: 'bar' | 'rail') => (
    <aside className={cn('relative overflow-hidden rounded-[1.6rem] bg-gradient-to-br from-[#173e31] via-[#12382d] to-[#0d2b22] text-ivory shadow-[0_24px_52px_-24px_rgba(13,43,34,0.65)]',
      variant === 'bar' ? 'mt-6 p-5 sm:p-6' : 'space-y-4 p-6 lg:sticky lg:top-24')} data-testid="panel-summary">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#d8ad61] via-[#f1dcae] to-[#d8ad61]" />
      {plan ? <div className={cn(variant === 'bar' && 'flex flex-wrap items-center gap-x-10 gap-y-4')}>
        <div className="min-w-52">
          <p className="eyebrow text-[#e8c987]">Your selection</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-tight">{plan.name}</p>
          <p className="mt-0.5 text-xs text-ivory/65"><span>{plan.durationMonths}</span> <span>months</span> · <span>one-time fee</span>{method ? ` · ${FULFIL[method] ?? method}` : ''}</p>
        </div>
        <dl className={cn('text-sm', variant === 'bar' ? 'min-w-60 flex-1 space-y-1.5' : 'mt-4 space-y-2')}>
          <Row k="Adoption fee" v={formatFee(plan.feePaise)} />
          {estimate && plan.taxKnown && plan.taxBps > 0 && <Row k={`Tax (${plan.taxBps / 100}%)`} v={formatFee(estimate.taxPaise)} />}
          {estimate && isDelivery && plan.deliveryFeePaise > 0
            ? <Row k="Delivery, tax inclusive" v={formatFee(estimate.deliveryFeePaise)} />
            : deliveryAtActuals && <div className="flex items-center justify-between gap-4"><dt className="inline-flex items-center gap-1.5 opacity-80"><Truck className="h-3.5 w-3.5" /><span>Delivery</span></dt><dd className="text-right text-[13px] font-medium text-[#f1dcae]">Payable at delivery/pickup</dd></div>}
        </dl>
        <div className={cn(variant === 'bar' ? 'text-right' : 'mt-4 border-t border-ivory/20 pt-3')}>
          <p className="eyebrow text-[10px] text-ivory/55">{estimate ? 'Total today' : 'From'}</p>
          <p className="font-display text-[2rem] font-semibold leading-none text-[#f5ce8b]" data-testid="text-estimate-total">{formatFee(estimate && plan.taxKnown ? estimate.totalPaise : plan.feePaise)}</p>
        </div>
        <p className={cn('text-xs leading-relaxed text-ivory/65', variant === 'bar' ? 'w-full' : 'mt-3')}>{officeCashPayment ? 'Your OTP and agreement are confirmed first. Office staff will record the cash receipt; no online payment opens.' : testMode ? 'Our server confirms the total, then opens Razorpay Test Mode. No tree allocation is held.' : purchasable ? 'Our server confirms the final total when the tree is held. Payment opens straight after.' : 'Shown for reference. Online adoption is not open for this selection.'}</p>
      </div> : <div>
        <p className="eyebrow text-[#e8c987]">Your selection</p>
        <p className="mt-2 text-sm text-ivory/70">Select a plan to see its total.</p>
      </div>}
      {payment.mode === 'test' && <p className={cn('flex items-start gap-2 rounded-2xl border border-[#efbd68]/30 bg-[#efbd68]/10 p-3 text-xs leading-relaxed text-[#f6e3bb]', variant === 'bar' ? 'mt-4' : 'mt-4')} data-testid="text-nonlive"><FlaskConical className="mt-0.5 h-4 w-4 shrink-0" /><span>Non-live payment environment. No real money is collected.</span></p>}
      {plansFailed && <button type="button" onClick={retryPlans} className="mt-3 text-xs underline">Some plan details did not load. Retry</button>}
    </aside>
  );

  const header = <div ref={topRef} className="scroll-mt-24">
    <Link href={`/adopt/${tree.id}`} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-emerald" data-testid="link-back-tree"><ArrowLeft className="h-4 w-4" />All plans for {tree.name}</Link>
    <div className="mt-4 flex items-center gap-4">
      {(tree.images?.[0]?.url ?? tree.image) && <img src={tree.images?.[0]?.url ?? tree.image} alt={tree.name} className="h-14 w-14 rounded-xl object-cover" />}
      <div className="min-w-0"><p className="font-mono text-xs text-harvest">{tree.treeCode} · {tree.farmName}</p><h1 className="text-2xl font-light text-emerald md:text-3xl">Adopt {tree.name}</h1></div>
    </div>
    {officeBookingToken && <div className="mt-4 flex items-start gap-3 rounded-xl border border-harvest/30 bg-harvest/10 p-4 text-sm text-soil" data-testid="notice-office-booking"><Lock className="mt-0.5 h-4 w-4 shrink-0" /><p><strong>Office booking.</strong> Continue with the same tree and offer selected by staff. Sign in using the mobile number you gave the office; the booking is verified against that number.</p></div>}
    <div className="mt-6"><StepRail steps={steps} current={step} onJump={go} /></div>
  </div>;

  if (forTree.length === 0) return <>{header}<div className="mt-8">
    <EmptyState icon={<MessageCircle className="h-6 w-6" />} title="No harvest plan is available for this tree yet." body={plansFailed ? 'Plan details could not be loaded.' : 'Send us an enquiry and our team will help you find the right tree and plan.'}>
      {plansFailed && <button type="button" onClick={retryPlans} className={primary} data-testid="button-retry-plans">Try again</button>}
      <Link href="/contact" className={primary} data-testid="link-enquire">Send an enquiry</Link>
      <Link href={`/adopt/${tree.id}`} className={ghost}>Back to tree</Link>
    </EmptyState></div></>;

  const motionProps = reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.12 } }
    : { initial: { opacity: 0, x: dir * 28 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: dir * -28 }, transition: { duration: 0.32, ease: [0.2, 0.7, 0.2, 1] as const } };

  return <>
    {header}
    {testMode && <p className="mt-4 rounded-xl border border-harvest/40 bg-harvest/10 px-3 py-2.5 text-[13px] leading-snug text-soil" data-testid="notice-test-checkout"><strong>Razorpay Test Mode.</strong> Complete the full payment flow without real money. No tree is reserved and no adoption is created.</p>}
    {unavailable && step === 0 && <Notice>{unavailable}</Notice>}
    <div className={cn('mt-6', step > 0 && 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]')}>
      <div className="min-w-0 overflow-x-clip">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} {...motionProps}>
            {step === 0 && <div role="radiogroup" aria-label="Harvest plans">
              <h2 className="font-display text-[1.8rem] font-semibold leading-tight text-emerald sm:text-4xl">Choose your plan</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">Which plan suits your family? Every plan is a one-time adoption fee — tap <strong className="text-emerald">Choose this plan</strong> on the one you like.</p>
              <div className="mt-5"><TierGrid count={forTree.length}>
                  {forTree.map((p, i) => <TierSlot key={p.key} index={i}><PlanTier plan={p} featured={forTree.length >= 3 && i === 1} selected={p.key === selected} onSelect={() => {
                   if (officeBookingToken && pinnedOfficeOffer && p.offer?.id !== pinnedOfficeOffer.id) return;
                  if (selected !== p.key) trackEvent('adoption_plan_selected', {
                    tree_species: p.species.trim().toLocaleLowerCase(), allocation_type: p.allocationType ?? 'unspecified',
                  });
                  setSelected(p.key);
                }} onChoose={() => {
                  if (officeBookingToken && pinnedOfficeOffer && p.offer?.id !== pinnedOfficeOffer.id) return;
                  if (selected !== p.key) trackEvent('adoption_plan_selected', {
                    tree_species: p.species.trim().toLocaleLowerCase(), allocation_type: p.allocationType ?? 'unspecified',
                  });
                  setSelected(p.key); setDir(1); setStep(1);
                  topRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
                }}
                  badge={open && !p.offer ? <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">Enquiry only</span> : undefined} /></TierSlot>)}
              </TierGrid></div>
              {plan && summary('bar')}
            </div>}

            {step === 1 && plan && <div className="space-y-6">
              <Panel title="How should your harvest reach you?">
                <div role="radiogroup" aria-label="Harvest fulfilment options" className="grid gap-2 sm:grid-cols-3">
                  {plan.fulfilmentMethods.map(m => <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)} data-testid={`option-fulfilment-${m}`}
                    className={cn('rounded-xl border p-4 text-left transition-[border-color,background-color,transform] duration-200 motion-reduce:transition-none', method === m ? 'border-harvest bg-harvest/10 ring-1 ring-harvest' : 'border-border bg-background hover:border-leaf')}>
                    <span className="block font-semibold text-emerald">{FULFIL[m] ?? m}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{FULFIL_NOTE[m]}</span>
                    {m === 'delivery' && (plan.deliveryFeePaise > 0
                      ? <span className="mt-2 block font-mono text-xs text-soil">+{formatPaise(plan.deliveryFeePaise)} delivery</span>
                      : deliveryAtActuals && <span className="mt-2 block text-xs font-medium text-soil">Delivery charges payable at delivery/pickup</span>)}
                  </button>)}
                </div>
                {method === 'sale-settlement' && <p className="mt-3 rounded-xl bg-secondary p-3 text-sm">The adoption fee is paid now. Any later harvest-sale proceeds depend on actual yield, sale prices and the plan's deductions, and are never guaranteed. Settlement details are collected later.</p>}
                {isDelivery && <p className="mt-3 text-sm text-muted-foreground">Delivers to: {plan.deliveryRegions || 'regions not stated'}.</p>}
                {plan.fulfilmentPolicy && <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{plan.fulfilmentPolicy}</p>}
              </Panel>
              {purchasable && <Panel title="Adopter details">
                {me.isLoading ? <Skeleton className="h-20 rounded-xl" /> : !signedIn ? <div className="rounded-xl bg-secondary/70 p-4" data-testid="panel-signin-first">
                  <p className="font-semibold text-emerald">Sign in with your mobile number first</p>
                  <p className="mt-1 text-sm text-muted-foreground">Your plan and harvest choice are kept. You will return here to add your name{isDelivery ? ' and address' : ''}.</p>
                  <Link href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`} className={cn(primary, 'mt-4')} data-testid="link-signin-continue"><Smartphone className="h-4 w-4" />Sign in with mobile</Link>
                  {officeBookingToken && <p className="mt-3 text-xs text-soil">Use the same mobile number you gave the office staff. The booking cannot be attached to a different number.</p>}
                </div> : <div className="space-y-4">
                  <label className="block space-y-1.5 text-sm font-medium text-emerald">Adopter name<Input value={name} onChange={e => setName(e.target.value)} maxLength={120} className="bg-background" data-testid="input-adopter-name" /></label>
                  {isDelivery && <div className="space-y-3">
                    {savedAddresses.length > 0 && <label className="block space-y-1.5 text-sm font-medium text-emerald">
                      Use a saved address
                      <select value={selectedSavedAddressId} onChange={e => {
                        const saved = savedAddresses.find(item => item.id === e.target.value);
                        setSelectedSavedAddressId(saved?.id ?? '');
                        if (saved) parseAddress(saved.address, saved.recipient);
                      }} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-foreground" data-testid="select-saved-address">
                        <option value="">Choose a saved address</option>
                        {savedAddresses.map(item => <option key={item.id} value={item.id}>{item.label} · {item.recipient}</option>)}
                      </select>
                    </label>}
                    <div className="grid gap-3">
                      <label className="block space-y-1.5 text-sm font-medium text-emerald">Address line 1<Input value={addr.line1} onChange={e => updateAddr({ line1: e.target.value })} maxLength={200} autoComplete="address-line1" className="bg-background" placeholder="House number, street" data-testid="input-address-line1" /></label>
                      <label className="block space-y-1.5 text-sm font-medium text-emerald">Address line 2 <span className="font-normal text-muted-foreground">(optional)</span><Input value={addr.line2} onChange={e => updateAddr({ line2: e.target.value })} maxLength={200} autoComplete="address-line2" className="bg-background" placeholder="Area, landmark" data-testid="input-address-line2" /></label>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1.5 text-sm font-medium text-emerald">PIN code<Input value={addr.pin} onChange={e => { const pin = e.target.value.replace(/\D/g, '').slice(0, 6); cityEdited.current = false; stateEdited.current = false; setPinNote(''); updateAddr({ pin }); }} maxLength={6} inputMode="numeric" autoComplete="postal-code" aria-invalid={!!addr.pin && !/^[1-9]\d{5}$/.test(addr.pin)} className="bg-background" placeholder="624001" data-testid="input-pin-code" /></label>
                        <label className="block space-y-1.5 text-sm font-medium text-emerald">City<Input value={addr.city} onChange={e => { cityEdited.current = true; updateAddr({ city: e.target.value }); }} maxLength={80} autoComplete="address-level2" className="bg-background" placeholder="Auto-fills from PIN" data-testid="input-city" /></label>
                      </div>
                      <label className="block space-y-1.5 text-sm font-medium text-emerald">State<Input value={addr.state} onChange={e => { stateEdited.current = true; updateAddr({ state: e.target.value }); }} maxLength={80} autoComplete="address-level1" className="bg-background" placeholder="Auto-fills from PIN" data-testid="input-state" /></label>
                      {pinNote
                        ? <p role="status" className={cn('text-sm', /could not/i.test(pinNote) ? 'font-medium text-destructive' : 'text-muted-foreground')} data-testid="text-pin-note">{pinNote}</p>
                        : <p className="text-xs text-muted-foreground">Enter your 6-digit PIN code and city/state will auto-fill. Delivery is PAN India; delivery charges are payable at actuals at delivery/pickup.</p>}
                      {!!addr.pin && !/^[1-9]\d{5}$/.test(addr.pin) && <p role="alert" className="text-sm font-medium text-destructive" data-testid="text-address-error">Enter your 6-digit PIN code — city and state will auto-fill.</p>}
                    </div>
                  </div>}
                </div>}
              </Panel>}
            </div>}

            {step === 2 && plan && <div className="space-y-6">
              {unavailable && <Notice>{unavailable}</Notice>}
              <Panel title={testMode ? 'Review your test checkout' : offer && purchasable ? `Agreement ${offer.agreementVersion}` : 'Published plan terms'}>
                {!purchasable && <p className="mb-3 text-xs text-muted-foreground">This is the plan's published configuration for reference. It is not an agreement you can accept online right now.</p>}
                <dl className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {[['Tree', `${tree.name} (${tree.treeCode})`], ['Plan', `${plan.name} · v${plan.version}`], ['Duration', `${plan.durationMonths} months`], ['Harvest', FULFIL[method] ?? method],
                    ...(purchasable && name ? [['Adopter', name.trim()]] : []), ...(purchasable && isDelivery && address ? [['Deliver to', address.trim()]] : [])].map(([k, v]) =>
                    <div key={k} className="min-w-0"><dt className="eyebrow text-[10px] text-muted-foreground">{k}</dt><dd className="mt-1 break-words font-medium">{v}</dd></div>)}
                </dl>
                <AgreementText offer={{ ...plan, benefit: plan.entitlement }} />
                {purchasable && offer && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-secondary/60 p-3 text-sm">
                  <input type="checkbox" checked={accepted} disabled={submitted || reserve.isPending} onChange={e => setAcceptedFor(e.target.checked ? consentKey : null)} className="mt-1 accent-emerald" data-testid="checkbox-accept-terms" />
                  <span>{testMode ? 'I understand this is a Razorpay test payment. No real money is collected and no adoption, reservation or harvest entitlement is created.' : <>I have read and accept agreement {offer.agreementVersion} for {offer.name} version {offer.version}, exactly as shown above, including the risks and shortfall policy.</>}</span>
                </label>}
              </Panel>
            </div>}
          </motion.div>
        </AnimatePresence>

        <div className={cn('fixed inset-x-0 bottom-[calc(4.6rem+env(safe-area-inset-bottom))] z-40 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/95 px-5 py-3 shadow-[0_-8px_24px_-16px_hsl(var(--emerald)/0.3)] backdrop-blur-md lg:static lg:mt-8 lg:bg-transparent lg:px-0 lg:pt-5 lg:shadow-none lg:backdrop-blur-none', step === 0 && 'hidden lg:flex')}>
          {step > 0 ? <button type="button" disabled={submitted || reserve.isPending} onClick={() => go(step - 1)} className={ghost} data-testid="button-back"><ArrowLeft className="h-4 w-4" />Back</button> : <Link href={`/adopt/${tree.id}`} className={ghost}>Cancel</Link>}
          {plan && step < 2 && <div className="text-center lg:hidden"><p className="text-[10px] text-muted-foreground">{estimate ? 'Estimated total' : 'Plan fee'}</p><p className="text-sm font-semibold text-emerald">{formatFee(estimate?.totalPaise ?? plan.feePaise)}</p></div>}
          <div className="flex flex-col items-end gap-1.5">
            {step < 2 ? <button type="button" disabled={!!stepError} onClick={() => go(step + 1)} className={primary} data-testid="button-next">Next<ArrowRight className="h-4 w-4" /></button>
              : purchasable ? <button type="button" disabled={!canPay || reserve.isPending || submitted} onClick={pay} className={cn(primary, 'bg-harvest px-7')} data-testid="button-reserve">
                  {(reserve.isPending || submitted) ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}{officeCashPayment ? 'Confirm agreement · pay at office' : testMode ? 'Test pay' : 'Pay'} {estimate ? formatFee(estimate.totalPaise) : ''}</button>
              : <Link href="/contact" className={cn(primary, 'bg-harvest')} data-testid="link-enquire-plan"><MessageCircle className="h-4 w-4" />Send an enquiry</Link>}
            {step < 2 && stepError && <p className="text-xs text-muted-foreground" data-testid="text-step-hint">{stepError}</p>}
            {step === 2 && purchasable && !accepted && <p className="text-xs text-muted-foreground">{testMode ? 'Confirm the Test Mode notice to continue.' : 'Accept the agreement to pay.'}</p>}
          </div>
        </div>
        {reserve.isError && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errorMessage(reserve.error)}{errorStatus(reserve.error) === undefined && (testMode ? ' Retrying is safe; the same request will not create duplicate test orders.' : ' Retrying is safe; the same request will not reserve twice.')}</p>}
        {preparationError && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{preparationError}</p>}
      </div>

      {step > 0 && summary('rail')}
    </div>
    <div className="h-44 lg:hidden" aria-hidden="true" />
  </>;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-[1.4rem] border border-border bg-card p-5 md:p-6"><h2 className="mb-4 text-xl text-emerald">{title}</h2>{children}</section>;
}
function Notice({ children }: { children: ReactNode }) {
  return <p className="mt-6 flex items-start gap-2 rounded-2xl border border-harvest/35 bg-harvest/8 px-4 py-3 text-sm text-soil" data-testid="panel-checkout-closed"><Info className="mt-0.5 h-4 w-4 shrink-0" />{children}</p>;
}
function Row({ k, v }: { k: string; v: string }) { return <div className="flex justify-between gap-4"><dt className="opacity-80">{k}</dt><dd>{v}</dd></div>; }
