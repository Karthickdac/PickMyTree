import { useMemo, useState } from 'react';
import { Check, ClipboardCheck, FileClock, Lock, Plus, RefreshCw, ShieldCheck, Wheat, X } from 'lucide-react';
import {
  getGetHarvestLotQueryKey, getGetHarvestSummaryQueryKey, getListHarvestAllocationsQueryKey, getListHarvestLotsQueryKey,
  useAllocateHarvestLot, useCorrectHarvestLot, useCreateHarvestLot, useGetHarvestLot, useGetHarvestSummary,
  useListHarvestAllocations,
  useListHarvestLookups, useListHarvestLots, useReviewHarvestLot, useSubmitHarvestLot,
  useUpdateHarvestLot, type GiftHarvestAllocation, type HarvestAllocation, type HarvestLotDetail, type HarvestLotInput, type HarvestLotReviewInputDecision, type HarvestLotState,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppHeading } from '@/components/app-shell';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessage, errorStatus, formatDate, useSeo } from '@/lib/brand';
import { HarvestLotForm } from './lot-form';
import { HarvestEvidencePanel } from './harvest-evidence';
import { HarvestFulfilmentPanel } from './fulfilment-panel';

const formatKg = (grams: number) => `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;
const actionClass = 'inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50';
const secondaryClass = 'inline-flex items-center justify-center gap-2 rounded-full border border-border px-4 py-2.5 text-sm font-semibold text-emerald hover:bg-secondary';

type FormMode = 'create' | 'update' | 'correction' | null;

export function HarvestLedgerPage() {
  const queryClient = useQueryClient();
  const [farmId, setFarmId] = useState('');
  const [treeId, setTreeId] = useState('');
  const [season, setSeason] = useState('');
  const [state, setState] = useState<HarvestLotState | ''>('');
  const [selectedId, setSelectedId] = useState('');
  const [formMode, setFormMode] = useState<FormMode>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [allocationReason, setAllocationReason] = useState('');
  const [allocationMessage, setAllocationMessage] = useState('');
  const [allocationOpen, setAllocationOpen] = useState(false);
  const [failure, setFailure] = useState('');
  const lookups = useListHarvestLookups();
  const listParams = useMemo(() => ({
    page: 1,
    ...(farmId ? { farmId } : {}),
    ...(treeId ? { treeId } : {}),
    ...(season.trim() ? { season: season.trim() } : {}),
    ...(state ? { state } : {}),
  }), [farmId, treeId, season, state]);
  const lots = useListHarvestLots(listParams);
  const detail = useGetHarvestLot(selectedId, { query: { enabled: Boolean(selectedId) } });
  const current = detail.data?.item;
  const allocationParams = useMemo(() => ({
    ...(current ? { farmId: current.farmId, treeId: current.treeId, season: current.season } : {}),
    page: 1,
  }), [current?.farmId, current?.treeId, current?.season]);
  const allocations = useListHarvestAllocations(allocationParams, { query: { enabled: Boolean(current) } });
  const summaryTreeId = current?.treeId ?? treeId;
  const summarySeason = current?.season ?? season.trim();
  const summary = useGetHarvestSummary(
    { treeId: summaryTreeId, season: summarySeason },
    { query: { enabled: Boolean(summaryTreeId && summarySeason) } },
  );

  const createLot = useCreateHarvestLot();
  const updateLot = useUpdateHarvestLot();
  const submitLot = useSubmitHarvestLot();
  const reviewLot = useReviewHarvestLot();
  const correctLot = useCorrectHarvestLot();
  const allocateLot = useAllocateHarvestLot();
  const pending = createLot.isPending || updateLot.isPending || submitLot.isPending || reviewLot.isPending || correctLot.isPending || allocateLot.isPending;
  const selectedFarm = lookups.data?.farms.find(farm => farm.id === farmId);
  const selectedTree = selectedFarm?.trees.find(tree => tree.id === treeId);
  const canCreate = Boolean(lookups.data?.canCreate && lookups.data.farms.length);
  const canReview = Boolean(lookups.data?.canReview);

  useSeo('Measured harvest ledger', 'Record measured harvest lots, grades and losses with independent reviews and reconciled totals.');

  function refresh(lotId?: string, tree?: string, seasonValue?: string) {
    void queryClient.invalidateQueries({ queryKey: getListHarvestLotsQueryKey(listParams) });
    void queryClient.invalidateQueries({ queryKey: getListHarvestAllocationsQueryKey(allocationParams) });
    if (lotId) void queryClient.invalidateQueries({ queryKey: getGetHarvestLotQueryKey(lotId) });
    const totalTree = tree ?? summaryTreeId;
    const totalSeason = seasonValue ?? summarySeason;
    if (totalTree && totalSeason) {
      void queryClient.invalidateQueries({ queryKey: getGetHarvestSummaryQueryKey({ treeId: totalTree, season: totalSeason }) });
    }
  }

  function saveForm(input: HarvestLotInput, reason: string) {
    setFailure('');
    if (formMode === 'create') {
      createLot.mutate({ data: input }, {
      onSuccess: result => {
        setFormMode(null); setFarmId(result.item.farmId); setTreeId(result.item.treeId);
        setSeason(result.item.season); setState(''); setSelectedId(result.item.id);
        refresh(result.item.id, result.item.treeId, result.item.season);
      },
        onError: error => setFailure(errorMessage(error)),
      });
      return;
    }
    if (!current) return;
    const variables = { lotId: current.id, data: { revision: current.currentRevision, reason, measurement: input.measurement } };
    const mutation = formMode === 'correction' ? correctLot : updateLot;
    mutation.mutate(variables, {
      onSuccess: result => { setFormMode(null); setReviewReason(''); refresh(result.item.id, result.item.treeId, result.item.season); },
      onError: error => setFailure(errorMessage(error)),
    });
  }

  function submitCurrent() {
    if (!current || reviewReason.trim().length < 5) return;
    setFailure('');
    submitLot.mutate({ lotId: current.id, data: { revision: current.currentRevision, reason: reviewReason.trim() } }, {
      onSuccess: result => { setReviewReason(''); refresh(result.item.id, result.item.treeId, result.item.season); },
      onError: error => setFailure(errorMessage(error)),
    });
  }

  function reviewCurrent(decision: HarvestLotReviewInputDecision) {
    if (!current || reviewReason.trim().length < 10) return;
    setFailure('');
    reviewLot.mutate({ lotId: current.id, data: { revision: current.currentRevision, decision, reason: reviewReason.trim() } }, {
      onSuccess: result => { setReviewReason(''); refresh(result.item.id, result.item.treeId, result.item.season); },
      onError: error => setFailure(errorMessage(error)),
    });
  }

  function allocateCurrent() {
    if (!current || allocationReason.trim().length < 10) return;
    setFailure('');
    allocateLot.mutate({ lotId: current.id, data: { reason: allocationReason.trim() } }, {
      onSuccess: result => {
        setAllocationReason(''); setAllocationMessage(result.message); setAllocationOpen(false);
        refresh(result.lotId, result.items[0]?.treeId ?? current.treeId, current.season);
      },
      onError: error => setFailure(errorMessage(error)),
    });
  }

  function selectFarm(value: string) {
    setFarmId(value); setTreeId(''); setSelectedId('');
  }

  if (lookups.isError) {
    return errorStatus(lookups.error) === 403
      ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Harvest access required" body="A farm manager grants harvest capture or review access for an assigned farm." />
      : <ErrorState message={errorMessage(lookups.error)} onRetry={() => lookups.refetch()} />;
  }

  return (
    <div className="space-y-8">
      <AppHeading eyebrow="Field operations" title="Measured harvest ledger">
        {canCreate && <button type="button" onClick={() => { setFailure(''); setFormMode('create'); }} className={actionClass} data-testid="button-new-harvest-lot"><Plus className="h-4 w-4" />Record a lot</button>}
      </AppHeading>
      <p className="-mt-6 max-w-3xl text-sm leading-relaxed text-muted-foreground">Record measured crop by farm, tree and season. Submitted revisions require an independent staff review before they count in reconciled totals.</p>
      <div className="rounded-2xl border border-leaf/30 bg-leaf/5 p-4 text-sm leading-relaxed text-muted-foreground">
        <p className="font-semibold text-emerald">Evidence and customer allocations</p>
        <p className="mt-1">The source field stores a reference only; it does not upload or verify a document. A verified lot can be processed once against paid live adoption terms. This records measured gram allocations, not packing, delivery or sale proceeds.</p>
      </div>
      {lookups.data && !canCreate && !canReview && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        This ledger is read-only for your current access. Harvest changes require an assigned farm role and recent second-factor verification. <a href="/api/auth/step-up" className="font-semibold text-emerald underline">Verify your second factor</a> or ask an administrator to review your farm access.
      </p>}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Harvest totals">
        {summaryTreeId && summarySeason ? (
          summary.isError ? <div className="sm:col-span-2 xl:col-span-4"><ErrorState message={errorMessage(summary.error)} onRetry={() => summary.refetch()} /></div>
            : summary.isLoading ? [0, 1, 2, 3].map(index => <Skeleton key={index} className="h-28 rounded-2xl" />)
              : summary.data && <>
                <Metric label="Verified lots" value={String(summary.data.verifiedLotCount)} />
                <Metric label="Gross harvest" value={formatKg(summary.data.grossGrams)} />
                <Metric label="Retained" value={formatKg(summary.data.retainedGrams)} />
                <Metric label="Rejected / loss" value={formatKg(summary.data.rejectedGrams)} />
              </>
        ) : (
          <div className="sm:col-span-2 xl:col-span-4 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
            Choose a tree and season to see reconciled totals. Only the latest independently verified revision of each lot is included.
          </div>
        )}
      </section>
      {summary.data?.gradeBreakdown.length ? <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-semibold text-emerald">Retained by grade</h2>
        <div className="mt-3 flex flex-wrap gap-2">{summary.data.gradeBreakdown.map(row => <span key={row.grade} className="rounded-full bg-secondary px-3 py-1.5 text-sm">{row.grade} · {formatKg(row.grams)}</span>)}</div>
      </section> : null}

      <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div><Label htmlFor="harvest-filter-farm">Farm</Label><select id="harvest-filter-farm" value={farmId} onChange={event => selectFarm(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-filter-harvest-farm">
            <option value="">All assigned farms</option>{(lookups.data?.farms ?? []).map(farm => <option key={farm.id} value={farm.id}>{farm.name}</option>)}
          </select></div>
          <div><Label htmlFor="harvest-filter-tree">Tree</Label><select id="harvest-filter-tree" value={treeId} onChange={event => { setTreeId(event.target.value); setSelectedId(''); }} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-filter-harvest-tree">
            <option value="">All assigned trees</option>{(selectedFarm?.trees ?? lookups.data?.farms.flatMap(farm => farm.trees) ?? []).map(tree => <option key={tree.id} value={tree.id}>{tree.name} · {tree.treeCode}</option>)}
          </select></div>
          <div><Label htmlFor="harvest-filter-season">Season</Label><Input id="harvest-filter-season" value={season} onChange={event => setSeason(event.target.value)} placeholder="Year or season" maxLength={32} className="mt-1.5 bg-background" data-testid="input-filter-harvest-season" /></div>
          <div><Label htmlFor="harvest-filter-state">State</Label><select id="harvest-filter-state" value={state} onChange={event => setState(event.target.value as HarvestLotState | '')} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-filter-harvest-state">
            <option value="">All states</option><option value="draft">Draft</option><option value="submitted">Submitted</option><option value="verified">Verified</option><option value="rejected">Rejected</option>
          </select></div>
        </div>
        {lots.isError ? <ErrorState message={errorMessage(lots.error)} onRetry={() => lots.refetch()} />
          : lots.isLoading ? <div className="space-y-2">{[0, 1, 2].map(index => <Skeleton key={index} className="h-20 rounded-xl" />)}</div>
            : lots.data?.items.length ? <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="space-y-2" aria-label="Harvest lot list">
                {lots.data.items.map(lot => <button type="button" key={lot.id} onClick={() => { setSelectedId(lot.id); setFormMode(null); setFailure(''); setReviewReason(''); }} className={`w-full rounded-xl border p-4 text-left transition-colors ${selectedId === lot.id ? 'border-emerald bg-secondary/50' : 'border-border hover:border-leaf'}`} data-testid={`row-harvest-lot-${lot.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-emerald">{lot.lotCode} · {lot.treeName}</span><StatusPill status={lot.state} /></div>
                  <p className="mt-1 text-xs text-muted-foreground">{lot.farmName} · {lot.season} · {formatDate(lot.harvestDate)}</p>
                  <p className="mt-3 text-sm">{formatKg(lot.measurement.retainedGrams)} retained · rev {lot.currentRevision}</p>
                </button>)}
                <p className="pt-2 text-xs text-muted-foreground">{lots.data.total} measured lots · page {lots.data.page}</p>
              </div>
      <div className="min-h-48 rounded-2xl border border-border bg-background p-4 sm:p-5">
                {selectedId ? detail.isError ? <ErrorState message={errorMessage(detail.error)} onRetry={() => detail.refetch()} />
                  : detail.isLoading || !current ? <Skeleton className="h-48" />
                    : <LotDetail
                      lot={current} canCreate={canCreate} canReview={canReview} formMode={formMode}
                      reviewReason={reviewReason} allocationReason={allocationReason} allocationMessage={allocationMessage}
                      allocationOpen={allocationOpen}
                      allocations={(allocations.data?.items ?? []).filter(item => item.lotId === current.id && item.lotRevision === current.currentRevision)}
                       giftAllocations={(allocations.data?.giftItems ?? []).filter(item => item.lotId === current.id && item.lotRevision === current.currentRevision)}
                      allocationError={allocations.isError ? errorMessage(allocations.error) : ''}
                      failure={failure} pending={pending}
                      onReviewReason={setReviewReason} onAllocationReason={setAllocationReason} onAllocationOpen={setAllocationOpen}
                      onFormMode={setFormMode} onSubmit={saveForm} onSubmitLot={submitCurrent} onReview={reviewCurrent}
                      onAllocate={allocateCurrent} />
                  : <EmptyState icon={<FileClock className="h-6 w-6" />} title="Select a measured lot" body="Revision history and independent review actions appear here." />}
              </div>
            </div>
            : <EmptyState icon={<Wheat className="h-6 w-6" />} title="No measured harvest lots" body="Choose a farm or tree, or record the first measured lot for your assigned scope." />}
      </section>

      {formMode === 'create' && <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <h2 className="mb-5 font-display text-2xl text-emerald">Record a harvest lot</h2>
        <HarvestLotForm key="create-harvest" mode="create" farms={lookups.data?.farms ?? []} initialFarmId={farmId} initialTreeId={treeId} pending={pending} failure={failure} onCancel={() => { setFormMode(null); setFailure(''); }} onSubmit={saveForm} />
      </section>}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl border border-border bg-card p-5"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 font-display text-3xl text-emerald">{value}</p></div>;
}

