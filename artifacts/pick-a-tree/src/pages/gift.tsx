import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Clock, Download, FileText, Gift, Loader2, Printer, QrCode, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  downloadGiftBatch, getGetGiftCatalogueQueryKey, getGetGiftOrderQueryKey, getGetMeQueryKey, getListGiftOrdersQueryKey,
  useGetGiftCatalogue, useGetGiftOrder, useGetMe, useListGiftOrders, useReserveGiftOrder, useStartGiftPayment, useUpdateGiftRecipients, useVerifyGiftPayment,
  type GiftCampaign, type GiftOrder,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, Section, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { AgreementText } from '@/components/adoption/agreement';
import { Fact, GiltRule, ModeChip, TestBanner, giftBtn, giftBtn2, giftInput } from '@/components/gift/gift-bits';
import { errorMessage, errorStatus, formatDate, formatPaise, IMAGES, useSeo } from '@/lib/brand';
import { clearAdoptionRequest, consumeAdoptionPayment, prepareAdoptionRequest, requestAdoptionPayment } from '@/lib/adoption-flow';
import { parseGiftRecipientCsv } from '@/lib/gift-recipient-csv';
import { batches, giftFulfilments, loadPrinted, MODE_LINE, savePdf, savePrinted } from '@/lib/gift-flow';
import { trackEvent, trackEventOncePerSession } from '@/lib/analytics';
import { loadRazorpay } from '@/pages/checkout';
import { cn } from '@/lib/utils';

const PENDING = ['reserved', 'creating-payment', 'payment-pending'];

/* ================= Catalogue + guided bulk order ================= */

function purchaseBlock(c: GiftCampaign, paymentAvailable: boolean, printingReady: boolean): string | null {
  if (!paymentAvailable) return 'Online payment is not available right now.';
  if (!printingReady) return 'Certificate printing is not ready yet.';
  if (!c.agreement) return 'Scheme terms are not published for this gift.';
  if (c.unavailableMessage) return c.unavailableMessage;
  if (c.availableQuantity < c.minQuantity) return 'Not enough harvest allocation remains for the minimum order.';
  return null;
}

