import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Clock, FileText, Loader2, Printer, RefreshCw, TreeDeciduous } from 'lucide-react';
import {
  getGetAdoptionCheckoutQueryKey, getGetAdoptionOrderQueryKey, getGetCustomerDashboardQueryKey, getGetPublicTreeQueryKey, getListPublicPlansQueryKey,
  useGetAdoptionCheckout, useGetAdoptionOrder, useGetPublicTree, useListPublicPlans, useStartAdoptionPayment, useVerifyAdoptionPayment,
  type AdoptionOrder,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, Section } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage, errorStatus, formatDate, formatPaise, useSeo } from '@/lib/brand';
import { invalidateCatalogue } from '@/lib/manage';
import { consumeAdoptionPayment } from '@/lib/adoption-flow';
import { cn } from '@/lib/utils';
import { GuidedCheckout } from '@/components/adoption/guided-checkout';
import { AgreementText } from '@/components/adoption/agreement';
import { FULFIL } from '@/components/adoption/plan-model';

const btn = 'inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-6 py-3 text-sm font-semibold text-ivory transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45';
const btn2 = 'inline-flex items-center justify-center gap-2 rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald';
const live = { staleTime: 15000, refetchInterval: 30000 };

function PaymentModeNote({ mode }: { mode: string }) {
  if (mode !== 'test') return null;
  return <p className="rounded-xl border border-harvest/40 bg-harvest/10 p-3 text-xs text-soil" data-testid="text-nonlive">Non-live payment environment. Payments here are not real and no money is collected.</p>;
}
function Row({ k, v }: { k: string; v: string }) { return <div className="flex justify-between gap-4"><dt className="opacity-80">{k}</dt><dd>{v}</dd></div>; }

/* ---------------- Checkout ---------------- */

export function CheckoutPage() {
  const { treeId = '' } = useParams<{ treeId: string }>();
  const preferred = new URLSearchParams(useSearch()).get('offer');
  const q = useGetAdoptionCheckout(treeId, { query: { enabled: !!treeId, queryKey: getGetAdoptionCheckoutQueryKey(treeId), ...live } });
  const pub = useGetPublicTree(treeId, { query: { enabled: !!treeId, queryKey: getGetPublicTreeQueryKey(treeId), ...live } });
  const plans = useListPublicPlans({ query: { queryKey: getListPublicPlansQueryKey(), ...live } });
  useSeo('Adopt your tree', 'Choose a harvest plan, your harvest method, then review and pay.');
  if (q.isLoading || plans.isLoading) return <Section className="pt-6 md:pt-6"><Skeleton className="h-6 w-40" /><Skeleton className="mt-6 h-8 w-full rounded-full" /><div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]"><div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-96 rounded-[1.6rem]" /><Skeleton className="h-96 rounded-[1.6rem]" /></div><Skeleton className="h-72 rounded-[1.6rem]" /></div></Section>;
  if (q.isError || !q.data) return <Section>{errorStatus(q.error) === 404
    ? <EmptyState icon={<TreeDeciduous className="h-6 w-6" />} title="This tree is not currently available." body="Explore another tree in the catalogue, or contact us with its tree code."><Link href="/adopt" className={btn}>Back to catalogue</Link><Link href="/contact" className={btn2}>Contact us</Link></EmptyState>
    : <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}</Section>;
  return <Section className="pb-14 pt-6 md:pt-6">
    <GuidedCheckout key={treeId} data={q.data} plans={plans.data ?? []} schemes={pub.data?.schemes ?? []} preferred={preferred} plansFailed={plans.isError} retryPlans={() => { void plans.refetch(); void pub.refetch(); }} />
  </Section>;
}

/* ---------------- Order ---------------- */

type RazorpayResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void };
declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => RazorpayInstance } }
let scriptPromise: Promise<void> | null = null;
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (!scriptPromise) scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.async = true;
    s.onload = () => window.Razorpay ? resolve() : reject(new Error('Payment window did not initialise.'));
    s.onerror = () => { scriptPromise = null; s.remove(); reject(new Error('Could not load the payment window. Check your connection and try again.')); };
    document.body.appendChild(s);
  });
  return scriptPromise;
}

const PENDING = ['reserved', 'creating-payment', 'payment-pending'];

export function AdoptionOrderPage() {
  const { id = '' } = useParams<{ id: string }>();
  useSeo('Your adoption', 'Reservation, payment and agreement.');
  const q = useGetAdoptionOrder(id, { query: { enabled: !!id, queryKey: getGetAdoptionOrderQueryKey(id), refetchInterval: (query) => PENDING.includes(query.state.data?.status ?? '') ? 8000 : false } });
  if (q.isLoading) return <Section><Skeleton className="h-10 w-1/2" /><Skeleton className="mt-6 h-80 rounded-2xl" /></Section>;
  if (q.isError || !q.data) return <Section>{errorStatus(q.error) === 404
    ? <EmptyState icon={<FileText className="h-6 w-6" />} title="Reservation not found." body="It may belong to a different account."><Link href="/portal/adoptions" className={btn}>My adoptions</Link></EmptyState>
    : <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}</Section>;
  return <OrderView order={q.data} refetch={() => q.refetch()} refetching={q.isFetching} />;
}

