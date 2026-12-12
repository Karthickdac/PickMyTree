import { useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, Lock, Plus, RefreshCw, ShieldCheck, Undo2, Warehouse } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetInventoryBatchQueryKey, getListInventoryBatchesQueryKey, getListRecordsQueryKey,
  useAdjustInventoryBatch, useApplyInventoryBatch, useGetInventoryBatch,
  useListInventoryBatches, useListInventoryLookups, useListRecords,
  useRecallInventoryBatch, useReceiveInventoryBatch, useReleaseInventoryBatch,
  type InventoryBatchState, type InventoryUnit,
} from '@workspace/api-client-react';
import type { InventoryBatch, InventoryBatchDetail, InventoryLookups, InventoryMovement } from '@workspace/api-client-react';
import { AppHeading } from '@/components/app-shell';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage, errorStatus, formatDate, useSeo } from '@/lib/brand';
import { InventoryEvidencePanel } from './inventory-evidence';

const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50';
const outlineClass = 'inline-flex items-center justify-center gap-2 rounded-full border border-border px-4 py-2.5 text-sm font-semibold text-emerald hover:bg-secondary disabled:opacity-50';
type Action = 'receive' | 'release' | 'adjustment' | 'recall' | 'application' | null;
type TaskRecord = { id: string; title: string; farmId: string | null; treeId: string | null; data: Record<string, unknown> };

