import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Clock, FileText, Loader2, Printer, RefreshCw, TreeDeciduous } from 'lucide-react';
import {
  getGetAdoptionCheckoutQueryKey, getGetAdoptionOrderQueryKey, getGetCustomerDashboardQueryKey, getGetPublicTreeQueryKey, getListPublicPlansQueryKey,
  getListOwnAdoptionRefundRequestsQueryKey, useListOwnAdoptionRefundRequests, useRequestAdoptionRefund,
  useGetAdoptionCheckout, useGetAdoptionOrder, useGetPublicTree, useListPublicPlans, useStartAdoptionPayment, useVerifyAdoptionPayment,
  useGetRazorpayTestOrder, getGetRazorpayTestOrderQueryKey, useStartRazorpayTestPayment, useVerifyRazorpayTestPayment,
  type AdoptionOrder,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, Section } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage, errorStatus, formatDate, formatPaise, useSeo } from '@/lib/brand';
import { trackAgentAssistedAdoption, trackEventOncePerSession } from '@/lib/analytics';
import { invalidateCatalogue } from '@/lib/manage';
import { consumeAdoptionPayment } from '@/lib/adoption-flow';
import { cn } from '@/lib/utils';
import { GuidedCheckout } from '@/components/adoption/guided-checkout';
import { AgreementText } from '@/components/adoption/agreement';
import { CertificatePanel } from '@/components/adoption/certificate-panel';
import { FULFIL } from '@/components/adoption/plan-model';

const btn = 'inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-6 py-3 text-sm font-semibold text-ivory transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45';
const btn2 = 'inline-flex items-center justify-center gap-2 rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald';
const live = { staleTime: 15000, refetchInterval: 30000 };

function PaymentModeNote({ mode }: { mode: string }) {
  if (mode !== 'test') return null;
  return <p className="rounded-xl border border-harvest/40 bg-harvest/10 p-3 text-xs text-soil" data-testid="text-nonlive">Razorpay Test Mode. No real money is collected. Use Razorpay’s test payment methods only.</p>;
}
function Row({ k, v }: { k: string; v: string }) { return <div className="flex justify-between gap-4"><dt className="opacity-80">{k}</dt><dd>{v}</dd></div>; }