export function GiftCataloguePage() {
  useSeo('Harvest gifts', 'Give one person, a wedding party or a whole team a real share of an orchard harvest: a yield entitlement or a place in a shared-tree group, redeemed by QR.');
  const q = useGetGiftCatalogue({ query: { queryKey: getGetGiftCatalogueQueryKey(), staleTime: 15000 } });
  const me = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  const [picked, setPicked] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const campaign = q.data?.campaigns.find(c => c.id === picked) ?? null;
  useEffect(() => { if (picked) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [picked]);

  return <>
    <section className="gift-paper relative overflow-hidden border-b border-gilt/30">
      <div className="kolam-bg pointer-events-none absolute inset-y-0 right-0 hidden w-1/3 opacity-60 lg:block" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-5 pb-16 pt-14 md:px-8 md:pb-20 md:pt-20 lg:grid-cols-12">
        <div className="gift-rise lg:col-span-7">
          <p className="eyebrow text-gift">Harvest gifts · Personal · Wedding · Corporate · Any occasion</p>
          <h1 className="mt-5 text-[2.6rem] font-light leading-[1.02] text-emerald sm:text-6xl md:text-7xl" data-testid="text-page-title">Give someone <em className="text-gift">a share of the harvest</em>.</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">One gift for a friend, a hundred for wedding guests, or a set for your team. Each certificate carries a QR code: the recipient scans it, verifies by mobile OTP and claims a real scheme entitlement, a portion of orchard yield or a place in a shared-tree group. Nobody receives a tree of their own, and recipients never pay.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#campaigns" className={giftBtn} data-testid="link-see-gifts">Choose a gift <ArrowRight className="h-4 w-4" /></a>
            {me.data && <Link href="/gift-orders" className={giftBtn2} data-testid="link-my-gift-orders">My gift orders</Link>}
            <Link href="/corporate-gifting" className={giftBtn2} data-testid="link-corporate">Corporate enquiry</Link>
          </div>
        </div>
        <div className="gift-rise lg:col-span-5" style={{ animationDelay: '.12s' }}>
          <div className="gift-frame relative rotate-[1.5deg] rounded-[1.4rem] bg-[hsl(44_60%_97%)] p-8 shadow-xl">
            <p className="text-center font-mono text-[10px] uppercase tracking-[0.3em] text-gilt">Pick My Tree</p>
            <p className="mt-3 text-center font-display text-3xl text-emerald">Harvest Gift Certificate</p>
            <GiltRule className="my-4" />
            <p className="text-center font-display italic text-muted-foreground">With warm wishes from</p>
            <p className="mt-1 text-center font-display text-2xl text-gift">Your name, couple or company</p>
            <div className="mt-6 flex items-end justify-between">
              <div className="text-xs text-muted-foreground"><p className="eyebrow text-[9px] text-gilt">Redeem by</p><p className="font-semibold text-emerald">within the scheme term</p></div>
              <div className="flex h-16 w-16 items-center justify-center rounded-md border border-emerald/20 bg-card"><QrCode className="h-10 w-10 text-emerald" strokeWidth={1.2} /></div>
            </div>
            <p className="mt-4 text-center text-[10px] text-muted-foreground">Illustration of the printed layout</p>
          </div>
        </div>
      </div>
    </section>

    <Section className="py-14 md:py-16">
      <ol className="grid gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-4">
        {[['Choose', 'A published gift built on a real scheme, with its benefit, price and terms.'], ['Pay once', 'One order covers every recipient, from 1 to 500. The gift term starts when payment is confirmed.'], ['Print', 'Download numbered PDF certificates in batches of 25 until all are printed.'], ['Recipients claim', 'Scan, verify mobile by OTP, claim before the redemption deadline.']].map(([t, d], i) =>
          <li key={t} className="bg-card p-6"><span className="font-mono text-xs text-gilt">0{i + 1}</span><p className="mt-2 font-display text-xl text-emerald">{t}</p><p className="mt-1 text-sm text-muted-foreground">{d}</p></li>)}
      </ol>
    </Section>

    <Section id="campaigns" className="pt-0 md:pt-0">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow text-gift">Published gifts</p><h2 className="mt-2 text-4xl font-light text-emerald">Choose your gift</h2></div></div>
      {q.data?.testOnly && <div className="mt-6"><TestBanner>These gifts run in payment test mode. Orders and claims are illustrations only: no money is collected and no recipient receives a real entitlement.</TestBanner></div>}
      <div className="mt-8">
        {q.isLoading ? <div className="grid gap-5 md:grid-cols-2"><Skeleton className="h-80 rounded-[1.6rem]" /><Skeleton className="h-80 rounded-[1.6rem]" /></div>
          : q.isError || !q.data ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
          : q.data.campaigns.length === 0 ? <EmptyState icon={<Gift className="h-6 w-6" />} title="No gifts are open for ordering yet." body="Gift campaigns appear here once a scheme is approved for gifting. Tell us the occasion and how many gifts you need and we will help.">
              <Link href="/corporate-gifting" className={giftBtn}>Send an enquiry</Link></EmptyState>
          : <div className="grid gap-6 lg:grid-cols-2">{q.data.campaigns.map((c, i) => {
              const block = purchaseBlock(c, q.data.paymentAvailable, q.data.printingReady);
              const active = picked === c.id;
              return <motion.article key={c.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06, duration: 0.5 }}
                className={cn('group relative flex flex-col overflow-hidden rounded-[1.6rem] border bg-card transition-colors', active ? 'border-gift ring-4 ring-gift/10' : 'border-border hover:border-gilt')} data-testid={`card-gift-${c.id}`}>
                <div className="gift-paper border-b border-gilt/25 p-6 md:p-7">
                  <div className="flex flex-wrap items-center gap-2"><ModeChip mode={c.allocationMode} /><span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{c.occasion}</span></div>
                  <h3 className="mt-4 text-3xl font-light text-emerald">{c.title}</h3>
                  {c.message && <p className="mt-2 font-display italic text-muted-foreground">“{c.message}”</p>}
                </div>
                <div className="flex flex-1 flex-col p-6 md:p-7">
                  <p className="text-sm text-foreground/85"><span className="font-semibold text-emerald">{c.schemeName}.</span> {c.benefit}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{MODE_LINE[c.allocationMode]}</p>
                  <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                    <Fact k={c.priceTiers.length ? 'Base per gift' : 'Per gift'} v={formatPaise(c.unitFeePaise + c.unitTaxPaise)} />
                    <Fact k="Term" v={`${c.durationMonths} months`} />
                    <Fact k="Claim window" v={`${c.redemptionDays} days`} />
                    <Fact k="Quantity" v={`${c.minQuantity}–${Math.min(c.maxQuantity, c.availableQuantity)}`} />
                  </dl>
                  {c.priceTiers.length > 0 && <p className="mt-3 text-xs font-medium text-emerald">Quantity pricing: {c.priceTiers.map(tier => `${tier.minimumQuantity}+ gifts · ${(tier.discountBps / 100).toFixed(2)}% off`).join(' · ')}</p>}
                  <div className="mt-auto pt-6">
                    {block ? <p className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground" data-testid={`text-unavailable-${c.id}`}>{block}</p>
                      : <button type="button" onClick={() => setPicked(c.id)} className={cn(giftBtn, 'w-full', active && 'bg-gift')} data-testid={`button-choose-${c.id}`}>{active ? 'Selected' : 'Choose this gift'}</button>}
                  </div>
                </div>
              </motion.article>;
            })}</div>}
      </div>
      <div ref={formRef} className="scroll-mt-24">
        <AnimatePresence mode="wait">
          {campaign && q.data && !purchaseBlock(campaign, q.data.paymentAvailable, q.data.printingReady) && (
            <motion.div key={campaign.id} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45 }}>
              <OrderComposer campaign={campaign} signedIn={!!me.data} testOnly={q.data.testOnly} onCancel={() => setPicked(null)} />
            </motion.div>)}
        </AnimatePresence>
      </div>
    </Section>

    <Section className="pt-0 md:pt-0">
      <div className="grid items-center gap-8 overflow-hidden rounded-[1.8rem] bg-emerald text-ivory md:grid-cols-2">
        <img src={IMAGES.harvestHands} alt="Hands holding freshly picked fruit" className="h-64 w-full object-cover md:h-full" loading="lazy" />
        <div className="p-8 md:p-10">
          <Building2 className="h-7 w-7 text-harvest" strokeWidth={1.4} />
          <h2 className="mt-3 text-3xl font-light">Need more than 500, or a bespoke quote?</h2>
          <p className="mt-3 text-ivory/75">Corporate teams can order up to 500 online with the company name in the title and message. Larger orders are quoted individually.</p>
          <div className="mt-6 flex flex-wrap gap-3"><Link href="/corporate-gifting" className="rounded-full bg-harvest px-6 py-3 text-sm font-semibold text-ivory" data-testid="link-corporate-band">Corporate enquiry</Link><Link href="/verify" className="rounded-full border border-ivory/40 px-6 py-3 text-sm font-semibold" data-testid="link-verify-band">Verify a certificate</Link></div>
        </div>
      </div>
    </Section>
  </>;
}

