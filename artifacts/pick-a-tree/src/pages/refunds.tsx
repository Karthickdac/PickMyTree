import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getListAdminAdoptionRefundRequestsQueryKey, useDecideAdoptionRefundRequest, useExecuteAdoptionRefund, useListAdminAdoptionRefundRequests, useReconcileAdoptionRefund } from '@workspace/api-client-react';
import { AppHeading, AppShell } from '@/components/app-shell';
import { ErrorState, EmptyState } from '@/components/site/bits';
import { errorMessage, formatDate, formatPaise } from '@/lib/brand';
import { ArrowLeft, Check, CircleDollarSign, Loader2, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { Link } from 'wouter';

function ReconcilePanel({ refundRequestId, status, hasProviderId, onDone }: {
  refundRequestId: string; status: string; hasProviderId: boolean; onDone: () => Promise<void>;
}) {
  const reconcile = useReconcileAdoptionRefund();
  const [providerRefundId, setProviderRefundId] = useState(''), [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');

  async function record(action: 'confirmed-not-created' | 'provider-pending' | 'processed' | 'failed') {
    if (reason.trim().length < 10) { setNotice('Enter a reconciliation note of at least 10 characters.'); return; }
    if (action === 'confirmed-not-created') {
      if (!window.confirm('Confirm only after checking Razorpay and verifying that no refund was created. The request will become eligible for a new provider submission.')) return;
    } else if (!/^rfnd_[A-Za-z0-9]+$/.test(providerRefundId.trim())) {
      setNotice('Enter the refund ID shown in Razorpay.'); return;
    } else if (!window.confirm(`Confirm that Razorpay shows refund ${providerRefundId.trim()} as ${action.replace('-', ' ')} for this exact amount?`)) return;
    setNotice('');
    try {
      await reconcile.mutateAsync({
        refundRequestId,
        data: { action, ...(action === 'confirmed-not-created' ? {} : { providerRefundId: providerRefundId.trim() }), reason: reason.trim() },
      });
      setReason(''); setProviderRefundId('');
      await onDone();
    } catch (error) { setNotice(errorMessage(error)); }
  }

  return <div className="mt-5 rounded-xl border border-harvest/40 bg-harvest/10 p-4" data-testid={`panel-reconcile-${refundRequestId}`}>
    <h3 className="font-semibold text-soil">Reconcile with Razorpay</h3>
    <p className="mt-1 text-sm leading-relaxed text-soil/80">Check the provider dashboard first. These actions record what you verified; they do not query Razorpay.</p>
    {!hasProviderId && status !== 'provider-pending' && <button type="button" disabled={reconcile.isPending} onClick={() => void record('confirmed-not-created')} className="mt-3 rounded-full border border-soil/40 px-4 py-2 text-sm font-semibold disabled:opacity-50">
      Confirm no refund was created
    </button>}
    <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr]">
      <label className="grid gap-1 text-xs font-semibold text-soil">Razorpay refund ID
        <input value={providerRefundId} onChange={(event) => setProviderRefundId(event.target.value)} placeholder="rfnd_…" className="rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal text-foreground" />
      </label>
      <label className="grid gap-1 text-xs font-semibold text-soil">Reconciliation note
        <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} placeholder="What did you verify in Razorpay?" className="rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal text-foreground" />
      </label>
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      {(['provider-pending', 'processed', 'failed'] as const).map((action) => <button key={action} type="button" disabled={reconcile.isPending} onClick={() => void record(action)} className="rounded-full border border-soil/40 px-3 py-2 text-xs font-semibold capitalize disabled:opacity-50">
        Mark {action.replace('-', ' ')}
      </button>)}
    </div>
    {notice && <p role="alert" className="mt-3 text-sm text-destructive">{notice}</p>}
  </div>;
}

const nav = [
  { href: '/workspace', label: 'Workspace', icon: ArrowLeft },
  { href: '/manage/refunds', label: 'Refund review', icon: CircleDollarSign },
];