const numberText = (units: number, unit: InventoryUnit) =>
  `${units.toLocaleString('en-IN')} ${unit === 'item' ? (units === 1 ? 'item' : 'items') : unit}`;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function InventoryLedgerPage() {
  const queryClient = useQueryClient();
  const [farmId, setFarmId] = useState('');
  const [state, setState] = useState<InventoryBatchState | ''>('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [action, setAction] = useState<Action>(null);
  const [failure, setFailure] = useState('');
  const [form, setForm] = useState({
    farmId: '', productId: '', batchNumber: '', supplier: '', receivedDate: today(),
    expiresDate: '', unit: 'g' as InventoryUnit, receivedUnits: '',
    sourceReference: '', deltaUnits: '', taskId: '', approvedUseCode: '', units: '',
    reason: '', evidenceReference: '',
  });
  const lookups = useListInventoryLookups();
  const listParams = useMemo(() => ({
    page: 1, ...(farmId ? { farmId } : {}), ...(state ? { state } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  }), [farmId, state, search]);
  const batches = useListInventoryBatches(listParams, { query: { enabled: lookups.isSuccess, queryKey: getListInventoryBatchesQueryKey(listParams) } });
  const detail = useGetInventoryBatch(selectedId, { query: { enabled: Boolean(selectedId), queryKey: getGetInventoryBatchQueryKey(selectedId) } });
  const tasks = useListRecords('tasks', { status: 'in-progress', page: 1 }, {
    query: { enabled: action === 'application' && Boolean(selectedId), queryKey: getListRecordsQueryKey('tasks', { status: 'in-progress', page: 1 }) },
  });
  const current = detail.data?.item;
  const receive = useReceiveInventoryBatch();
  const release = useReleaseInventoryBatch();
  const adjust = useAdjustInventoryBatch();
  const recall = useRecallInventoryBatch();
  const apply = useApplyInventoryBatch();
  const pending = receive.isPending || release.isPending || adjust.isPending || recall.isPending || apply.isPending;
  const canReceive = Boolean(lookups.data?.canReceive && lookups.data.farms.length && lookups.data.products.length);
  const canReview = Boolean(lookups.data?.canReview);
  const canApply = Boolean(lookups.data?.canApply);
  const selectedTask = (tasks.data?.items ?? []).find(task => task.id === form.taskId) as TaskRecord | undefined;

  useSeo('Farm inventory ledger', 'Trace approved products from quarantined receipt through release, task-linked application and recall.');

  function refresh(batchId?: string) {
    void queryClient.invalidateQueries({ queryKey: getListInventoryBatchesQueryKey(listParams) });
    if (batchId) void queryClient.invalidateQueries({ queryKey: getGetInventoryBatchQueryKey(batchId) });
  }
  function change<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm(currentForm => ({ ...currentForm, [key]: value }));
  }
  function openAction(nextAction: Action) {
    setFailure('');
    setForm(currentForm => ({
      ...currentForm,
      farmId: farmId || lookups.data?.farms[0]?.id || '',
      productId: lookups.data?.products[0]?.id || '',
      receivedDate: today(), expiresDate: '', unit: 'g', receivedUnits: '',
      sourceReference: '', deltaUnits: '', taskId: '', approvedUseCode: '',
      units: '', reason: '', evidenceReference: '',
    }));
    setAction(nextAction);
  }
  function onSuccess(batch: InventoryBatch | InventoryBatchDetail) {
    setAction(null); setSelectedId(batch.id); setFailure('');
    refresh(batch.id);
  }
  function onError(error: unknown) { setFailure(errorMessage(error)); }

  function submitAction() {
    if (!action) return;
    setFailure('');
    if (action === 'receive') {
      receive.mutate({ data: {
        farmId: form.farmId, productId: form.productId, batchNumber: form.batchNumber.trim(),
        supplier: form.supplier.trim(), receivedDate: form.receivedDate, expiresDate: form.expiresDate,
        unit: form.unit, receivedUnits: Number(form.receivedUnits), sourceReference: form.sourceReference.trim(),
      } }, { onSuccess: result => onSuccess(result.item), onError });
      return;
    }
    if (!current) return;
    const actionData = { reason: form.reason.trim(), evidenceReference: form.evidenceReference.trim() };
    if (action === 'release') release.mutate({ batchId: current.id, data: actionData }, { onSuccess: result => onSuccess(result.item), onError });
    else if (action === 'adjustment') adjust.mutate({
      batchId: current.id, data: { ...actionData, deltaUnits: -Math.abs(Number(form.deltaUnits)) },
    }, { onSuccess: result => onSuccess(result.item), onError });
    else if (action === 'recall') recall.mutate({ batchId: current.id, data: actionData }, { onSuccess: result => onSuccess(result.item), onError });
    else if (action === 'application' && selectedTask?.data.recommendationId) {
      apply.mutate({ batchId: current.id, data: {
        taskId: selectedTask.id, recommendationId: String(selectedTask.data.recommendationId),
        approvedUseCode: form.approvedUseCode, units: Number(form.units),
        idempotencyKey: crypto.randomUUID(), ...actionData,
      } }, { onSuccess: result => onSuccess(result.item), onError });
    }
  }

  if (lookups.isError) {
    return errorStatus(lookups.error) === 403
      ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Inventory access required" body="A farm manager grants inventory access for an assigned farm." />
      : <ErrorState message={errorMessage(lookups.error)} onRetry={() => lookups.refetch()} />;
  }

  return <div className="space-y-7">
    <AppHeading eyebrow="Farm operations" title="Inventory ledger">
      {canReceive && <button type="button" onClick={() => openAction('receive')} className={buttonClass} data-testid="button-receive-inventory"><Plus className="h-4 w-4" />Receive a batch</button>}
    </AppHeading>
    <p className="-mt-5 max-w-3xl text-sm leading-relaxed text-muted-foreground">
      Supplier batches begin in quarantine. A different farm manager must verify the source before release. Every later adjustment, approved application and recall stays in the movement history.
    </p>
    <div className="rounded-2xl border border-leaf/30 bg-leaf/5 p-4 text-sm leading-relaxed text-muted-foreground">
      <p className="font-semibold text-emerald">Product safety and source records</p>
      <p className="mt-1">Only independently approved products with explicit approved-use codes can be applied. Expired or recalled batches are blocked. Source fields are references only; they do not upload or verify safety documents.</p>
    </div>
    {lookups.data && !canReceive && !canApply && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
      This ledger is read-only for your current access. Stock changes require a farm-scoped role and recent second-factor verification. <a href="/api/auth/step-up" className="font-semibold text-emerald underline">Verify your second factor</a> or ask an administrator to review your access.
    </p>}
    {lookups.data && lookups.data.products.length === 0 && canReceive && <p className="rounded-xl border border-harvest/30 bg-harvest/5 p-4 text-sm text-muted-foreground">
      No product is ready for receiving. Add approved-use codes and a safety-document reference to a product, then have an administrator approve it.
    </p>}

    <div className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3">
      <div><Label htmlFor="inventory-filter-farm">Farm</Label><select id="inventory-filter-farm" value={farmId} onChange={event => { setFarmId(event.target.value); setSelectedId(''); }} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-inventory-farm">
        <option value="">All assigned farms</option>{(lookups.data?.farms ?? []).map(farm => <option key={farm.id} value={farm.id}>{farm.name}</option>)}
      </select></div>
      <div><Label htmlFor="inventory-filter-state">Batch status</Label><select id="inventory-filter-state" value={state} onChange={event => setState(event.target.value as InventoryBatchState | '')} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-inventory-state">
        <option value="">All states</option><option value="quarantined">Quarantined</option><option value="available">Released</option><option value="recalled">Recalled</option><option value="depleted">Depleted</option>
      </select></div>
      <div><Label htmlFor="inventory-search">Search batch or supplier</Label><Input id="inventory-search" value={search} onChange={event => setSearch(event.target.value)} className="mt-1.5 bg-background" maxLength={120} data-testid="input-inventory-search" /></div>
    </div>

    {batches.isError ? <ErrorState message={errorMessage(batches.error)} onRetry={() => batches.refetch()} />
      : batches.isLoading ? <div className="space-y-2">{[0, 1, 2].map(item => <Skeleton key={item} className="h-20 rounded-xl" />)}</div>
        : batches.data?.items.length ? <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <section className="space-y-2" aria-label="Inventory batches">
            {batches.data.items.map(batch => <button type="button" key={batch.id} onClick={() => { setSelectedId(batch.id); setAction(null); setFailure(''); }} className={`w-full rounded-xl border p-4 text-left transition-colors ${selectedId === batch.id ? 'border-emerald bg-secondary/50' : 'border-border bg-card hover:border-leaf'}`} data-testid={`row-inventory-batch-${batch.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-emerald">{batch.productName} · {batch.batchNumber}</span><StatusPill status={batch.state} /></div>
              <p className="mt-1 text-xs text-muted-foreground">{batch.farmName} · {batch.supplier} · Expires {formatDate(batch.expiresDate)}</p>
              {batch.expiresDate < today() && <p className="mt-1 text-xs font-semibold text-destructive">Expired · applications blocked</p>}
              <p className="mt-3 text-sm">{numberText(batch.remainingUnits, batch.unit)} remaining of {numberText(batch.receivedUnits, batch.unit)}</p>
            </button>)}
          </section>
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            {detail.isError ? <ErrorState message={errorMessage(detail.error)} onRetry={() => detail.refetch()} />
              : detail.isLoading || !current ? <EmptyState icon={<Warehouse className="h-6 w-6" />} title="Choose an inventory batch" body="Select a batch to inspect its stock controls and full movement history." />
                : <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><p className="eyebrow text-leaf">{current.farmName} · {current.batchNumber}</p><h2 className="mt-2 font-display text-2xl text-emerald">{current.productName}</h2><p className="mt-1 text-sm text-muted-foreground">{current.supplier} · source {current.sourceReference}</p></div>
                    <StatusPill status={current.state} />
                  </div>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <Metric label="Available stock" value={numberText(current.remainingUnits, current.unit)} />
                    <Metric label="Expiry date" value={formatDate(current.expiresDate)} />
                    <Metric label="Received" value={`${numberText(current.receivedUnits, current.unit)} · ${formatDate(current.receivedDate)}`} />
                    <Metric label="Source entered by" value={current.receivedByName} />
                  </div>
                  <div className="mt-5">
                    <p className="text-sm font-semibold text-emerald">Approved-use codes</p>
                    <div className="mt-2 flex flex-wrap gap-2">{current.approvedUseCodes.map(code => <span key={code} className="rounded-full bg-secondary px-3 py-1 text-xs font-mono">{code}</span>)}</div>
                  </div>
                  <InventoryEvidencePanel
                    batchId={current.id}
                    evidence={current.evidence}
                    canUpload={canReceive && current.state === 'quarantined'}
                  />
                  {canReview && current.state === 'quarantined' && <div className="mt-5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => openAction('release')} disabled={current.evidence.some(item => item.status === 'pending') || !current.evidence.some(item => item.status === 'ready')} className={buttonClass} data-testid="button-release-inventory"><ShieldCheck className="h-4 w-4" />Release after review</button>
                  </div>}
                  {canReview && !['recalled', 'depleted'].includes(current.state) && <div className="mt-5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => openAction('adjustment')} className={outlineClass} data-testid="button-adjust-inventory"><Undo2 className="h-4 w-4" />Record a stock loss</button>
                    <button type="button" onClick={() => openAction('recall')} className={outlineClass} data-testid="button-recall-inventory"><AlertTriangle className="h-4 w-4" />Recall batch</button>
                  </div>}
                  {canApply && current.state === 'available' && current.remainingUnits > 0 && <button type="button" onClick={() => openAction('application')} className={`${buttonClass} mt-5`} data-testid="button-apply-inventory"><ClipboardList className="h-4 w-4" />Record approved task application</button>}
                  {action && lookups.data && <ActionForm
                    action={action} form={form} lookups={lookups.data} tasks={tasks.data?.items as TaskRecord[] | undefined}
                    tasksLoading={tasks.isLoading} tasksFailure={tasks.isError ? errorMessage(tasks.error) : ''}
                    pending={pending} failure={failure} batch={current}
                    onChange={change} onSubmit={submitAction} onCancel={() => { setAction(null); setFailure(''); }}
                  />}
                  {failure && !action && <p role="alert" className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive" data-testid="text-inventory-error">{failure}</p>}
                  <div className="mt-7">
                    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-emerald">Movement history</h3><button type="button" onClick={() => refresh(current.id)} className="rounded-full p-2 text-muted-foreground hover:bg-secondary" aria-label="Refresh movement history" data-testid="button-refresh-inventory"><RefreshCw className="h-4 w-4" /></button></div>
                    <ol className="mt-3 space-y-3">
                      {current.movements.map(movement => <Movement key={movement.id} movement={movement} unit={current.unit} />)}
                    </ol>
                  </div>
                </>}
          </section>
        </div> : <EmptyState icon={<Warehouse className="h-6 w-6" />} title="No inventory batches recorded" body="Receive a supplier batch into quarantine to start an auditable stock record." />}
  </div>;
}

export function ActionForm({ action, form, lookups, tasks, tasksLoading, tasksFailure, pending, failure, batch, onChange, onSubmit, onCancel }: {
  action: Exclude<Action, null>;
  form: { farmId: string; productId: string; batchNumber: string; supplier: string; receivedDate: string; expiresDate: string; unit: InventoryUnit; receivedUnits: string; sourceReference: string; deltaUnits: string; taskId: string; approvedUseCode: string; units: string; reason: string; evidenceReference: string };
  lookups: InventoryLookups; tasks?: TaskRecord[]; tasksLoading: boolean; tasksFailure: string; pending: boolean; failure: string; batch?: InventoryBatchDetail;
  onChange: <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => void; onSubmit: () => void; onCancel: () => void;
}) {
  const selectedTask = tasks?.find(task => task.id === form.taskId);
  const linkedTask = selectedTask?.data.recommendationId;
  const receiveReady = action !== 'receive' || Boolean(form.farmId && form.productId && form.batchNumber.trim().length >= 2 &&
    form.supplier.trim().length >= 2 && form.receivedDate && form.expiresDate && Number(form.receivedUnits) > 0 && form.sourceReference.trim().length >= 2);
  const actionReady = action === 'receive' || Boolean(form.reason.trim().length >= 5 && form.evidenceReference.trim().length >= 2);
  const specialReady = action !== 'adjustment' || Number(form.deltaUnits) > 0;
  const applyReady = action !== 'application' || Boolean(linkedTask && form.approvedUseCode && Number(form.units) > 0);
  return <form onSubmit={event => { event.preventDefault(); onSubmit(); }} className="mt-6 space-y-4 rounded-2xl border border-leaf/30 bg-leaf/5 p-4" data-testid={`form-inventory-${action}`}>
    <div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-emerald">{action === 'receive' ? 'Receive supplier batch' : action === 'release' ? 'Independent batch release' : action === 'adjustment' ? 'Record a verified stock loss' : action === 'recall' ? 'Recall stock batch' : 'Record approved product use'}</h3><button type="button" onClick={onCancel} className="text-xs font-semibold text-muted-foreground">Cancel</button></div>
    {action === 'receive' ? <>
      <div><Label htmlFor="inventory-receive-farm">Assigned farm</Label><select id="inventory-receive-farm" value={form.farmId} onChange={event => onChange('farmId', event.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" required data-testid="select-receive-farm">
        <option value="">Choose farm</option>{lookups.farms.map(farm => <option key={farm.id} value={farm.id}>{farm.name}</option>)}
      </select></div>
      <div><Label htmlFor="inventory-receive-product">Approved product</Label><select id="inventory-receive-product" value={form.productId} onChange={event => onChange('productId', event.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" required data-testid="select-receive-product">
        <option value="">Choose product</option>{lookups.products.map(product => <option key={product.id} value={product.id}>{product.name} · {product.approvedUseCodes.join(', ')}</option>)}
      </select></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Supplier batch number" id="inventory-batch-number" value={form.batchNumber} onChange={value => onChange('batchNumber', value)} testId="input-inventory-batch-number" />
        <Field label="Supplier" id="inventory-supplier" value={form.supplier} onChange={value => onChange('supplier', value)} testId="input-inventory-supplier" />
        <Field label="Received date" id="inventory-received-date" type="date" value={form.receivedDate} onChange={value => onChange('receivedDate', value)} testId="input-inventory-received-date" />
        <Field label="Expiry date" id="inventory-expires-date" type="date" value={form.expiresDate} onChange={value => onChange('expiresDate', value)} testId="input-inventory-expires-date" />
        <Field label="Received quantity (smallest unit)" id="inventory-received-units" type="number" value={form.receivedUnits} onChange={value => onChange('receivedUnits', value)} testId="input-inventory-received-units" />
        <div><Label htmlFor="inventory-unit">Unit</Label><select id="inventory-unit" value={form.unit} onChange={event => onChange('unit', event.target.value as InventoryUnit)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-inventory-unit"><option value="g">g</option><option value="ml">ml</option><option value="item">item</option></select></div>
      </div>
      <Field label="Invoice or source reference" id="inventory-source-reference" value={form.sourceReference} onChange={value => onChange('sourceReference', value)} testId="input-inventory-source-reference" />
    </> : <>
      {action === 'adjustment' && <Field label="Verified loss quantity (positive number; stock is reduced)" id="inventory-adjust-loss" type="number" value={form.deltaUnits} onChange={value => onChange('deltaUnits', value)} testId="input-inventory-adjust-loss" />}
      {action === 'application' && <>
        {tasksLoading && <Skeleton className="h-10" />}
        {tasksFailure && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{tasksFailure}</p>}
        <div><Label htmlFor="inventory-task">In-progress task linked to an approved recommendation</Label><select id="inventory-task" value={form.taskId} onChange={event => onChange('taskId', event.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-inventory-task">
          <option value="">Choose assigned task</option>{(tasks ?? []).filter(task => task.data.recommendationId).map(task => <option key={task.id} value={task.id}>{task.title} · recommendation linked</option>)}
        </select></div>
        {form.taskId && !linkedTask ? <p className="text-xs text-muted-foreground">This task has no linked recommendation. Link an in-progress task to an approved recommendation before applying stock.</p>
          : !form.taskId && !tasksLoading && !tasksFailure && !(tasks ?? []).some(task => task.data.recommendationId)
            ? <p className="text-xs text-muted-foreground">No eligible task is assigned to you. An in-progress task must link to an approved recommendation before stock can be applied.</p>
            : linkedTask ? <p className="text-xs text-muted-foreground">The task is linked to its approved recommendation. The server checks the product and permitted quantity before recording use.</p> : null}
        <div><Label htmlFor="inventory-approved-use">Approved use</Label><select id="inventory-approved-use" value={form.approvedUseCode} onChange={event => onChange('approvedUseCode', event.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-inventory-use">
          <option value="">Choose approved use</option>{(batch?.approvedUseCodes ?? []).map(code => <option key={code} value={code}>{code}</option>)}
        </select></div>
        <Field label={`Quantity (${batch?.unit ?? 'unit'})`} id="inventory-apply-units" type="number" value={form.units} onChange={value => onChange('units', value)} testId="input-inventory-apply-units" />
      </>}
      <Field label="Reason" id="inventory-action-reason" value={form.reason} onChange={value => onChange('reason', value)} testId="input-inventory-action-reason" />
      <Field label="Evidence or source reference" id="inventory-action-evidence" value={form.evidenceReference} onChange={value => onChange('evidenceReference', value)} testId="input-inventory-action-evidence" />
    </>}
    {failure && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive" data-testid="text-inventory-action-error">{failure}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={pending || !receiveReady || !actionReady || !specialReady || !applyReady} className={buttonClass} data-testid="button-save-inventory-action">
        {pending ? 'Saving…' : action === 'receive' ? 'Receive into quarantine' : action === 'release' ? 'Release batch' : action === 'adjustment' ? 'Append stock loss' : action === 'recall' ? 'Recall batch' : 'Record application'}
      </button>
      <button type="button" onClick={onCancel} className={outlineClass}>Cancel</button>
    </div>
  </form>;
}

function Field({ label, id, type = 'text', value, onChange, testId }: {
  label: string; id: string; type?: string; value: string; onChange: (value: string) => void; testId: string;
}) {
  return <div><Label htmlFor={id}>{label}</Label><Input id={id} type={type} value={value} onChange={event => onChange(event.target.value)} className="mt-1 bg-background" required min={type === 'number' ? '1' : undefined} step={type === 'number' ? '1' : undefined} data-testid={testId} /></div>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-border bg-background p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold text-emerald">{value}</p></div>;
}
function Movement({ movement, unit }: { movement: InventoryMovement; unit: InventoryUnit }) {
  const message = movement.type === 'received' ? `+${numberText(movement.deltaUnits, unit)} received`
    : movement.type === 'application' ? `${numberText(-movement.deltaUnits, unit)} applied`
      : movement.type === 'adjustment' ? `${numberText(-movement.deltaUnits, unit)} adjusted out`
        : movement.type === 'released' ? 'Released after review' : 'Batch recalled';
  return <li className="rounded-xl border border-border p-3" data-testid={`row-inventory-movement-${movement.id}`}>
    <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-emerald">{message}</p><span className="text-xs text-muted-foreground">#{movement.sequence}</span></div>
    <p className="mt-1 text-xs text-muted-foreground">{formatDate(movement.createdAt)} · {movement.actorName}</p>
    <p className="mt-2 text-sm">{movement.reason}</p>
    <p className="mt-1 text-xs text-muted-foreground">Reference: {movement.evidenceReference}{movement.taskId ? ` · Task ${movement.taskId.slice(0, 8)}` : ''}</p>
  </li>;
}