function OrderComposer({ campaign, signedIn, testOnly, onCancel }: { campaign: GiftCampaign; signedIn: boolean; testOnly: boolean; onCancel: () => void }) {
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const reserve = useReserveGiftOrder();
  const agreement = campaign.agreement!;
  const maxQ = Math.min(campaign.maxQuantity, campaign.availableQuantity, 500);
  const [step, setStep] = useState(0);
  const [quantity, setQuantity] = useState(String(campaign.minQuantity));
  const [name, setName] = useState('');
  const [occasion, setOccasion] = useState(campaign.occasion);
  const [message, setMessage] = useState(campaign.message);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const qty = Number(quantity);
  const qtyOk = Number.isInteger(qty) && qty >= campaign.minQuantity && qty <= maxQ;
  const detailsOk = qtyOk && name.trim().length >= 2 && name.trim().length <= 100 && occasion.trim().length >= 2 && occasion.trim().length <= 60 && message.length <= 300;
  const priceTier = [...campaign.priceTiers].sort((a, b) => a.minimumQuantity - b.minimumQuantity)
    .filter(tier => qtyOk && qty >= tier.minimumQuantity).at(-1);
  const discountBps = priceTier?.discountBps ?? 0;
  const feePerGift = Math.round(campaign.unitFeePaise * (10000 - discountBps) / 10000);
  const taxPerGift = Math.round(feePerGift * agreement.taxBps / 10000);
  const unit = feePerGift + taxPerGift;
  const methods = giftFulfilments(agreement);

  async function submit() {
    if (lock.current || !detailsOk || !accepted) return;
    lock.current = true; setError('');
    try {
      const fp = `gift:${campaign.id}:${campaign.version}:${agreement.version}:${qty}:${name.trim()}:${occasion.trim()}:${message}`;
      const { storageKey, idempotencyKey } = await prepareAdoptionRequest(fp);
      const order = await reserve.mutateAsync({ data: { campaignId: campaign.id, campaignVersion: campaign.version, schemeVersion: agreement.version, quantity: qty, name: name.trim(), occasion: occasion.trim(), message, acceptedTerms: true, idempotencyKey } });
      trackEvent('gift_checkout_started', {
        quantity: order.quantity,
        allocation_mode: campaign.allocationMode,
        payment_mode: testOnly ? 'test' : 'live',
      });
      clearAdoptionRequest(storageKey);
      qc.setQueryData(getGetGiftOrderQueryKey(order.id), order);
      void qc.invalidateQueries({ queryKey: getListGiftOrdersQueryKey() });
      requestAdoptionPayment(order.id);
      navigate(`/gift-orders/${order.id}`);
    } catch (e) {
      const s = errorStatus(e);
      setError(s === 409 ? 'This gift or its scheme terms changed while you were reviewing. Refresh the page to see the current terms.' : errorMessage(e));
      lock.current = false;
    }
  }

  const steps = ['Quantity', 'Your details', 'Terms & pay'];
  return <div className="mt-10 overflow-hidden rounded-[1.8rem] border border-gilt/40 bg-card shadow-lg" data-testid="panel-order-composer">
    <div className="gift-paper flex flex-wrap items-center justify-between gap-3 border-b border-gilt/25 px-6 py-5 md:px-8">
      <div><p className="eyebrow text-gift">Ordering</p><p className="font-display text-2xl text-emerald">{campaign.title}</p></div>
      <ol className="flex gap-2" aria-label="Order steps">{steps.map((s, i) => <li key={s}><button type="button" disabled={i > step} onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined} className={cn('rounded-full px-3 py-1.5 text-xs font-semibold transition-colors', i === step ? 'bg-emerald text-ivory' : i < step ? 'bg-secondary text-emerald' : 'text-muted-foreground')} data-testid={`button-step-${i}`}>{i + 1}. {s}</button></li>)}</ol>
    </div>
    <div className="grid gap-8 p-6 md:p-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: 0.3 }}>
            {step === 0 && <div className="space-y-5">
              <label className="block"><span className="text-sm font-semibold text-emerald">How many gifts?</span>
                <input type="number" inputMode="numeric" min={campaign.minQuantity} max={maxQ} value={quantity} onChange={e => setQuantity(e.target.value)} className={cn(giftInput, 'mt-2 max-w-[200px] font-mono text-lg')} data-testid="input-quantity" aria-describedby="qty-help" /></label>
              <p id="qty-help" className="text-sm text-muted-foreground">Between {campaign.minQuantity} and {maxQ}. One certificate per recipient, each claimable once. A single personal gift is fine where the campaign allows it.</p>
              {!qtyOk && quantity !== '' && <p role="alert" className="text-sm text-destructive">Enter a whole number from {campaign.minQuantity} to {maxQ}.</p>}
              <p className="rounded-xl bg-secondary/60 p-4 text-sm text-emerald">{MODE_LINE[campaign.allocationMode]}</p>
              <button type="button" disabled={!qtyOk} onClick={() => setStep(1)} className={giftBtn} data-testid="button-next-details">Continue <ArrowRight className="h-4 w-4" /></button>
            </div>}
            {step === 1 && <div className="space-y-4">
              <label className="block"><span className="text-sm font-semibold text-emerald">Name on the certificates</span><input value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder="A person, a couple, or your company" className={cn(giftInput, 'mt-2')} data-testid="input-gift-name" /></label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Occasion presets">{['Personal', 'Wedding', 'Corporate', 'Birthday', 'Anniversary'].map(o => <button key={o} type="button" onClick={() => setOccasion(o)} className={cn('rounded-full border px-3 py-1 text-xs', occasion === o ? 'border-gift bg-gift text-ivory' : 'border-border')} data-testid={`button-occasion-${o.toLowerCase()}`}>{o}</button>)}</div>
              <label className="block"><span className="text-sm font-semibold text-emerald">Occasion</span><input value={occasion} maxLength={60} onChange={e => setOccasion(e.target.value)} className={cn(giftInput, 'mt-2')} data-testid="input-occasion" /></label>
              <label className="block"><span className="text-sm font-semibold text-emerald">Message to recipients <span className="font-normal text-muted-foreground">({message.length}/300)</span></span><textarea value={message} maxLength={300} rows={3} onChange={e => setMessage(e.target.value)} className={cn(giftInput, 'mt-2 resize-none')} data-testid="input-message" /></label>
              <p className="text-xs text-muted-foreground">Tamil and English both print. Recipient contact details are never requested here; each recipient verifies their own mobile when claiming.</p>
              <div className="flex gap-3"><button type="button" onClick={() => setStep(0)} className={giftBtn2}>Back</button><button type="button" disabled={!detailsOk} onClick={() => setStep(2)} className={giftBtn} data-testid="button-next-terms">Review terms <ArrowRight className="h-4 w-4" /></button></div>
            </div>}
            {step === 2 && <div className="space-y-5">
              <dl className="grid grid-cols-2 gap-4 rounded-2xl border border-border p-5 text-sm sm:grid-cols-3">
                <Fact k="Scheme" v={`${agreement.name} · v${agreement.version}`} /><Fact k="Benefit per gift" v={agreement.benefit} /><Fact k="Term" v={`${agreement.durationMonths} months from payment`} />
                <Fact k="Redeem within" v={`${campaign.redemptionDays} days, never past term end`} /><Fact k="Harvest options for recipients" v={methods.length ? methods.map(m => m === 'pickup' ? 'Farm pickup' : 'Delivery (no fee)').join(', ') : 'None configured'} /><Fact k="Agreement" v={agreement.agreementVersion} />
              </dl>
              <p className="rounded-xl border border-gift/25 bg-gift/5 p-4 text-sm text-gift"><strong>Dates matter:</strong> the gift term begins when your payment is confirmed, not when recipients redeem. Anyone who claims late still finish on the same end date. Sale settlement is not available for gifts.</p>
              <details open className="rounded-2xl border border-border p-5"><summary className="cursor-pointer font-semibold text-emerald">Scheme terms, risks and exclusions</summary><div className="mt-4"><AgreementText offer={agreement} /></div></details>
              <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--emerald))]" data-testid="checkbox-accept-terms" /><span>I have read the scheme terms, risks and exclusions above, and I understand recipients receive scheme entitlements, not individual trees.</span></label>
              {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" data-testid="text-order-error">{error}</p>}
              <div className="flex flex-wrap gap-3"><button type="button" onClick={() => setStep(1)} className={giftBtn2}>Back</button>
                {signedIn ? <button type="button" onClick={submit} disabled={!accepted || !detailsOk || reserve.isPending} className={cn(giftBtn, 'bg-gift')} data-testid="button-reserve-pay">{reserve.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Reserve and pay</button>
                  : <Link href="/sign-in?returnTo=%2Fgift" className={cn(giftBtn, 'bg-gift')} data-testid="link-signin-to-order">Sign in with mobile to order</Link>}
              </div>
            </div>}
          </motion.div>
        </AnimatePresence>
      </div>
      <aside className="h-fit rounded-2xl bg-emerald p-6 text-ivory lg:sticky lg:top-24" aria-live="polite">
        <p className="eyebrow text-harvest">Estimate</p>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="opacity-80">Base fee per gift</dt><dd>{formatPaise(campaign.unitFeePaise)}</dd></div>
          {discountBps > 0 && <div className="flex justify-between text-harvest"><dt className="opacity-90">Quantity discount ({(discountBps / 100).toFixed(2)}%)</dt><dd>−{formatPaise(campaign.unitFeePaise - feePerGift)}</dd></div>}
          <div className="flex justify-between"><dt className="opacity-80">Fee after discount</dt><dd>{formatPaise(feePerGift)}</dd></div>
          <div className="flex justify-between"><dt className="opacity-80">Tax per gift</dt><dd>{formatPaise(taxPerGift)}</dd></div>
          <div className="flex justify-between"><dt className="opacity-80">Gifts</dt><dd className="font-mono">{qtyOk ? qty : '—'}</dd></div>
          <div className="flex justify-between border-t border-ivory/20 pt-3 text-lg font-semibold"><dt>Total</dt><dd data-testid="text-estimate-total">{qtyOk ? formatPaise(unit * qty) : '—'}</dd></div>
        </dl>
        <p className="mt-4 text-xs text-ivory/70">The server confirms the final total before payment. Recipients never pay anything.</p>
        {testOnly && <p className="mt-3 rounded-lg bg-harvest/20 p-2 text-xs">Test mode: no real charge.</p>}
        <button type="button" onClick={onCancel} className="mt-5 text-xs underline underline-offset-4 opacity-80" data-testid="button-cancel-order">Choose a different gift</button>
      </aside>
    </div>
  </div>;
}