export function RefundsPage() {
  const qc = useQueryClient();
  const query = useListAdminAdoptionRefundRequests({ query: { queryKey: getListAdminAdoptionRefundRequestsQueryKey(), refetchInterval: 30000 } });
  const decide = useDecideAdoptionRefundRequest();
  const execute = useExecuteAdoptionRefund();
  const [notice, setNotice] = useState('');

  async function review(id: string, action: 'approve' | 'reject') {
    const reason = window.prompt(action === 'approve'
      ? 'Record why the request is eligible under its saved agreement:'
      : 'Record why the request is being rejected:');
    if (!reason) return;
    if (reason.trim().length < 10) { setNotice('Enter a review reason of at least 10 characters.'); return; }
    setNotice('');
    try {
      await decide.mutateAsync({ refundRequestId: id, data: { action, reason: reason.trim() } });
      await qc.invalidateQueries({ queryKey: getListAdminAdoptionRefundRequestsQueryKey() });
    } catch (error) { setNotice(errorMessage(error)); }
  }

  async function sendToProvider(id: string, amount: number) {
    const confirmed = window.confirm(`Send ${formatPaise(amount)} to Razorpay as a customer refund? This moves money and cannot be automatically undone. Check the agreement and prior refund history first.`);
    if (!confirmed) return;
    setNotice('');
    try {
      await execute.mutateAsync({ refundRequestId: id });
      await qc.invalidateQueries({ queryKey: getListAdminAdoptionRefundRequestsQueryKey() });
    } catch (error) { setNotice(errorMessage(error)); }
  }

  return <AppShell nav={nav} zone="Finance">
    <AppHeading eyebrow="Payments" title="Refund review">
      <button type="button" onClick={() => query.refetch()} className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-semibold" data-testid="button-refresh-refunds">
        <RefreshCw className={`h-4 w-4 ${query.isFetching ? 'animate-spin' : ''}`} />Refresh
      </button>
    </AppHeading>

    <div className="mb-6 flex items-start gap-3 rounded-xl border border-harvest/40 bg-harvest/10 p-4 text-sm leading-relaxed text-soil">
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
      <p>Requests do not move money. A separate staff member must review the saved agreement and record a reason. Provider submission is a separate, confirmed action. Uncertain submissions stay blocked until manually reconciled.</p>
    </div>

    {notice && <p role="alert" className="mb-5 rounded-xl bg-destructive/10 p-3 text-sm text-destructive" data-testid="text-refund-notice">{notice}</p>}
    {query.isLoading ? <div className="rounded-2xl border border-border bg-card p-8 text-sm text-muted-foreground">Loading refund requests…</div>
      : query.isError ? <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      : !query.data?.length ? <EmptyState icon={<CircleDollarSign className="h-6 w-6" />} title="No refund requests" body="New customer requests will appear here for independent review." />
      : <div className="space-y-4">
        {query.data.map((item) => <article key={item.id} className="rounded-2xl border border-border bg-card p-5 md:p-6" data-testid={`refund-review-${item.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-leaf">{item.status.replaceAll('-', ' ')}</p>
              <h2 className="mt-1 text-xl font-semibold text-emerald">{item.customerName} · {item.treeName}</h2>
              <p className="mt-1 text-sm text-muted-foreground">Order {item.orderId} · {formatDate(item.requestedAt)}</p>
            </div>
            <p className="text-2xl font-semibold text-emerald">{formatPaise(item.amountPaise)}</p>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-secondary/50 p-4"><p className="eyebrow text-muted-foreground">Customer reason</p><p className="mt-2 whitespace-pre-wrap text-sm">{item.requestReason}</p></div>
            <div className="rounded-xl bg-secondary/50 p-4"><p className="eyebrow text-muted-foreground">Status</p><p className="mt-2 text-sm">{item.message}</p>
              {item.decisionReason && <p className="mt-2 text-sm text-muted-foreground">Review: {item.decisionReason}</p>}
              {item.providerRefundId && <p className="mt-2 break-all font-mono text-xs text-muted-foreground">Provider refund: {item.providerRefundId} ({item.providerStatus})</p>}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {item.status === 'requested' && <>
              <button type="button" disabled={decide.isPending} onClick={() => void review(item.id, 'approve')} className="inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid={`button-approve-refund-${item.id}`}>
                {decide.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Approve request
              </button>
              <button type="button" disabled={decide.isPending} onClick={() => void review(item.id, 'reject')} className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2.5 text-sm font-semibold disabled:opacity-50" data-testid={`button-reject-refund-${item.id}`}>
                <X className="h-4 w-4" />Reject request
              </button>
            </>}
            {item.status === 'approved' && <button type="button" disabled={execute.isPending} onClick={() => void sendToProvider(item.id, item.amountPaise)} className="inline-flex items-center gap-2 rounded-full bg-harvest px-4 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid={`button-submit-refund-${item.id}`}>
              {execute.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CircleDollarSign className="h-4 w-4" />}Submit to Razorpay
            </button>}
            {item.status === 'review-required' && <Link href="/workspace/support" className="rounded-full border border-border px-4 py-2.5 text-sm font-semibold">Open support workspace</Link>}
          </div>
          {['submitting', 'provider-pending', 'review-required'].includes(item.status) && <ReconcilePanel
            refundRequestId={item.id} status={item.status} hasProviderId={Boolean(item.providerRefundId)}
            onDone={async () => { await qc.invalidateQueries({ queryKey: getListAdminAdoptionRefundRequestsQueryKey() }); }}
          />}
        </article>)}
      </div>}
  </AppShell>;
}