function HistoricalEvidence({ lotId, evidence }: { lotId: string; evidence: HarvestLotDetail['revisions'][number]['evidence'] }) {
  if (!evidence.length) return null;
  return <div className="mt-3 flex flex-wrap gap-2" aria-label="Photos attached to this revision">
    {evidence.map(item => item.sha256 && <a
      key={item.id}
      href={`/api/v1/harvest/lots/${lotId}/evidence/${item.id}/file`}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 rounded-lg border border-border bg-background p-1.5"
    >
      <img src={`/api/v1/harvest/lots/${lotId}/evidence/${item.id}/file`} alt={`Harvest proof: ${item.name}`} className="h-12 w-12 rounded-md object-cover" loading="lazy" />
      <span className="max-w-32"><span className="block truncate text-xs">{item.name}</span><span className="text-[10px] text-muted-foreground">{item.status}</span></span>
    </a>)}
  </div>;
}

function LotDetail({
  lot, canCreate, canReview, formMode, reviewReason, allocationReason, allocationMessage, allocationOpen,
  allocations, giftAllocations, allocationError, failure, pending,
  onReviewReason, onAllocationReason, onAllocationOpen, onFormMode, onSubmit, onSubmitLot, onReview, onAllocate,
}: {
  lot: HarvestLotDetail; canCreate: boolean; canReview: boolean; formMode: FormMode; reviewReason: string;
  allocationReason: string; allocationMessage: string; allocationOpen: boolean; allocations: HarvestAllocation[];
  giftAllocations: GiftHarvestAllocation[];
  allocationError: string; failure: string; pending: boolean;
  onReviewReason: (value: string) => void; onAllocationReason: (value: string) => void; onAllocationOpen: (value: boolean) => void;
  onFormMode: (value: FormMode) => void;
  onSubmit: (input: HarvestLotInput, reason: string) => void; onSubmitLot: () => void;
  onReview: (decision: HarvestLotReviewInputDecision) => void; onAllocate: () => void;
}) {
  const currentRevision = lot.revisions.find(item => item.revision === lot.currentRevision);
  const currentEvidence = currentRevision?.evidence ?? [];
  if (formMode === 'update' || formMode === 'correction') return <div>
    <h2 className="mb-5 font-display text-2xl text-emerald">{formMode === 'correction' ? 'Append a correction' : 'Revise draft lot'}</h2>
    <HarvestLotForm key={`${lot.id}-${formMode}-${lot.currentRevision}`} mode={formMode} farms={[{ id: lot.farmId, name: lot.farmName, trees: [{ id: lot.treeId, name: lot.treeName, treeCode: lot.treeCode }] }]} lot={lot} pending={pending} failure={failure} onCancel={() => onFormMode(null)} onSubmit={onSubmit} />
  </div>;
  return <div data-testid="panel-harvest-lot-detail">
    <div className="flex flex-wrap items-start justify-between gap-3">
     <div><p className="text-xs uppercase tracking-widest text-muted-foreground">Lot · {lot.currentRevision} revision{lot.currentRevision === 1 ? '' : 's'}</p><h2 className="mt-1 font-display text-2xl text-emerald">{lot.lotCode}</h2><p className="mt-1 text-sm text-muted-foreground">{lot.treeName} · {lot.treeCode} · {lot.farmName}</p><p className="text-sm text-muted-foreground">{lot.season} · harvested {formatDate(lot.harvestDate)}{lot.measurement.harvestTime ? ` · ${lot.measurement.harvestTime} India` : ''}</p></div>
      <StatusPill status={lot.state} />
    </div>
    <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      <SmallMetric label="Gross" value={formatKg(lot.measurement.grossGrams)} />
      <SmallMetric label="Retained" value={formatKg(lot.measurement.retainedGrams)} />
      <SmallMetric label="Rejected" value={formatKg(lot.measurement.rejectedGrams)} />
    </div>
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      <section><h3 className="text-sm font-semibold text-emerald">Grades</h3><ul className="mt-2 space-y-1 text-sm text-muted-foreground">{lot.measurement.gradeBreakdown.map((row, index) => <li key={`${row.grade}-${index}`}>{row.grade} · {formatKg(row.grams)}</li>)}</ul></section>
      <section><h3 className="text-sm font-semibold text-emerald">Loss details</h3>{lot.measurement.lossBreakdown.length ? <ul className="mt-2 space-y-2 text-sm text-muted-foreground">{lot.measurement.lossBreakdown.map((row, index) => <li key={`${row.category}-${index}`}><span className="font-medium text-foreground">{row.category} · {formatKg(row.grams)}</span><br />{row.reason}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No loss recorded.</p>}</section>
    </div>
    <div className="mt-5 rounded-xl bg-secondary/40 p-3 text-xs leading-relaxed text-muted-foreground">
      <p>Method: {lot.measurement.measurementMethod.replaceAll('-', ' ')} · {lot.measurement.methodReference}</p>
      <p>Calibration: {lot.measurement.calibrationReference || 'Not provided'} · Source reference: {lot.measurement.evidenceReference}</p>
      <p>Recorded by {lot.createdByName} · updated {new Date(lot.updatedAt).toLocaleString('en-IN')}</p>
    </div>

    <HarvestEvidencePanel
      lotId={lot.id}
      revision={lot.currentRevision}
      evidence={currentEvidence}
      canUpload={canCreate && lot.state === 'draft'}
    />

    {lot.state === 'draft' && canCreate && <div className="mt-5 flex flex-wrap gap-2">
      <button type="button" onClick={() => onFormMode('update')} className={secondaryClass} data-testid="button-revise-harvest"><RefreshCw className="h-4 w-4" />Revise draft</button>
      <button type="button" onClick={onSubmitLot} disabled={pending || reviewReason.trim().length < 5 || !currentEvidence.some(item => item.status === 'ready')} className={actionClass} data-testid="button-submit-harvest"><ClipboardCheck className="h-4 w-4" />Submit for review</button>
    </div>}
    {lot.state === 'submitted' && canReview && <div className="mt-5 space-y-3 rounded-xl border border-leaf/30 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-emerald"><ShieldCheck className="h-4 w-4" />Independent review</div>
      <p className="text-xs text-muted-foreground">A reviewer must be different from the person who recorded this revision. Decisions require recent second-factor verification.</p>
      <Label htmlFor="harvest-review-reason">Review evidence and decision reason</Label>
      <Input id="harvest-review-reason" value={reviewReason} onChange={event => onReviewReason(event.target.value)} placeholder="Describe what you checked and why" maxLength={1000} className="bg-background" data-testid="input-harvest-review-reason" />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onReview('verified')} disabled={pending || reviewReason.trim().length < 10} className={actionClass} data-testid="button-verify-harvest"><Check className="h-4 w-4" />Verify measurement</button>
        <button type="button" onClick={() => onReview('rejected')} disabled={pending || reviewReason.trim().length < 10} className={secondaryClass} data-testid="button-reject-harvest"><X className="h-4 w-4" />Reject with reason</button>
      </div>
    </div>}
    {lot.state === 'draft' && canCreate && <div className="mt-4">
      <Label htmlFor="harvest-submit-reason">Reason for submitting</Label>
      <Input id="harvest-submit-reason" value={reviewReason} onChange={event => onReviewReason(event.target.value)} placeholder="Confirm the lot is ready for review" maxLength={500} className="mt-1.5 bg-background" data-testid="input-harvest-submit-reason" />
    </div>}
    {lot.state === 'verified' && canReview && !lot.allocationRun && <section className="mt-5 rounded-2xl border border-leaf/40 bg-leaf/5 p-4" data-testid="panel-harvest-allocation">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-semibold text-emerald">Allocate this verified harvest</h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">A different MFA-verified reviewer from the recorder, submitter and measurement verifier runs this once using paid, live adoption terms active for the full harvest date. Same-day contract changes block allocation because the lot has no harvest time. Sale-settlement and gift-pool lots stop for their separate recipient or payout setup. Allocation does not record packing or delivery.</p>
        </div>
        {!allocationOpen && <button type="button" onClick={() => { onAllocationOpen(true); onAllocationReason(''); }} className={actionClass} data-testid="button-open-harvest-allocation"><ClipboardCheck className="h-4 w-4" />Allocate verified harvest</button>}
      </div>
      {allocationOpen && <div className="mt-4 space-y-3">
        <Label htmlFor="harvest-allocation-reason">Reason for this allocation run</Label>
        <Input id="harvest-allocation-reason" value={allocationReason} onChange={event => onAllocationReason(event.target.value)} placeholder="Confirm the lot, date and customer terms reviewed" maxLength={1000} className="bg-background" data-testid="input-harvest-allocation-reason" />
        <p className="text-xs text-muted-foreground">The run is permanent for this verified revision. It applies the purchased whole-gram rounding rules and will not allocate more than the measured retained harvest.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onAllocate} disabled={pending || allocationReason.trim().length < 10} className={actionClass} data-testid="button-confirm-harvest-allocation"><ClipboardCheck className="h-4 w-4" />Confirm allocation</button>
          <button type="button" onClick={() => onAllocationOpen(false)} disabled={pending} className={secondaryClass}>Cancel</button>
          <a href="/api/auth/step-up" className="self-center text-sm font-semibold text-emerald underline">Verify second factor</a>
        </div>
      </div>}
    </section>}
    {lot.allocationRun && <section className="mt-5 rounded-2xl border border-leaf/30 bg-card p-4" data-testid="panel-harvest-allocation-run">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-semibold text-emerald">Customer allocation processed</h3>
          <p className="mt-1 text-sm text-muted-foreground">Run by {lot.allocationRun.createdByName} · {new Date(lot.allocationRun.createdAt).toLocaleString('en-IN')} · {lot.allocationRun.reason}</p>
        </div>
        <StatusPill status="processed" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SmallMetric label="Eligible paid orders" value={String(lot.allocationRun.eligibleOrderCount)} />
        <SmallMetric label="Eligible gift recipients" value={String(lot.allocationRun.eligibleGiftCertificateCount)} />
        <SmallMetric label="Customer allocations" value={String(lot.allocationRun.allocationCount)} />
        <SmallMetric label="Allocated" value={formatKg(lot.allocationRun.allocatedGrams)} />
        <SmallMetric label="Still unallocated" value={formatKg(lot.allocationRun.unallocatedGrams)} />
      </div>
      <p className="mt-3 rounded-xl bg-secondary/50 p-3 text-sm text-emerald">{allocationMessage || (
        lot.allocationRun.eligibleOrderCount === 0 && lot.allocationRun.eligibleGiftCertificateCount === 0
          ? 'No paid live adoption or gift recipient was active on this harvest date; the measured lot remains unallocated.'
          : lot.allocationRun.allocationCount === 0
            ? 'No further quantity was allocated because eligible fixed entitlements were already fulfilled.'
            : 'Measured yield was allocated using each saved purchase scheme.'
      )}</p>
      {allocationError ? <p role="alert" className="mt-3 text-sm text-destructive">{allocationError}</p>
        : allocations.length ? <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {allocations.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <span><strong className="text-emerald">{item.customerName}</strong> · {item.schemeName} v{item.schemeVersion} · {item.fulfilment}</span>
            <span className="font-semibold">{formatKg(item.allocatedGrams)}</span>
          </li>)}
        </ul> : <p className="mt-3 text-sm text-muted-foreground">No customer allocation rows were created in this run. Review the recorded reason and resolve the eligibility or entitlement issue through the operations process.</p>}
      {giftAllocations.length > 0 && <div className="mt-4">
        <h4 className="text-sm font-semibold text-emerald">Gift certificate allocations</h4>
        <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
          {giftAllocations.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <span><strong className="text-emerald">{item.certificateNumber}</strong> · {item.schemeName} · {item.treeCode}</span>
            <span className="font-semibold">{formatKg(item.allocatedGrams)}</span>
          </li>)}
        </ul>
      </div>}
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">This ledger records entitlement quantities only. It does not confirm packing, dispatch, customer receipt or a cash settlement.</p>
    </section>}
    {lot.allocationRun && <HarvestFulfilmentPanel
      farmId={lot.farmId} lotId={lot.id} lotCode={lot.lotCode}
      adoptions={allocations} gifts={giftAllocations}
    />}
    {(lot.state === 'verified' || lot.state === 'rejected') && canCreate && <div className="mt-5">
      <button type="button" onClick={() => onFormMode('correction')} className={secondaryClass} data-testid="button-correct-harvest"><RefreshCw className="h-4 w-4" />Append correction</button>
    </div>}
    {failure && <p role="alert" className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive" data-testid="text-harvest-action-error">{failure}</p>}

    <section className="mt-6 border-t border-border pt-5">
      <h3 className="font-semibold text-emerald">Revision and review history</h3>
      <ol className="mt-3 space-y-3">
        {lot.revisions.map(revision => <li key={revision.revision} className="rounded-xl bg-secondary/30 p-3 text-sm">
          <div className="flex items-center justify-between gap-2"><span className="font-semibold">Revision {revision.revision}</span><span className="text-xs text-muted-foreground">{new Date(revision.createdAt).toLocaleString('en-IN')}</span></div>
          <p className="mt-1 text-muted-foreground">{revision.reason} · by {revision.authorName}</p>
          <p className="mt-1 text-xs text-muted-foreground">Gross {formatKg(revision.measurement.grossGrams)} · retained {formatKg(revision.measurement.retainedGrams)} · rejected {formatKg(revision.measurement.rejectedGrams)}</p>
          {revision.revision !== lot.currentRevision && <HistoricalEvidence lotId={lot.id} evidence={revision.evidence} />}
        </li>)}
      </ol>
      {lot.reviews.length > 0 && <ol className="mt-3 space-y-2">
        {lot.reviews.map(review => <li key={review.sequence} className="border-l-2 border-leaf pl-3 text-sm">
          <p><span className="font-semibold">{review.decision === 'verified' ? 'Verified' : 'Rejected'}</span> · revision {review.revision} · sequence {review.sequence}</p>
          <p className="text-muted-foreground">{review.reason} · {review.reviewerName} · {new Date(review.createdAt).toLocaleString('en-IN')}</p>
        </li>)}
      </ol>}
    </section>
  </div>;
}

function SmallMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl bg-secondary/40 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold text-emerald">{value}</p></div>;
}