/* ================= My gift orders ================= */

export function GiftOrdersPage() {
  useSeo('My gift orders', 'Your harvest gift orders, payments and printed certificates.');
  const q = useListGiftOrders({ query: { queryKey: getListGiftOrdersQueryKey() } });
  return <Section className="pt-8 md:pt-12">
    <p className="eyebrow text-gift">Gift orders</p>
    <div className="mt-2 flex flex-wrap items-end justify-between gap-4"><h1 className="text-4xl font-light text-emerald md:text-5xl" data-testid="text-page-title">Your harvest gifts</h1><Link href="/gift" className={giftBtn} data-testid="link-new-gift">New gift order</Link></div>
    <div className="mt-8">
      {q.isLoading ? <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
        : q.isError || !q.data ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        : q.data.length === 0 ? <EmptyState icon={<Gift className="h-6 w-6" />} title="No gift orders yet." body="Choose a published harvest gift to order certificates for one person, a celebration or a team."><Link href="/gift" className={giftBtn}>Browse gifts</Link></EmptyState>
        : <ul className="space-y-3">{q.data.map(o => {
            const claimed = o.certificates.filter(c => c.status === 'claimed').length;
            return <li key={o.id}><Link href={`/gift-orders/${o.id}`} className="group grid gap-3 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-gilt md:grid-cols-[1fr_auto_auto] md:items-center" data-testid={`link-gift-order-${o.id}`}>
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><StatusPill status={o.status} />{o.testOnly && <span className="font-mono text-[10px] uppercase text-harvest">Test</span>}<ModeChip mode={o.allocationMode} /></div>
                <p className="mt-2 truncate font-display text-xl text-emerald">{o.title}</p><p className="text-sm text-muted-foreground">{o.occasion} · {formatDate(o.createdAt)}</p></div>
              <p className="font-mono text-sm text-muted-foreground">{claimed}/{o.quantity} claimed</p>
              <p className="flex items-center gap-2 font-semibold text-emerald">{formatPaise(o.totalPaise)}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></p>
            </Link></li>;
          })}</ul>}
    </div>
  </Section>;
}

