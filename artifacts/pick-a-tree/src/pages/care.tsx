import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, Bell, Check, Clock3, Gift, Home, Leaf, LifeBuoy, Loader2, Package, ShieldAlert, Sprout, TreeDeciduous, User, Wheat } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetMyCareQueryKey, useDeclineCareOffer, useGetMyCare, useStartCareCheckout, useVerifyCarePayment,
  type CareOffer, type CareOrder,
} from '@workspace/api-client-react';
import { AppHeading, AppShell, type NavItem } from '@/components/app-shell';
import { AvailabilityNote, EmptyState, ErrorState } from '@/components/site/bits';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatPaise, errorMessage, useSeo } from '@/lib/brand';
import { loadRazorpay } from '@/pages/checkout';
import { useToast } from '@/hooks/use-toast';
import { PublicLanguageArea, useSiteLanguage } from '@/components/site/language';
import { trackEvent, trackEventOncePerSession } from '@/lib/analytics';

type RzResult = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
const NAV: NavItem[] = [
  { href: '/portal', label: 'Overview', icon: Home },
  { href: '/portal/trees', label: 'My Trees', icon: TreeDeciduous },
  { href: '/portal/adoptions', label: 'Adoptions', icon: Sprout },
  { href: '/portal/harvest', label: 'Harvest', icon: Wheat },
  { href: '/portal/orders', label: 'Orders', icon: Package },
  { href: '/portal/gifts', label: 'Gifts', icon: Gift },
  { href: '/portal/care', label: 'Tree care', icon: Leaf },
  { href: '/portal/notifications', label: 'Notifications', icon: Bell },
  { href: '/portal/support', label: 'Support', icon: LifeBuoy },
  { href: '/portal/profile', label: 'Profile', icon: User },
];

function stateLabel(state: CareOrder['state']) {
  const labels: Record<CareOrder['state'], string> = {
    'creating-payment': 'Setting up payment',
    'payment-pending': 'Payment pending',
    'payment-review': 'Payment needs support',
    'test-payment-verified': 'Test payment verified · no service scheduled',
    'application-pending': 'Waiting for farm team',
    'in-progress': 'Care application in progress',
    'evidence-submitted': 'Application evidence under review',
    verified: 'Application verified',
    paused: 'Paused by farm team',
  };
  return labels[state];
}