function useCountdown(to: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, new Date(to).getTime() - now);
  return { ms, label: `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` };
}

function OrderView({ order, refetch, refetching }: { order: AdoptionOrder; refetch: () => void; refetching: boolean }) {
  const qc = useQueryClient();
  const start = useStartAdoptionPayment(), verify = useVerifyAdoptionPayment();
  const [notice, setNotice] = useState(''), [loading, setLoading] = useState(false), [verifyFailed, setVerifyFailed] = useState(false);
  const { ms, label } = useCountdown(order.expiresAt);
  const verifyRef = useRef(verify.mutate); verifyRef.current = verify.mutate;
  const paymentWindowLock = useRef(false);
  const held = PENDING.includes(order.status) && ms > 0;

  const settle = useMemo(() => (o: AdoptionOrder) => {
    qc.setQueryData(getGetAdoptionOrderQueryKey(o.id), o);
    if (o.status === 'active') {
      void qc.invalidateQueries({ queryKey: getGetCustomerDashboardQueryKey() });
      void qc.invalidateQueries({ queryKey: getGetAdoptionCheckoutQueryKey(o.treeId) });
      void invalidateCatalogue(qc);
    }
  }, [qc]);

  async function pay() {
    if (paymentWindowLock.current || !held || order.status === 'creating-payment' || verify.isPending || verifyFailed) return;
    paymentWindowLock.current = true;
    setNotice(''); setVerifyFailed(false); setLoading(true);
    try {
      const session = await start.mutateAsync({ orderId: order.id });
      settle(session.order);
      await loadRazorpay();
      const Rz = window.Razorpay!;
      const rz = new Rz({
        key: session.keyId, order_id: session.providerOrderId, amount: session.amount, currency: session.currency, name: 'Pick My Tree',
        description: `${order.treeCode} · ${order.schemeName}`, prefill: { name: session.name, contact: session.contact }, theme: { color: '#0e3d2c' },
        handler: (r: RazorpayResponse) => {
          setNotice('Confirming your payment with our server. Do not pay again.');
          verifyRef.current({ orderId: order.id, data: { paymentId: r.razorpay_payment_id, providerOrderId: r.razorpay_order_id, signature: r.razorpay_signature } }, {
            onSuccess: (o) => { paymentWindowLock.current = false; settle(o); setNotice(o.status === 'active' ? '' : o.message); },
            onError: () => { paymentWindowLock.current = false; setVerifyFailed(true); setNotice('We could not reach our server to confirm the payment. Check status instead of paying again.'); },
          });
        },
        modal: { ondismiss: () => { paymentWindowLock.current = false; setNotice((n) => n || 'Payment window closed. Your reservation is still held; you can try again before it expires.'); } },
      });
      rz.on('payment.failed', (r) => setNotice(`Payment was not completed${r.error?.description ? `: ${r.error.description}` : ''}. Your reservation is still held.`));
      rz.open();
    } catch (e) {
      paymentWindowLock.current = false;
      setNotice(errorMessage(e));
    } finally { setLoading(false); }
  }

  // One-use intent from the explicit final Pay action: open payment once, never from URL or reload.
  const payRef = useRef(pay); payRef.current = pay;
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !held || order.status === 'creating-payment') return;
    if (!consumeAdoptionPayment(order.id)) return;
    autoOpened.current = true;
    void payRef.current();
  }, [order.id, order.status, held]);

  const header = <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
    <Link href={`/adopt/${order.treeId}`} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-emerald"><ArrowLeft className="h-4 w-4" />{order.treeName}</Link>
    <button type="button" onClick={refetch} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="button-refresh-order"><RefreshCw className={cn('h-3.5 w-3.5', refetching && 'animate-spin')} />Refresh status</button>
  </div>;
  const totals = <dl className="space-y-2 text-sm">
    <Row k="Adoption fee" v={formatPaise(order.feePaise)} /><Row k="Tax" v={formatPaise(order.taxPaise)} />{order.deliveryFeePaise > 0 && <Row k="Delivery, tax inclusive" v={formatPaise(order.deliveryFeePaise)} />}
    <div className="flex justify-between border-t border-current/20 pt-3 text-lg font-semibold"><dt>Total</dt><dd data-testid="text-order-total">{formatPaise(order.totalPaise)}</dd></div>
  </dl>;
  const facts = <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
    {[['Tree', `${order.treeName} (${order.treeCode})`], ['Scheme', `${order.schemeName} · v${order.schemeVersion}`], ['Harvest', FULFIL[order.fulfilment] ?? order.fulfilment], ['Reference', order.id], ['Reserved', formatDate(order.createdAt)], ...(order.paymentId ? [['Payment ID', order.paymentId]] : [])].map(([k, v]) =>
      <div key={k} className="min-w-0"><dt className="eyebrow text-[10px] text-muted-foreground">{k}</dt><dd className="mt-1 break-all font-medium">{v}</dd></div>)}
  </dl>;

  if (order.status === 'active') return <Section className="pt-6 md:pt-6">{header}
    <div className="mt-6 rounded-2xl border border-leaf/40 bg-card p-6 md:p-8" data-testid="panel-receipt">
      <p className="flex items-center gap-2 font-semibold text-leaf"><CheckCircle2 className="h-5 w-5" />Adoption active</p>
      <h1 className="mt-2 text-3xl font-light text-emerald">Receipt</h1>
      <p className="mt-1 text-sm text-muted-foreground">Activated {formatDate(order.activatedAt)}{order.endsAt ? ` · runs until ${formatDate(order.endsAt)}` : ''}</p>
      <div className="mt-6">{facts}</div>
      <div className="mt-6 max-w-sm">{totals}</div>
      {order.paymentMode === 'test' && <div className="mt-4"><PaymentModeNote mode="test" /></div>}
      <h2 className="mt-8 text-xl text-emerald">Accepted agreement {order.agreement.agreementVersion}</h2>
      <div className="mt-3"><AgreementText offer={order.agreement} /></div>
      <div className="mt-6 flex flex-wrap gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className={btn} data-testid="button-print-receipt"><Printer className="h-4 w-4" />Print receipt</button>
        <Link href={`/adopt/${order.treeId}`} className={btn2}>View tree</Link><Link href="/portal/trees" className={btn2}>My trees</Link>
      </div>
    </div>
  </Section>;

  return <Section className="pt-6 md:pt-6">{header}
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5 rounded-2xl border border-border bg-card p-6">
        <div><p className="eyebrow text-muted-foreground">Reservation</p><h1 className="mt-1 text-3xl font-light text-emerald">{order.treeName}</h1></div>
        {facts}
        {order.message && <p className="text-sm text-foreground/80" data-testid="text-order-message">{order.message}</p>}
        <details className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Accepted agreement {order.agreement.agreementVersion}</summary><div className="mt-3"><AgreementText offer={order.agreement} /></div></details>
      </div>
      <aside className="space-y-4 rounded-2xl bg-emerald p-6 text-ivory">
        {totals}
        <PaymentModeNote mode={order.paymentMode} />
        {order.status === 'payment-review' ? <div className="rounded-xl bg-ivory p-4 text-sm text-emerald" data-testid="panel-payment-review">
          <p className="font-semibold">Payment under review</p><p className="mt-1">Money may have reached us, but this adoption needs a manual check before it activates. It is not marked failed or unpaid. Quote reference <span className="font-mono">{order.id}</span>{order.paymentId ? ` and payment ${order.paymentId}` : ''} when contacting support.</p>
          <Link href="/portal/support" className="mt-3 inline-block font-semibold underline">Contact support</Link>
        </div> : order.status === 'expired' || !held ? <div className="space-y-3" data-testid="panel-expired">
          <p className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4" />Reservation expired</p><p className="text-sm text-ivory/75">This hold has ended and can no longer be paid. Start again from the tree if it is still available.</p>
          <Link href={`/adopt/${order.treeId}`} className="flex w-full items-center justify-center rounded-full bg-harvest px-5 py-3 font-semibold text-ivory">Back to {order.treeName}</Link>
        </div> : <>
          <p className="flex items-center gap-2 text-sm"><Clock className="h-4 w-4" />Held for <span className="font-mono text-lg" data-testid="text-countdown">{label}</span></p>
          {verifyFailed ? <button type="button" onClick={() => { setVerifyFailed(false); setNotice(''); refetch(); }} className="flex w-full items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 font-semibold text-ivory" data-testid="button-check-status"><RefreshCw className="h-4 w-4" />Check payment status</button>
            : <button type="button" onClick={pay} disabled={loading || verify.isPending || order.status === 'creating-payment'} className="flex w-full items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 font-semibold text-ivory disabled:opacity-50" data-testid="button-pay">
              {(loading || verify.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}{verify.isPending ? 'Confirming payment' : order.status === 'payment-pending' ? 'Retry payment' : `Pay ${formatPaise(order.totalPaise)}`}</button>}
          {order.status === 'payment-pending' && !notice && <p className="text-xs text-ivory/75">If you already completed payment, it will be confirmed here automatically. Check status before paying again.</p>}
        </>}
        {notice && <p role="status" className="rounded-xl bg-ivory/10 p-3 text-sm" data-testid="text-payment-notice">{notice}</p>}
      </aside>
    </div>
  </Section>;
}