/* ================= Order detail: payment, recovery, printing, tracking ================= */

function useCountdown(to: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, new Date(to).getTime() - now);
  return { ms, label: `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` };
}

export function GiftOrderPage() {
  const { id = '' } = useParams<{ id: string }>();
  useSeo('Gift order', 'Payment, printing and redemption tracking for your harvest gift.');
  const q = useGetGiftOrder(id, { query: { enabled: !!id, queryKey: getGetGiftOrderQueryKey(id), refetchInterval: (query) => PENDING.includes(query.state.data?.status ?? '') || query.state.data?.status === 'payment-review' ? 8000 : 60000 } });
  if (q.isLoading) return <Section><Skeleton className="h-10 w-1/2" /><Skeleton className="mt-6 h-96 rounded-2xl" /></Section>;
  if (q.isError || !q.data) return <Section>{errorStatus(q.error) === 404
    ? <EmptyState icon={<FileText className="h-6 w-6" />} title="Gift order not found." body="It may belong to a different account."><Link href="/gift-orders" className={giftBtn}>My gift orders</Link></EmptyState>
    : <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}</Section>;
  return <GiftOrderView order={q.data} refetch={() => q.refetch()} refetching={q.isFetching} />;
}

function GiftOrderView({ order, refetch, refetching }: { order: GiftOrder; refetch: () => void; refetching: boolean }) {
  const qc = useQueryClient();
  const start = useStartGiftPayment(), verify = useVerifyGiftPayment();
  const [notice, setNotice] = useState(''), [loading, setLoading] = useState(false), [verifyFailed, setVerifyFailed] = useState(false);
  const { ms, label } = useCountdown(order.expiresAt);
  const verifyRef = useRef(verify.mutate); verifyRef.current = verify.mutate;
  const lock = useRef(false);
  const held = PENDING.includes(order.status) && ms > 0;

  useEffect(() => {
    if (order.status !== 'active') return;
    trackEventOncePerSession(
      `gift:${order.testOnly ? 'test' : 'live'}:${order.id}`,
      order.testOnly ? 'gift_test_payment_verified' : 'gift_order_activated',
      { payment_mode: order.testOnly ? 'test' : 'live', quantity: order.quantity },
    );
  }, [order.id, order.quantity, order.status, order.testOnly]);

  const settle = useMemo(() => (o: GiftOrder) => {
    qc.setQueryData(getGetGiftOrderQueryKey(o.id), o);
    void qc.invalidateQueries({ queryKey: getListGiftOrdersQueryKey() });
    if (o.status === 'active') void qc.invalidateQueries({ queryKey: getGetGiftCatalogueQueryKey() });
  }, [qc]);

  async function pay() {
    if (lock.current || !held || order.status === 'creating-payment' || verify.isPending || verifyFailed) return;
    lock.current = true; setNotice(''); setLoading(true);
    try {
      const session = await start.mutateAsync({ id: order.id });
      if (order.testOnly && !session.keyId.startsWith('rzp_test_')) throw new Error('Live payment keys cannot be used for a test gift order.');
      settle(session.order);
      await loadRazorpay();
      const Rz = window.Razorpay!;
      const rz = new Rz({
        key: session.keyId, order_id: session.providerOrderId, amount: session.amount, currency: session.currency, name: 'Pick My Tree',
        description: `${order.testOnly ? 'Test · ' : ''}${order.quantity} harvest gift${order.quantity === 1 ? '' : 's'} · ${order.title}`, prefill: { name: session.name, contact: session.contact }, theme: { color: '#0e3d2c' },
        handler: (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
          setNotice('Confirming your payment with our server. Do not pay again.');
          verifyRef.current({ id: order.id, data: { paymentId: r.razorpay_payment_id, providerOrderId: r.razorpay_order_id, signature: r.razorpay_signature } }, {
            onSuccess: (o) => { lock.current = false; settle(o); setNotice(o.status === 'active' ? '' : o.status === 'payment-review' ? '' : 'Payment received. Waiting for final confirmation; this page refreshes automatically.'); },
            onError: () => { lock.current = false; setVerifyFailed(true); setNotice('We could not confirm the payment with our server. Check status instead of paying again.'); },
          });
        },
        modal: { ondismiss: () => { lock.current = false; setNotice(n => n || 'Payment window closed. Your order is still held; you can pay before it expires.'); } },
      });
      rz.on('payment.failed', (r) => setNotice(`Payment was not completed${r.error?.description ? `: ${r.error.description}` : ''}. Your order is still held.`));
      rz.open();
    } catch (e) { lock.current = false; setNotice(errorMessage(e)); } finally { setLoading(false); }
  }
  const payRef = useRef(pay); payRef.current = pay;
  const auto = useRef(false);
  useEffect(() => {
    if (auto.current || !held || order.status === 'creating-payment') return;
    if (!consumeAdoptionPayment(order.id)) return;
    auto.current = true; void payRef.current();
  }, [order.id, order.status, held]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const x of order.certificates) c[x.status] = (c[x.status] ?? 0) + 1;
    return c;
  }, [order.certificates]);

  return <Section className="pt-6 md:pt-8">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link href="/gift-orders" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-emerald" data-testid="link-back-orders"><ArrowLeft className="h-4 w-4" />Gift orders</Link>
      <button type="button" onClick={refetch} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="button-refresh-order"><RefreshCw className={cn('h-3.5 w-3.5', refetching && 'animate-spin')} />Refresh status</button>
    </div>
    {order.testOnly && <div className="mt-5"><TestBanner>Test gift order. No real money is collected and claims made from these certificates do not create real harvest entitlements.</TestBanner></div>}

    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="gift-paper gift-frame rounded-[1.6rem] p-6 md:p-8">
        <div className="flex flex-wrap items-center gap-2"><StatusPill status={order.status} /><ModeChip mode={order.allocationMode} /></div>
        <h1 className="mt-4 text-4xl font-light text-emerald" data-testid="text-order-title">{order.title}</h1>
        <p className="mt-1 font-display italic text-muted-foreground">{order.occasion}{order.message ? ` · “${order.message}”` : ''}</p>
        <GiltRule className="my-6" />
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          <Fact k="Scheme" v={`${order.schemeName} · v${order.agreement.version}`} /><Fact k="Benefit per gift" v={order.benefit} /><Fact k="Gifts" v={order.quantity} />
          {order.groupTreeCode && <Fact k="Shared group tree" v={order.groupTreeCode} mono />}
          <Fact k="Paid" v={order.paidAt ? formatDate(order.paidAt) : 'Not yet'} /><Fact k="Term ends" v={order.endsAt ? formatDate(order.endsAt) : `${order.agreement.durationMonths} months after payment`} />
          <Fact k="Recipients redeem by" v={order.redeemUntil ? formatDate(order.redeemUntil) : 'Set when payment is confirmed'} /><Fact k="Reference" v={order.id} mono />
        </dl>
        <details className="mt-6 border-t border-gilt/30 pt-4"><summary className="cursor-pointer text-sm font-semibold text-emerald">Accepted agreement {order.agreement.agreementVersion}: terms, risks, exclusions</summary><div className="mt-3"><AgreementText offer={order.agreement} /></div></details>
      </div>

      <aside className="space-y-4 rounded-[1.6rem] bg-emerald p-6 text-ivory" aria-live="polite">
        <dl className="space-y-2 text-sm">
          {order.discountBps > 0 && <div className="flex justify-between"><dt className="opacity-80">Base fee × {order.quantity}</dt><dd>{formatPaise(order.baseUnitFeePaise * order.quantity)}</dd></div>}
          {order.discountBps > 0 && <div className="flex justify-between text-harvest"><dt>Quantity discount ({(order.discountBps / 100).toFixed(2)}%)</dt><dd>−{formatPaise((order.baseUnitFeePaise - order.unitFeePaise) * order.quantity)}</dd></div>}
          <div className="flex justify-between"><dt className="opacity-80">{formatPaise(order.unitFeePaise)} fee × {order.quantity}</dt><dd>{formatPaise(order.unitFeePaise * order.quantity)}</dd></div>
          <div className="flex justify-between"><dt className="opacity-80">{formatPaise(order.unitTaxPaise)} tax × {order.quantity}</dt><dd>{formatPaise(order.unitTaxPaise * order.quantity)}</dd></div>
          <div className="flex justify-between border-t border-ivory/20 pt-3 text-lg font-semibold"><dt>Total</dt><dd data-testid="text-order-total">{formatPaise(order.totalPaise)}</dd></div>
        </dl>
        {order.status === 'active' ? <p className="flex items-center gap-2 rounded-xl bg-ivory/10 p-3 text-sm" data-testid="text-paid"><CheckCircle2 className="h-4 w-4 text-harvest" />{order.testOnly ? 'Test payment confirmed.' : 'Payment confirmed by our server.'}</p>
          : order.status === 'payment-review' ? <div className="rounded-xl bg-ivory p-4 text-sm text-emerald" data-testid="panel-payment-review"><p className="font-semibold">Payment under review</p><p className="mt-1">Money may have reached us. Do not pay again: we are reconciling it with the payment provider. Quote <span className="font-mono">{order.id}</span> if you contact support.</p><Link href="/portal/support" className="mt-3 inline-block font-semibold underline">Contact support</Link></div>
          : order.status === 'revoked' ? <div className="rounded-xl bg-ivory/10 p-4 text-sm" data-testid="panel-revoked"><p className="font-semibold">Order revoked</p><p className="mt-1 text-ivory/75">These certificates can no longer be claimed. Contact support about any refund.</p><Link href="/portal/support" className="mt-2 inline-block font-semibold underline">Contact support</Link></div>
          : !held ? <div className="space-y-3" data-testid="panel-expired"><p className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4" />Order expired</p><p className="text-sm text-ivory/75">This hold ended without a confirmed payment. Nothing was charged for it.</p><Link href="/gift" className="flex w-full justify-center rounded-full bg-harvest px-5 py-3 font-semibold text-ivory">Start a new order</Link></div>
          : <>
            <p className="flex items-center gap-2 text-sm"><Clock className="h-4 w-4" />Held for <span className="font-mono text-lg" data-testid="text-countdown">{label}</span></p>
            {verifyFailed ? <button type="button" onClick={() => { setVerifyFailed(false); setNotice(''); refetch(); }} className="flex w-full items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 font-semibold text-ivory" data-testid="button-check-status"><RefreshCw className="h-4 w-4" />Check payment status</button>
              : <button type="button" onClick={pay} disabled={loading || verify.isPending || order.status === 'creating-payment'} className="flex w-full items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 font-semibold text-ivory disabled:opacity-50" data-testid="button-pay">{(loading || verify.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}{verify.isPending ? 'Confirming payment' : order.status === 'payment-pending' ? 'Retry payment' : `Pay ${formatPaise(order.totalPaise)}`}</button>}
            {order.status === 'payment-pending' && !notice && <p className="text-xs text-ivory/75">If you already paid, it will be confirmed here automatically. Refresh status before paying again.</p>}
          </>}
        {notice && <p role="status" className="rounded-xl bg-ivory/10 p-3 text-sm" data-testid="text-payment-notice">{notice}</p>}
      </aside>
    </div>

    {order.status === 'active' && <RecipientNamesEditor order={order} />}
    {order.status === 'active' && <PrintBatches order={order} />}

    {order.certificates.length > 0 && <div className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="eyebrow text-gift">Redemption tracking</p><h2 className="mt-1 text-3xl font-light text-emerald">Certificates</h2></div>
        <div className="flex flex-wrap gap-2">{Object.entries(counts).map(([s, n]) => <span key={s} className="rounded-full bg-card px-3 py-1 text-xs" data-testid={`count-${s}`}><span className="font-mono font-semibold">{n}</span> {s.replace('-', ' ')}</span>)}</div></div>
      <p className="mt-2 text-sm text-muted-foreground">Names you add for printing are shown here. Recipients’ phone numbers and claim details stay private.</p>
      <div className="mt-5 overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm"><thead className="bg-muted/60 text-left"><tr><th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">#</th><th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Number</th><th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Recipient label</th><th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Status</th><th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Claimed</th></tr></thead>
          <tbody>{[...order.certificates].sort((a, b) => a.sequence - b.sequence).map(c => <tr key={c.id} className="border-t border-border" data-testid={`row-cert-${c.sequence}`}><td className="px-4 py-2.5 font-mono">{c.sequence}</td><td className="px-4 py-2.5 font-mono text-xs break-all">{c.number}</td><td className="px-4 py-2.5">{c.recipientName || '—'}</td><td className="px-4 py-2.5"><StatusPill status={c.status} /></td><td className="px-4 py-2.5 text-muted-foreground">{c.claimedAt ? formatDate(c.claimedAt) : '—'}</td></tr>)}</tbody></table>
      </div>
    </div>}
  </Section>;
}