function CareCard({ offer, onChanged, paymentsAvailable }: { offer: CareOffer; onChanged: () => void; paymentsAvailable: boolean }) {
  const { locale } = useSiteLanguage();
  const [accepted, setAccepted] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const checkout = useStartCareCheckout();
  const decline = useDeclineCareOffer();
  const verify = useVerifyCarePayment();
  const { toast } = useToast();
  const verifyRef = useMemo(() => ({ current: verify.mutate }), []);
  verifyRef.current = verify.mutate;

  async function pay() {
    if (!accepted || busy || checkout.isPending) return;
    setBusy(true); setNotice('');
    try {
      const session = await checkout.mutateAsync({
        recommendationId: offer.recommendationId,
        data: {
          requestId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
          recommendationVersion: offer.version, explicitConsent: true,
        },
      });
      trackEvent('care_checkout_started', { payment_mode: session.order.mode });
      if (session.order.mode === 'test' && !session.keyId.startsWith('rzp_test_')) {
        throw new Error('Live payment keys cannot be used for this test checkout.');
      }
      onChanged();
      await loadRazorpay();
      if (!window.Razorpay) throw new Error('The payment window did not initialise.');
      const rz = new window.Razorpay({
        key: session.keyId, order_id: session.providerOrderId, amount: session.amount,
        currency: session.currency, name: 'Pick My Tree',
        description: `Optional tree care · ${offer.treeTitle}`,
        prefill: { name: session.name, contact: session.contact },
        theme: { color: '#0e3d2c' },
        handler: (result: RzResult) => {
          setNotice('Confirming your care payment. Do not pay again.');
          verifyRef.current({ orderId: session.order.id, data: {
            providerOrderId: result.razorpay_order_id, paymentId: result.razorpay_payment_id, signature: result.razorpay_signature,
          } }, {
            onSuccess: (order) => {
              setNotice(order.state === 'payment-review' ? 'Payment needs a support review. Do not pay again.' : 'Payment verified. The farm team will schedule the care application.');
              if (order.state !== 'payment-review') {
                trackEventOncePerSession(
                  `care:${order.mode}:${order.id}`,
                  'care_payment_verified',
                  { payment_mode: order.mode, outcome: order.mode === 'test' ? 'test_verified' : 'verified' },
                );
              }
              onChanged();
            },
            onError: () => setNotice('We could not confirm the payment. Check your care order status before trying again.'),
          });
        },
        modal: { ondismiss: () => setNotice((n) => n || 'Payment window closed. Your care order remains available in Tree care.') },
      });
      rz.on('payment.failed', (r) => setNotice(`Payment was not completed${r.error?.description ? `: ${r.error.description}` : ''}.`));
      rz.open();
    } catch (error) { setNotice(errorMessage(error)); }
    finally { setBusy(false); }
  }

  function declineOffer() {
    decline.mutate({ recommendationId: offer.recommendationId, data: { requestId: crypto.randomUUID(), recommendationVersion: offer.version } }, {
      onSuccess: () => { toast({ title: 'Offer declined' }); onChanged(); },
      onError: (error) => setNotice(errorMessage(error)),
    });
  }

  return (
    <article className="overflow-hidden rounded-[1.6rem] border border-emerald/15 bg-card shadow-[0_16px_50px_-38px_hsl(var(--emerald)/0.55)]" data-testid={`care-offer-${offer.recommendationId}`}>
      <div className="border-b border-border bg-gradient-to-r from-sage/45 via-card to-[#f8f1e8]/80 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald/8 px-3 py-1 text-xs font-semibold text-emerald"><Leaf className="h-3.5 w-3.5" /><span>Optional care</span><span>· {offer.treeTitle}</span></p>
            <h2 className="mt-3 font-display text-2xl leading-tight text-emerald sm:text-3xl">{offer.product}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">{locale === 'ta' ? offer.purposeTa : offer.purpose}</p>
          </div>
          <div className="min-w-40 rounded-2xl border border-harvest/20 bg-card/90 px-4 py-3">
            <p className="eyebrow text-[10px] text-muted-foreground">Separate care fee</p>
            <p className="mt-1 font-display text-3xl leading-none text-soil">{formatPaise(offer.pricePaise)}</p>
            <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground"><Clock3 className="h-3 w-3" /><span>Offer until</span> {formatDate(offer.validUntil)}</p>
          </div>
        </div>
      </div>
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <div className="rounded-xl bg-secondary/35 p-4">
          <p className="eyebrow text-[10px] text-muted-foreground">Expert recommendation</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Dose & quantity</dt><dd className="mt-0.5 font-medium text-emerald">{offer.dose} · {offer.quantity} ({offer.quantityUnits} {offer.unit})</dd></div>
            <div><dt className="text-xs text-muted-foreground">Method</dt><dd className="mt-0.5">{locale === 'ta' ? offer.methodTa : offer.method}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Timing</dt><dd className="mt-0.5">{locale === 'ta' ? offer.timingTa : offer.timing}</dd></div>
          </dl>
        </div>
        <div className="rounded-xl border border-border p-4">
          <p className="eyebrow text-[10px] text-muted-foreground">Safety & service details</p>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed">{locale === 'ta' ? offer.safetyTa : offer.safety}</p>
          <p className="mt-3 whitespace-pre-line border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">{locale === 'ta' ? offer.customerTermsTa : offer.customerTerms}</p>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-harvest/25 bg-[#f8f1e8]/70 p-4 text-sm leading-relaxed sm:col-span-2">
          <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} className="mt-1 h-4 w-4 accent-emerald" data-testid={`checkbox-care-consent-${offer.recommendationId}`} />
          <span><strong className="text-emerald">I choose this optional care separately.</strong> <span>I understand this fee is not part of my tree adoption, I have reviewed the recommendation and terms, and there are no cancellations or refunds after purchase.</span></span>
        </label>
        {notice && <p role="status" className="rounded-xl bg-secondary/60 px-4 py-3 text-sm sm:col-span-2">{notice}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
          <button type="button" onClick={declineOffer} disabled={decline.isPending || busy} className="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary/60 disabled:opacity-50" data-testid={`button-decline-care-${offer.recommendationId}`}>Not now</button>
          <Button onClick={pay} disabled={!accepted || busy || checkout.isPending || !paymentsAvailable} className="min-h-12 rounded-full bg-emerald px-6 text-ivory hover:bg-emerald/90" data-testid={`button-pay-care-${offer.recommendationId}`}>
            {busy || checkout.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
            <span>Pay</span> {formatPaise(offer.pricePaise)} <span>separately</span> <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
    </article>
  );
}

export default function CarePage() {
  useSeo('Optional tree care', 'Review care recommendations, consent separately, and follow payment and application status.');
  const queryClient = useQueryClient();
  const query = useGetMyCare({ query: {
    queryKey: getGetMyCareQueryKey(), staleTime: 0, refetchOnMount: 'always',
    refetchInterval: (q) => q.state.data?.orders.some((o) => ['payment-pending', 'application-pending', 'in-progress', 'evidence-submitted'].includes(o.state)) ? 15000 : false,
  } });
  const refresh = () => { void queryClient.invalidateQueries({ queryKey: getGetMyCareQueryKey() }); };
  const orders = query.data?.orders ?? [];
  return (
    <PublicLanguageArea><AppShell nav={NAV} zone="Customer portal">
      <AppHeading eyebrow="Your tree" title="Optional tree care" />
      <p className="-mt-5 mb-7 max-w-2xl text-muted-foreground">Review expert care recommendations for your active adoptions. Each care fee is shown and paid separately from your adoption.</p>
      {query.isLoading ? <Skeleton className="h-80 rounded-2xl" />
        : query.isError ? <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
        : <>
          {query.data?.payment.mode === 'test' && <AvailabilityNote><strong>Test checkout only.</strong> No real money is collected and no care application is authorized as a live service.</AvailabilityNote>}
          {query.data && !query.data.payment.acceptingPayments && query.data.offers.length > 0 && <AvailabilityNote>Care payment is not enabled in this environment. You can review the offer, but checkout is unavailable.</AvailabilityNote>}
          {query.data?.offers.length ? <div className="space-y-5">{query.data.offers.map((offer) => <CareCard key={`${offer.recommendationId}-${offer.version}`} offer={offer} onChanged={refresh} paymentsAvailable={query.data!.payment.acceptingPayments} />)}</div>
            : <EmptyState icon={<Leaf className="h-6 w-6" />} title="No care offers right now." body="When an expert prepares a current recommendation for one of your active trees, it will appear here. Optional care is never added to your adoption fee.">
                <Link href="/portal/trees" className="rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald">View my trees</Link>
              </EmptyState>}
          <section className="mt-10">
            <h2 className="mb-4 font-display text-2xl text-emerald">Care order status</h2>
            {orders.length ? <div className="space-y-3">{orders.map((order) => (
              <article key={order.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4" data-testid={`care-order-${order.id}`}>
                <div><p className="font-semibold text-emerald">{order.treeTitle}</p><p className="mt-1 text-sm text-muted-foreground">{stateLabel(order.state)} · {formatPaise(order.amountPaise)} · {formatDate(order.createdAt)}</p>
                  {order.mode === 'test' && <p className="mt-1 text-xs text-harvest">Test payment · no real money collected</p>}
                  {order.state === 'payment-review' && <p className="mt-2 text-sm text-destructive">Do not pay again. Contact support with this care order.</p>}
                </div>
                <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${order.state === 'verified' ? 'bg-sage/60 text-emerald' : order.state === 'payment-review' ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-foreground'}`}>{stateLabel(order.state)}</span>
              </article>
            ))}</div> : <AvailabilityNote><ShieldAlert className="mr-2 inline h-4 w-4" />Care purchases are optional and separate. The customer-selected policy is no cancellations or refunds after purchase.</AvailabilityNote>}
          </section>
        </>}
    </AppShell></PublicLanguageArea>
  );
}