function RefundRequestPanel({ order }: { order: AdoptionOrder }) {
  const qc = useQueryClient();
  const enabled = order.paymentMode === 'live' && ['active', 'payment-review'].includes(order.status);
  const refunds = useListOwnAdoptionRefundRequests(order.id, {
    query: { enabled, queryKey: getListOwnAdoptionRefundRequestsQueryKey(order.id) },
  });
  const create = useRequestAdoptionRefund();
  const [amount, setAmount] = useState(''), [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');

  function amountPaise(value: string) {
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value.trim())) return null;
    const [whole, fraction = ''] = value.trim().split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const paise = amountPaise(amount);
    if (!paise || paise < 1 || paise > order.totalPaise) {
      setNotice(`Enter an amount from ₹0.01 up to ${formatPaise(order.totalPaise)}.`);
      return;
    }
    if (reason.trim().length < 10) { setNotice('Please explain the request in at least 10 characters.'); return; }
    setNotice('');
    try {
      await create.mutateAsync({
        orderId: order.id,
        data: { amountPaise: paise, idempotencyKey: crypto.randomUUID(), requestReason: reason.trim() },
      });
      setAmount(''); setReason('');
      setNotice('Request submitted. It is not an approval or a completed refund.');
      await qc.invalidateQueries({ queryKey: getListOwnAdoptionRefundRequestsQueryKey(order.id) });
    } catch (error) { setNotice(errorMessage(error)); }
  }

  if (!enabled) return null;
  return <section className="mt-8 border-t border-border pt-6" aria-labelledby="refund-title" data-testid="panel-refund-request">
    <h2 id="refund-title" className="text-xl text-emerald">Refund request</h2>
    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
      A request is reviewed against your saved agreement and payment. Submitting it does not approve or issue a refund.
    </p>
    {refunds.isLoading ? <p className="mt-4 text-sm text-muted-foreground">Loading refund status…</p>
      : refunds.isError ? <ErrorState message={errorMessage(refunds.error)} onRetry={() => refunds.refetch()} />
      : <div className="mt-4 space-y-3">
        {(refunds.data ?? []).map((item) => <article key={item.id} className="rounded-xl border border-border p-4" data-testid={`refund-${item.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="font-semibold text-emerald">{formatPaise(item.amountPaise)} · {item.status.replaceAll('-', ' ')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{item.message}</p></div>
            <time className="text-xs text-muted-foreground">{formatDate(item.requestedAt)}</time>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm">{item.requestReason}</p>
          {item.decisionReason && <p className="mt-2 text-sm text-muted-foreground">Review note: {item.decisionReason}</p>}
        </article>)}
      </div>}
    <form onSubmit={submit} className="mt-5 grid gap-3 rounded-xl bg-secondary/50 p-4 md:grid-cols-[180px_1fr_auto] md:items-end">
      <label className="grid gap-1.5 text-sm font-medium">Amount (₹)
        <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" autoComplete="off"
          placeholder="0.00" className="rounded-lg border border-border bg-background px-3 py-2.5" aria-label="Refund amount in rupees" />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">Reason
        <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000}
          placeholder="Tell us why you are requesting a refund" className="rounded-lg border border-border bg-background px-3 py-2.5" />
      </label>
      <button type="submit" disabled={create.isPending} className={btn2}>
        {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Submit request
      </button>
    </form>
    {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
  </section>;
}

/* ---------------- Checkout ---------------- */

export function CheckoutPage() {
  const { treeId = '' } = useParams<{ treeId: string }>();
  const search = new URLSearchParams(useSearch());
  const preferred = search.get('offer');
  const salesBookingToken = search.get('sales');
  const officeBookingToken = search.get('officeBooking') ?? search.get('officeBookingToken') ?? search.get('office');
  const officeCashPayment = officeBookingToken ? search.get('officePayment') === 'cash' : false;
  const q = useGetAdoptionCheckout(treeId, { query: { enabled: !!treeId, queryKey: getGetAdoptionCheckoutQueryKey(treeId), ...live } });
  const pub = useGetPublicTree(treeId, { query: { enabled: !!treeId, queryKey: getGetPublicTreeQueryKey(treeId), ...live } });
  const plans = useListPublicPlans({ query: { queryKey: getListPublicPlansQueryKey(), ...live } });
  useSeo('Adopt your tree', 'Choose a harvest plan, your harvest method, then review and pay.');
  if (q.isLoading || plans.isLoading) return <Section className="pt-6 md:pt-6"><Skeleton className="h-6 w-40" /><Skeleton className="mt-6 h-8 w-full rounded-full" /><div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]"><div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-96 rounded-[1.6rem]" /><Skeleton className="h-96 rounded-[1.6rem]" /></div><Skeleton className="h-72 rounded-[1.6rem]" /></div></Section>;
  if (q.isError || !q.data) return <Section>{errorStatus(q.error) === 404
    ? <EmptyState icon={<TreeDeciduous className="h-6 w-6" />} title="This tree is not currently available." body="Explore another tree in the catalogue, or contact us with its tree code."><Link href="/adopt" className={btn}>Back to catalogue</Link><Link href="/contact" className={btn2}>Contact us</Link></EmptyState>
    : <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}</Section>;
  return <Section className="pb-14 pt-6 md:pt-6">
      <GuidedCheckout key={treeId} data={q.data} plans={plans.data ?? []} schemes={pub.data?.schemes ?? []} preferred={preferred} salesBookingToken={salesBookingToken} officeBookingToken={officeBookingToken} officeCashPayment={officeCashPayment} plansFailed={plans.isError} retryPlans={() => { void plans.refetch(); void pub.refetch(); }} />
  </Section>;
}

/* ---------------- Order ---------------- */

type RazorpayResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void };
declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => RazorpayInstance } }
let scriptPromise: Promise<void> | null = null;
export function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (!scriptPromise) scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.async = true;
    const fail = (message: string) => { clearTimeout(timer); scriptPromise = null; s.remove(); reject(new Error(message)); };
    const timer = setTimeout(() => fail('The payment window took too long to load. Check your connection and try again.'), 20000);
    s.onload = () => { clearTimeout(timer); if (window.Razorpay) resolve(); else fail('Payment window did not initialise. Please try again.'); };
    s.onerror = () => fail('Could not load the payment window. Check your connection and try again.');
    document.body.appendChild(s);
  });
  return scriptPromise;
}

const PENDING = ['reserved', 'creating-payment', 'payment-pending'];

export function AdoptionOrderPage({ testOnly = false }: { testOnly?: boolean }) {
  const { id = '' } = useParams<{ id: string }>();
  useSeo(testOnly ? 'Your test payment' : 'Your adoption', testOnly ? 'Razorpay Test Mode checkout and confirmation. No real money is collected.' : 'Reservation, payment and agreement.');
  const adoption = useGetAdoptionOrder(id, { query: { enabled: !!id && !testOnly, queryKey: getGetAdoptionOrderQueryKey(id), refetchInterval: (query) => PENDING.includes(query.state.data?.status ?? '') ? 8000 : false } });
  const test = useGetRazorpayTestOrder(id, { query: { enabled: !!id && testOnly, queryKey: getGetRazorpayTestOrderQueryKey(id), refetchInterval: (query) => PENDING.includes(query.state.data?.status ?? '') ? 8000 : false } });
  const q = testOnly ? test : adoption;
  if (q.isLoading) return <Section><Skeleton className="h-10 w-1/2" /><Skeleton className="mt-6 h-80 rounded-2xl" /></Section>;
  if (q.isError || !q.data) return <Section>{errorStatus(q.error) === 404
    ? <EmptyState icon={<FileText className="h-6 w-6" />} title={testOnly ? 'Test payment not found.' : 'Reservation not found.'} body="It may belong to a different account."><Link href={testOnly ? '/adopt' : '/portal/adoptions'} className={btn}>{testOnly ? 'Explore trees' : 'My adoptions'}</Link></EmptyState>
    : <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}</Section>;
  return <OrderView order={q.data} testOnly={testOnly} refetch={() => q.refetch()} refetching={q.isFetching} />;
}

function useCountdown(to: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, new Date(to).getTime() - now);
  return { ms, label: `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` };
}

export function OrderView({ order, refetch, refetching, testOnly = false }: { order: AdoptionOrder; refetch: () => void; refetching: boolean; testOnly?: boolean }) {
  const qc = useQueryClient();
  const startAdoption = useStartAdoptionPayment(), verifyAdoption = useVerifyAdoptionPayment();
  const startTest = useStartRazorpayTestPayment(), verifyTest = useVerifyRazorpayTestPayment();
  const start = testOnly ? startTest : startAdoption, verify = testOnly ? verifyTest : verifyAdoption;
  const [notice, setNotice] = useState(''), [loading, setLoading] = useState(false), [verifyFailed, setVerifyFailed] = useState(false);
  const { ms, label } = useCountdown(order.expiresAt);
  const verifyRef = useRef(verify.mutate); verifyRef.current = verify.mutate;
  const paymentWindowLock = useRef(false);
  const held = PENDING.includes(order.status) && ms > 0;
  const cashDueAtOffice = !testOnly && order.paymentMethod === 'cash-pending';

  useEffect(() => {
    if (!testOnly && order.paymentMode === 'live' && order.status === 'active') {
      trackAgentAssistedAdoption(order.id);
    }
  }, [order.id, order.paymentMode, order.status, testOnly]);
  useEffect(() => {
    if (order.status !== 'active') return;
    trackEventOncePerSession(
      `adoption:${testOnly ? 'test' : 'live'}:${order.id}`,
      testOnly ? 'adoption_test_payment_verified' : 'adoption_activated',
      { payment_mode: testOnly ? 'test' : 'live', fulfilment: order.fulfilment },
    );
  }, [order.id, order.fulfilment, order.status, testOnly]);

  const settle = useMemo(() => (o: AdoptionOrder) => {
    qc.setQueryData(testOnly ? getGetRazorpayTestOrderQueryKey(o.id) : getGetAdoptionOrderQueryKey(o.id), o);
    if (o.status === 'active' && !testOnly) {
      void qc.invalidateQueries({ queryKey: getGetCustomerDashboardQueryKey() });
      void qc.invalidateQueries({ queryKey: getGetAdoptionCheckoutQueryKey(o.treeId) });
      void invalidateCatalogue(qc);
    }
  }, [qc, testOnly]);

  async function pay() {
    if (paymentWindowLock.current || !held || order.paymentMethod !== 'razorpay' || order.status === 'creating-payment' || verify.isPending || verifyFailed) return;
    paymentWindowLock.current = true;
    setNotice(''); setVerifyFailed(false); setLoading(true);
    try {
      const session = await start.mutateAsync({ orderId: order.id });
      if (testOnly && !session.keyId.startsWith('rzp_test_')) throw new Error('Live payment keys cannot be used for this test checkout.');
      settle(session.order);
      await loadRazorpay();
      const Rz = window.Razorpay!;
      const rz = new Rz({
        key: session.keyId, order_id: session.providerOrderId, amount: session.amount, currency: session.currency, name: 'Pick My Tree',
        description: `${testOnly ? 'Test payment · ' : ''}${order.treeCode} · ${order.schemeName}`, prefill: { name: session.name, contact: session.contact }, theme: { color: '#0e3d2c' },
        handler: (r: RazorpayResponse) => {
          setNotice('Confirming your payment with our server. Do not pay again.');
          verifyRef.current({ orderId: order.id, data: { paymentId: r.razorpay_payment_id, providerOrderId: r.razorpay_order_id, signature: r.razorpay_signature } }, {
            onSuccess: (o) => { paymentWindowLock.current = false; settle(o); setNotice(o.status === 'active' ? '' : o.message); },
            onError: () => { paymentWindowLock.current = false; setVerifyFailed(true); setNotice('We could not reach our server to confirm the payment. Check status instead of paying again.'); },
          });
        },
        modal: { ondismiss: () => { paymentWindowLock.current = false; setNotice((n) => n || (testOnly ? 'Test payment window closed. You can reopen this checkout before it expires.' : 'Payment window closed. Your reservation is still held; you can try again before it expires.')); } },
      });
      rz.on('payment.failed', (r) => setNotice(`Payment was not completed${r.error?.description ? `: ${r.error.description}` : ''}.${testOnly ? ' You can retry this test checkout.' : ' Your reservation is still held.'}`));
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
    if (autoOpened.current || !held || order.paymentMethod !== 'razorpay' || order.status === 'creating-payment') return;
    if (!consumeAdoptionPayment(order.id)) return;
    autoOpened.current = true;
    void payRef.current();
  }, [order.id, order.paymentMethod, order.status, held]);

  const header = <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
    <Link href={`/adopt/${order.treeId}`} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-emerald"><ArrowLeft className="h-4 w-4" />{order.treeName}</Link>
    <button type="button" onClick={refetch} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="button-refresh-order"><RefreshCw className={cn('h-3.5 w-3.5', refetching && 'animate-spin')} />Refresh status</button>
  </div>;
  const totals = <dl className="space-y-2 text-sm">
    <Row k="Adoption fee" v={formatPaise(order.feePaise)} /><Row k="Tax" v={formatPaise(order.taxPaise)} />{order.deliveryFeePaise > 0 && <Row k="Delivery, tax inclusive" v={formatPaise(order.deliveryFeePaise)} />}
    <div className="flex justify-between border-t border-current/20 pt-3 text-lg font-semibold"><dt>Total</dt><dd data-testid="text-order-total">{formatPaise(order.totalPaise)}</dd></div>
  </dl>;
  const facts = <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
    {[['Tree', `${order.treeName} (${order.treeCode})`], ['Scheme', `${order.schemeName} · v${order.schemeVersion}`], ['Harvest', FULFIL[order.fulfilment] ?? order.fulfilment], ['Reference', order.id], [testOnly ? 'Created' : 'Reserved', formatDate(order.createdAt)], ...(order.paymentId ? [['Payment ID', order.paymentId]] : []), ...(order.cashReceiptReference ? [['Cash receipt', order.cashReceiptReference]] : [])].map(([k, v]) =>
      <div key={k} className="min-w-0"><dt className="eyebrow text-[10px] text-muted-foreground">{k}</dt><dd className="mt-1 break-all font-medium">{v}</dd></div>)}
  </dl>;

  if (order.status === 'active') return <Section className="pt-6 md:pt-6">{header}
    <div className="mt-6 rounded-2xl border border-leaf/40 bg-card p-6 md:p-8" data-testid="panel-receipt">
      <p className="flex items-center gap-2 font-semibold text-leaf"><CheckCircle2 className="h-5 w-5" />{testOnly ? 'Test payment successful' : 'Adoption active'}</p>
      <h1 className="mt-2 text-3xl font-light text-emerald">{testOnly ? 'Test payment confirmation' : 'Receipt'}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{testOnly ? order.message : <>Activated {formatDate(order.activatedAt)}{order.endsAt ? ` · runs until ${formatDate(order.endsAt)}` : ''}</>}</p>
      <div className="mt-6">{facts}</div>
      <div className="mt-6 max-w-sm">{totals}</div>
      {order.paymentMode === 'test' && <div className="mt-4"><PaymentModeNote mode="test" /></div>}
      <CertificatePanel orderId={order.id} testOnly={testOnly} />
      {!testOnly && order.paymentMethod !== 'cash' && <RefundRequestPanel order={order} />}
      <h2 className="mt-8 text-xl text-emerald">{testOnly ? 'Test checkout details' : `Accepted agreement ${order.agreement.agreementVersion}`}</h2>
      <div className="mt-3"><AgreementText offer={order.agreement} /></div>
      <div className="mt-6 flex flex-wrap gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className={btn} data-testid="button-print-receipt"><Printer className="h-4 w-4" />{testOnly ? 'Print confirmation' : 'Print receipt'}</button>
        {!testOnly && <a href={`/api/v1/adoption-orders/${encodeURIComponent(order.id)}/agreement.pdf`} className={btn2} download data-testid="link-download-agreement"><FileText className="h-4 w-4" />Download accepted agreement</a>}
        <Link href={`/adopt/${order.treeId}`} className={btn2}>View tree</Link>{!testOnly && <Link href="/portal/trees" className={btn2}>My trees</Link>}
      </div>
    </div>
  </Section>;

  return <Section className="pt-6 md:pt-6">{header}
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5 rounded-2xl border border-border bg-card p-6">
        <div><p className="eyebrow text-muted-foreground">{testOnly ? 'Test checkout' : 'Reservation'}</p><h1 className="mt-1 text-3xl font-light text-emerald">{order.treeName}</h1></div>
        {facts}
        {order.message && <p className="text-sm text-foreground/80" data-testid="text-order-message">{order.message}</p>}
        <details className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">{testOnly ? 'Test checkout details' : `Accepted agreement ${order.agreement.agreementVersion}`}</summary><div className="mt-3"><AgreementText offer={order.agreement} /></div></details>
      </div>
      <aside className="space-y-4 rounded-2xl bg-emerald p-6 text-ivory">
        {totals}
        {!cashDueAtOffice && <PaymentModeNote mode={order.paymentMode} />}
        {order.status === 'payment-review' ? <div className="rounded-xl bg-ivory p-4 text-sm text-emerald" data-testid="panel-payment-review">
          <p className="font-semibold">Payment under review</p><p className="mt-1">{testOnly ? 'This test payment needs a status check. No real money was collected and no adoption was created. ' : 'Money may have reached us, but this adoption needs a manual check before it activates. It is not marked failed or unpaid. '}Quote reference <span className="font-mono">{order.id}</span>{order.paymentId ? ` and payment ${order.paymentId}` : ''} when contacting support.</p>
          <Link href="/portal/support" className="mt-3 inline-block font-semibold underline">Contact support</Link>
        </div> : order.status === 'expired' || !held ? <div className="space-y-3" data-testid="panel-expired">
          <p className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4" />{testOnly ? 'Test checkout expired' : 'Reservation expired'}</p><p className="text-sm text-ivory/75">{testOnly ? 'Start a new test checkout from the tree. No tree allocation was held.' : cashDueAtOffice ? 'The hold ended before the office recorded cash. Contact staff to create a fresh booking.' : 'This hold has ended and can no longer be paid. Start again from the tree if it is still available.'}</p>
          <Link href={`/adopt/${order.treeId}`} className="flex w-full items-center justify-center rounded-full bg-harvest px-5 py-3 font-semibold text-ivory">{cashDueAtOffice ? 'View tree details' : `Back to ${order.treeName}`}</Link>
        </div> : cashDueAtOffice ? <div className="space-y-3" data-testid="panel-cash-due">
          <p className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4" />Cash due at office</p>
          <p className="text-sm text-ivory/75">Your mobile OTP and agreement are recorded. Show office staff this order reference and pay the displayed total in cash. Do not pay online.</p>
          <p className="rounded-xl bg-ivory/10 p-3 font-mono text-xs break-all">{order.id}</p>
          <p className="text-xs text-ivory/65">The tree hold expires in {label}. The certificate becomes available after staff records the receipt.</p>
        </div> : <>
          <p className="flex items-center gap-2 text-sm"><Clock className="h-4 w-4" />{testOnly ? 'Checkout expires in' : 'Held for'} <span className="font-mono text-lg" data-testid="text-countdown">{label}</span></p>
          {verifyFailed ? <button type="button" onClick={() => { setVerifyFailed(false); setNotice(''); refetch(); }} className="flex w-full items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 font-semibold text-ivory" data-testid="button-check-status"><RefreshCw className="h-4 w-4" />Check payment status</button>
            : <button type="button" onClick={pay} disabled={loading || verify.isPending || order.status === 'creating-payment'} className="flex w-full items-center justify-center gap-2 rounded-full bg-harvest px-5 py-3 font-semibold text-ivory disabled:opacity-50" data-testid="button-pay">
              {(loading || verify.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}{verify.isPending ? 'Confirming payment' : order.status === 'payment-pending' ? 'Retry payment' : `Pay ${formatPaise(order.totalPaise)}`}</button>}
          {order.status === 'payment-pending' && !notice && <p className="text-xs text-ivory/75">If you already completed payment, it will be confirmed here automatically. Check status before paying again.</p>}
        </>}
        {notice && <p role="status" className="rounded-xl bg-ivory/10 p-3 text-sm" data-testid="text-payment-notice">{notice}</p>}
      </aside>
    </div>
    {!testOnly && order.status === 'payment-review' && <div className="mt-6"><RefundRequestPanel order={order} /></div>}
  </Section>;
}