function RecipientNamesEditor({ order }: { order: GiftOrder }) {
  const qc = useQueryClient();
  const save = useUpdateGiftRecipients();
  const csvInput = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState(() => [...order.certificates].sort((a, b) => a.sequence - b.sequence)
    .map(certificate => certificate.recipientName).join('\n'));
  const [message, setMessage] = useState('');
  const lines = names.split(/\r?\n/);
  const tooLong = lines.slice(0, order.quantity).some(name => name.trim().length > 100);
  const tooMany = lines.length > order.quantity;
  const recipients = lines.slice(0, order.quantity).map((recipientName, index) => ({ sequence: index + 1, recipientName: recipientName.trim() }))
    .filter(item => item.recipientName.length > 0);

  return <section className="mt-8 rounded-2xl border border-border bg-card p-5 md:p-7" data-testid="panel-recipient-names">
    <p className="eyebrow text-gift">Bulk certificate list</p>
    <h2 className="mt-1 text-2xl font-light text-emerald">Add recipient names</h2>
    <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
      Use one name per line in certificate order, starting at 1, or import a CSV with name or sequence,name columns. These names are printed on the matching certificate. Leave a line blank to keep its current name. Do not enter phone numbers or email addresses.
    </p>
    <input ref={csvInput} type="file" accept=".csv,text/csv" className="sr-only" data-testid="input-recipient-csv"
      onChange={async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
          const imported = parseGiftRecipientCsv(await file.text(), order.quantity);
          const updatedNames = names.split(/\r?\n/);
          for (const item of imported) updatedNames[item.sequence - 1] = item.recipientName;
          setNames(updatedNames.slice(0, order.quantity).join('\n'));
          setMessage(`Loaded ${imported.length} recipient names. Review the list before saving.`);
        } catch (error) {
          setMessage(errorMessage(error));
        } finally {
          event.target.value = '';
        }
      }} />
    <button type="button" onClick={() => csvInput.current?.click()} className={`${giftBtn2} mt-4`} data-testid="button-import-recipient-csv">Import names from CSV</button>
    <label className="mt-4 block text-sm font-semibold">Recipient names
      <textarea value={names} onChange={event => { setNames(event.target.value); setMessage(''); }} rows={Math.min(Math.max(order.quantity, 4), 12)}
        maxLength={order.quantity * 102} className={`${giftInput} mt-2 resize-y font-mono text-sm`}
        aria-describedby="recipient-name-help" data-testid="textarea-recipient-names" />
    </label>
    <p id="recipient-name-help" className="mt-1 text-xs text-muted-foreground">{order.quantity} certificates · each name up to 100 characters · claimed names cannot be changed</p>
    {(tooLong || tooMany) && <p role="alert" className="mt-2 text-sm text-destructive">{tooMany ? `Enter no more than ${order.quantity} lines.` : 'Each recipient name must be 100 characters or fewer.'}</p>}
    {message && <p role={save.isError ? 'alert' : 'status'} className={`mt-2 text-sm ${save.isError ? 'text-destructive' : 'text-emerald'}`}>{message}</p>}
    <button type="button" disabled={save.isPending || tooLong || tooMany || recipients.length === 0}
      onClick={() => {
        setMessage('');
        save.mutate({ id: order.id, data: { recipients } }, {
          onSuccess: updated => {
            qc.setQueryData(getGetGiftOrderQueryKey(order.id), updated);
            setNames([...updated.certificates].sort((a, b) => a.sequence - b.sequence).map(certificate => certificate.recipientName).join('\n'));
            setMessage('Recipient names saved. Download the certificates again to print the updated names.');
          },
          onError: error => setMessage(errorMessage(error)),
        });
      }}
      className={`${giftBtn} mt-4 disabled:opacity-50`} data-testid="button-save-recipient-names">
      {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save names
    </button>
  </section>;
}

function PrintBatches({ order }: { order: GiftOrder }) {
  const list = useMemo(() => batches(order.quantity), [order.quantity]);
  const [printed, setPrinted] = useState<number[]>(() => loadPrinted(order.id));
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const done = list.filter(b => printed.includes(b.from)).length;

  async function download(from: number, count: number) {
    if (lock.current) return;
    lock.current = true; setBusy(from); setError('');
    try {
      const blob = await downloadGiftBatch(order.id, { from, count }, { responseType: 'blob' });
      savePdf(blob, `harvest-gifts-${order.id.slice(0, 8)}-${from}-${from + count - 1}.pdf`);
      setPrinted(p => { const n = p.includes(from) ? p : [...p, from]; savePrinted(order.id, n); return n; });
    } catch (e) {
      setError(`Certificates ${from}–${from + count - 1} could not be downloaded. Your payment is safe and confirmed. ${errorMessage(e)}`);
    } finally { lock.current = false; setBusy(null); }
  }

  return <div className="mt-10 rounded-[1.6rem] border border-gilt/40 bg-card p-6 md:p-8" data-testid="panel-print">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="eyebrow text-gift">Print certificates</p><h2 className="mt-1 text-3xl font-light text-emerald">{order.quantity === 1 ? 'Download your certificate' : 'Download in batches of 25'}</h2><p className="mt-1 text-sm text-muted-foreground">Each PDF page is one numbered certificate with its own redemption QR. Keep codes private until handed to recipients.</p></div>
      <p className="font-mono text-sm text-emerald" data-testid="text-print-progress">{done}/{list.length} batches saved</p>
    </div>
    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full origin-left rounded-full bg-gift transition-transform duration-700" style={{ transform: `scaleX(${list.length ? done / list.length : 0})` }} /></div>
    <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{list.map(b => {
      const isDone = printed.includes(b.from);
      return <li key={b.from}><button type="button" onClick={() => download(b.from, b.count)} disabled={busy !== null} className={cn('flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors disabled:opacity-60', isDone ? 'border-leaf/40 bg-leaf/8 text-emerald' : 'border-border hover:border-gift')} data-testid={`button-print-batch-${b.from}`}>
        <span><span className="block font-semibold">Certificates {b.from}–{b.from + b.count - 1}</span><span className="text-xs text-muted-foreground">{isDone ? 'Saved · download again' : `${b.count} pages`}</span></span>
        {busy === b.from ? <Loader2 className="h-4 w-4 animate-spin" /> : isDone ? <CheckCircle2 className="h-4 w-4 text-leaf" /> : <Download className="h-4 w-4" />}
      </button></li>;
    })}</ul>
    {error && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" data-testid="text-print-error">{error}</p>}
    <p className="mt-5 flex items-center gap-2 text-xs text-muted-foreground"><Printer className="h-3.5 w-3.5" />Print at 100% scale on A4 landscape for the QR to scan reliably. <ShieldCheck className="ml-2 h-3.5 w-3.5" />Each code can be claimed once.</p>
  </div>;
}
