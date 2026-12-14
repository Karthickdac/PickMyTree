import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  getGetCustomerDashboardQueryKey, getGetWorkspaceSummaryQueryKey, getListRecordsQueryKey,
  useCreateRecord, useListRecords, useListTaskAssignees, useListExpertAssignees, useUpdateRecord, type Field, type Module, type PlatformRecord,
} from '@workspace/api-client-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { errorMessage, formatDate, humanize } from '@/lib/brand';
import { StatusPill } from '@/components/site/bits';
import {
  loadFieldTaskTransitionDraft, removeFieldTaskTransitionDraft, saveFieldTaskTransitionDraft,
  type FieldTaskTransitionDraft,
} from '@/lib/field-task-transition-drafts';

type Values = Record<string, string | boolean>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINKS_FARM_TREE = new Set(['zones', 'trees', 'updates', 'tasks', 'assessments', 'recommendations', 'harvest', 'batches']);

export function useInvalidateRecords() {
  const qc = useQueryClient();
  return (module: string) => {
    qc.invalidateQueries({ queryKey: getListRecordsQueryKey(module).slice(0, 1) });
    qc.invalidateQueries({ queryKey: getGetWorkspaceSummaryQueryKey() });
    qc.invalidateQueries({ queryKey: getGetCustomerDashboardQueryKey() });
  };
}

function initialValues(fields: Field[], record?: PlatformRecord): Values {
  const v: Values = { title: record?.title ?? '', farmId: record?.farmId ?? '', treeId: record?.treeId ?? '' };
  for (const f of fields) {
    const raw = record?.data?.[f.key];
    v[f.key] = f.type === 'boolean' ? raw === true : raw === undefined || raw === null ? '' : String(raw);
  }
  return v;
}

function toData(fields: Field[], v: Values) {
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    const val = v[f.key];
    if (f.type === 'boolean') data[f.key] = val === true;
    else if (val === '' || val === undefined) continue;
    else if (f.type === 'number') data[f.key] = Number(val);
    else data[f.key] = val;
  }
  return data;
}

function FieldInput({ field, value, onChange, assignees, assigneesLoading, assigneesError, assigneeKind = 'worker', taskFarm, linkedFarm, linkedTree, linkedZone, lockedReference, farmOptions = [], treeOptions = [], zoneOptions = [] }: {
  field: Field; value: string | boolean; onChange: (v: string | boolean) => void;
  assignees?: Array<{ id: string; displayName: string }>; assigneesLoading?: boolean; assigneesError?: string;
  assigneeKind?: 'worker' | 'agronomist';
  taskFarm?: boolean; linkedFarm?: boolean; linkedTree?: boolean; linkedZone?: boolean; lockedReference?: boolean;
  farmOptions?: PlatformRecord[]; treeOptions?: PlatformRecord[]; zoneOptions?: PlatformRecord[];
}) {
  const id = `field-${field.key}`;
  if (field.type === 'boolean') {
    return (
      <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background p-3">
        <Label htmlFor={id} className="font-normal">{field.label}</Label>
        <Switch id={id} checked={value === true} onCheckedChange={onChange} data-testid={`input-${field.key}`} />
      </div>
    );
  }
  if (field.key === 'assigneeId') {
    const roleLabel = assigneeKind === 'agronomist' ? 'agronomist' : 'farm worker';
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{field.label}</Label>
        <Select value={String(value) || undefined} onValueChange={onChange} disabled={assigneesLoading || !assignees?.length}>
          <SelectTrigger id={id} className="bg-background" data-testid={assigneeKind === 'agronomist' ? 'select-assessment-assignee' : 'select-task-assignee'}><SelectValue placeholder={assigneesLoading ? `Loading ${roleLabel}s…` : `Choose a ${roleLabel}`} /></SelectTrigger>
          <SelectContent>{(assignees ?? []).map(person => <SelectItem key={person.id} value={person.id}>{person.displayName}</SelectItem>)}</SelectContent>
        </Select>
        {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
        {assigneesError && <p role="alert" className="text-xs text-destructive">{assigneesError}</p>}
        {!assigneesLoading && !assigneesError && !assignees?.length && <p className="text-xs text-muted-foreground">No farm-scoped {roleLabel}s are available for this farm.</p>}
      </div>
    );
  }
  if (field.key === 'farmId' && linkedFarm) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{field.label}{field.required && <span className="text-harvest"> *</span>}</Label>
        <Select value={String(value) || undefined} onValueChange={onChange} disabled={lockedReference || !farmOptions.length}>
          <SelectTrigger id={id} className="bg-background" data-testid={taskFarm ? 'select-task-farm' : 'select-record-farm'}><SelectValue placeholder="Choose a farm" /></SelectTrigger>
          <SelectContent>{farmOptions.map(farm => <SelectItem key={farm.id} value={farm.id}>{farm.title}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    );
  }
  if (field.key === 'treeId' && linkedTree) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{field.label}{field.required && <span className="text-harvest"> *</span>}</Label>
        <Select value={String(value) || (taskFarm ? 'farm-wide' : field.required ? undefined : 'no-specific-tree')} onValueChange={v => onChange(['farm-wide', 'no-specific-tree'].includes(v) ? '' : v)}>
          <SelectTrigger id={id} className="bg-background" data-testid={taskFarm ? 'select-task-tree' : 'select-record-tree'}><SelectValue placeholder="Choose a tree" /></SelectTrigger>
          <SelectContent>
            {taskFarm && <SelectItem value="farm-wide">Farm-wide task</SelectItem>}
            {!taskFarm && !field.required && <SelectItem value="no-specific-tree">No specific tree</SelectItem>}
            {treeOptions.map(tree => <SelectItem key={tree.id} value={tree.id}>{tree.title}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    );
  }
  if (field.key === 'zoneCode' && linkedZone) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{field.label}{field.required && <span className="text-harvest"> *</span>}</Label>
        <Select value={String(value) || 'unmapped-zone'} onValueChange={v => onChange(v === 'unmapped-zone' ? '' : v)}>
          <SelectTrigger id={id} className="bg-background" data-testid="select-tree-zone"><SelectValue placeholder="Choose a verified farm zone" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="unmapped-zone">Unmapped · draft only</SelectItem>
            {zoneOptions.map(zone => <SelectItem key={zone.id} value={String(zone.data.zoneCode)}>{zone.title} · {String(zone.data.zoneCode)}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">Only independently approved zones on this farm can be selected. A tree cannot be newly listed without one.</p>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{field.label}{field.required && <span className="text-harvest"> *</span>}</Label>
      {field.type === 'textarea' ? (
        <Textarea id={id} rows={4} value={String(value)} onChange={(e) => onChange(e.target.value)} className="bg-background" data-testid={`input-${field.key}`} />
      ) : field.type === 'select' ? (
        <Select value={String(value) || undefined} onValueChange={onChange}>
          <SelectTrigger id={id} className="bg-background" data-testid={`select-${field.key}`}><SelectValue placeholder="Choose…" /></SelectTrigger>
          <SelectContent>{(field.options ?? []).map((o) => <SelectItem key={o} value={o}>{humanize(o)}</SelectItem>)}</SelectContent>
        </Select>
      ) : (
        <Input id={id} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} step="any" value={String(value)} onChange={(e) => onChange(e.target.value)} className="bg-background" data-testid={`input-${field.key}`} />
      )}
      {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
    </div>
  );
}

export function RecordFormDialog({ module, record, open, onOpenChange, titleLabel = 'Title' }: {
  module: Module; record?: PlatformRecord; open: boolean; onOpenChange: (o: boolean) => void; titleLabel?: string;
}) {
  const fieldsToEdit = module.key === 'tasks'
    ? module.fields.filter(field => !['evidenceIds', 'completionNotes'].includes(field.key))
    : module.fields;
  const [values, setValues] = useState<Values>(() => initialValues(fieldsToEdit, record));
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const create = useCreateRecord();
  const update = useUpdateRecord();
  const invalidate = useInvalidateRecords();
  const { toast } = useToast();
  const linkable = LINKS_FARM_TREE.has(module.key);
  const showsReferenceFields = linkable && !module.fields.some(field => field.key === 'farmId');
  const taskFarm = module.key === 'tasks';
  const linkedFarm = module.fields.some(field => field.key === 'farmId');
  const linkedTree = module.fields.some(field => field.key === 'treeId');
  const linkedZone = module.key === 'trees';
  const assigneeFarmId = String(values.farmId || record?.farmId || '');
  const farmsQuery = useListRecords('farms', { page: 1 }, { query: { enabled: linkedFarm, retry: false } });
  const treesQuery = useListRecords('trees', { page: 1 }, { query: { enabled: linkedTree && !!assigneeFarmId, retry: false } });
  const farmOptions = (farmsQuery.data?.items ?? []).filter(farm => farm.status !== 'archived');
  const treeOptions = (treesQuery.data?.items ?? []).filter(tree => tree.farmId === assigneeFarmId && !['archived', 'retired'].includes(tree.status));
  const zonesQuery = useListRecords('zones', { page: 1 }, { query: { enabled: module.key === 'trees' && !!assigneeFarmId, retry: false } });
  const zoneOptions = (zonesQuery.data?.items ?? []).filter(zone => zone.farmId === assigneeFarmId && zone.status === 'approved');
  const assigneesQuery = useListTaskAssignees({ farmId: assigneeFarmId }, {
    query: { enabled: module.key === 'tasks' && !!assigneeFarmId, retry: false },
  });
  const expertsQuery = useListExpertAssignees({ farmId: assigneeFarmId }, {
    query: { enabled: module.key === 'assessments' && !!assigneeFarmId, retry: false },
  });
  const assignmentQuery = module.key === 'assessments' ? expertsQuery : assigneesQuery;
  const pending = create.isPending || update.isPending;

  const submit = () => {
    setErr(null);
    const title = String(values.title).trim();
    if (title.length < 2) return setErr('Title needs at least 2 characters.');
    const missing = fieldsToEdit.find((f) => f.required && f.type !== 'boolean' && String(values[f.key]).trim() === '');
    if (missing) return setErr(`${missing.label} is required.`);
    const farmId = String(values.farmId).trim(); const treeId = String(values.treeId).trim();
    if ((farmId && !UUID.test(farmId)) || (treeId && !UUID.test(treeId))) return setErr('Farm and tree references must be valid record IDs.');
    const data = toData(fieldsToEdit, values);
    const done = () => { invalidate(module.key); toast({ title: record ? 'Record updated' : 'Record created' }); onOpenChange(false); };
    if (record) {
      if (reason.trim().length < 5) return setErr('Please give a reason of at least 5 characters.');
      update.mutate({ module: module.key, id: record.id, data: { version: record.version, reason: reason.trim(), title, data } }, { onSuccess: done, onError: (e) => setErr(errorMessage(e)) });
    } else {
      create.mutate({ module: module.key, data: { title, data, ...(linkable ? {
        farmId: farmId || String(data.farmId ?? '') || null,
        treeId: treeId || String(data.treeId ?? '') || null,
      } : {}) } }, { onSuccess: done, onError: (e) => setErr(errorMessage(e)) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-normal text-emerald">{record ? `Edit ${record.title}` : `New ${module.title.toLowerCase()}`}</DialogTitle>
          <DialogDescription>{module.description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="field-title">{titleLabel}<span className="text-harvest"> *</span></Label>
            <Input id="field-title" value={String(values.title)} onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))} className="bg-background" data-testid="input-title" />
          </div>
          {fieldsToEdit.map((f) => (
            <FieldInput key={f.key} field={f} value={values[f.key] ?? ''} onChange={(val) => setValues((v) => {
              if (f.key === 'farmId') return taskFarm
                ? ({ ...v, farmId: val, treeId: '', assigneeId: '' })
                : ({ ...v, farmId: val, treeId: '', zoneCode: '', ...(module.key === 'assessments' ? { assigneeId: '' } : {}) });
              if (f.key === 'zoneCode') {
                const selected = zoneOptions.find(zone => String(zone.data.zoneCode) === String(val));
                return { ...v, zoneCode: val, ...(selected ? { zone: selected.title } : {}) };
              }
              return { ...v, [f.key]: val };
            })}
              taskFarm={taskFarm} linkedFarm={linkedFarm} linkedTree={linkedTree} linkedZone={linkedZone} lockedReference={!!record}
              farmOptions={farmOptions} treeOptions={treeOptions} zoneOptions={zoneOptions}
              assignees={module.key === 'assessments' ? expertsQuery.data?.items : module.key === 'tasks' ? assigneesQuery.data?.items : undefined}
              assigneesLoading={['tasks', 'assessments'].includes(module.key) && assignmentQuery.isLoading}
              assigneesError={['tasks', 'assessments'].includes(module.key) && assignmentQuery.isError ? errorMessage(assignmentQuery.error) : undefined}
              assigneeKind={module.key === 'assessments' ? 'agronomist' : 'worker'} />
          ))}
          {showsReferenceFields && !record && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="field-farmId">Farm record ID (optional)</Label><Input id="field-farmId" value={String(values.farmId)} onChange={(e) => setValues((v) => ({ ...v, farmId: e.target.value }))} className="bg-background font-mono text-xs" data-testid="input-farm-id" /></div>
              <div className="space-y-1.5"><Label htmlFor="field-treeId">Tree record ID (optional)</Label><Input id="field-treeId" value={String(values.treeId)} onChange={(e) => setValues((v) => ({ ...v, treeId: e.target.value }))} className="bg-background font-mono text-xs" data-testid="input-tree-id" /></div>
            </div>
          )}
          {record && (
            <div className="space-y-1.5"><Label htmlFor="field-reason">Reason for change<span className="text-harvest"> *</span></Label><Textarea id="field-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="bg-background" data-testid="input-reason" /><p className="text-xs text-muted-foreground">Recorded in the audit trail.</p></div>
          )}
          {err && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="text-form-error">{err}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-full px-5 py-2.5 text-sm font-medium hover:bg-secondary" data-testid="button-cancel">Cancel</button>
            <button type="button" onClick={submit} disabled={pending} className="inline-flex items-center gap-2 rounded-full bg-emerald px-6 py-2.5 text-sm font-semibold text-ivory disabled:opacity-60" data-testid="button-save-record">
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}{record ? 'Save changes' : 'Create'}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TransitionDialog({ moduleKey, record, to, onClose, userId, onRefreshRecord }: {
  moduleKey: string; record: PlatformRecord; to: string | null; onClose: () => void;
  userId?: string; onRefreshRecord?: () => Promise<unknown>;
}) {
  const [reason, setReason] = useState('');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [offlineDraft, setOfflineDraft] = useState<FieldTaskTransitionDraft | null>(null);
  const [reviewedVersion, setReviewedVersion] = useState<number | null>(null);
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const update = useUpdateRecord();
  const invalidate = useInvalidateRecords();
  const { toast } = useToast();
  const isTaskTransition = moduleKey === 'tasks';
  const targetAllowed = !!to && !!record.allowedTransitions?.includes(to);
  const draftConflict = !!offlineDraft && (offlineDraft.baseVersion !== record.version ||
    offlineDraft.targetStatus !== to || !record.allowedTransitions?.includes(offlineDraft.targetStatus));

  useEffect(() => {
    const listener = () => setOnline(navigator.onLine);
    window.addEventListener('online', listener); window.addEventListener('offline', listener);
    return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener); };
  }, []);
  useEffect(() => {
    setReviewedVersion(null); setLocalMessage(null); setLocalError(null);
    if (!userId || !isTaskTransition || !to) { setOfflineDraft(null); return; }
    try {
      const draft = loadFieldTaskTransitionDraft(userId, record.id);
      setOfflineDraft(draft);
      setReason(draft?.reason ?? '');
    } catch {
      setOfflineDraft(null);
      setLocalError('The saved offline task change could not be read.');
    }
  }, [userId, isTaskTransition, record.id, to]);
  useEffect(() => { setReviewedVersion(null); }, [record.id, record.version]);

  const submit = () => {
    if (!to) return;
    if (!online) {
      if (!isTaskTransition || !userId) {
        setLocalError('Reconnect before changing this record.');
        return;
      }
      try {
        const draft = saveFieldTaskTransitionDraft(userId, record.id, record.version, to, reason);
        setOfflineDraft(draft);
        setLocalMessage('Saved on this device only. The task status has not changed on the server.');
        setLocalError(null);
      } catch (cause) { setLocalError(errorMessage(cause)); }
      return;
    }
    if (!targetAllowed) { setLocalError('Refresh the task. This status change is no longer allowed.'); return; }
    if (offlineDraft && offlineDraft.targetStatus !== to) { setLocalError('A different status change is saved for this task. Review or discard it first.'); return; }
    if (offlineDraft && draftConflict) { setLocalError('Review the current task and rebase the saved status change before syncing.'); return; }
    if (offlineDraft && reviewedVersion !== record.version) { setLocalError('Refresh the task and review its current details before syncing the saved change.'); return; }
    setLocalError(null);
    update.mutate({ module: moduleKey, id: record.id, data: { version: record.version, reason: reason.trim(), status: to } }, {
      onSuccess: () => {
        if (userId && isTaskTransition) removeFieldTaskTransitionDraft(userId, record.id);
        setOfflineDraft(null); invalidate(moduleKey); toast({ title: `Moved to ${humanize(to)}` }); setReason(''); onClose();
      },
    });
  };
  const refreshTask = async () => {
    if (!onRefreshRecord) return;
    setLocalError(null); setReviewedVersion(null);
    try {
      await onRefreshRecord();
      setReviewedVersion(record.version);
      setLocalMessage('Task refreshed. Review the current details before syncing.');
    } catch (cause) { setLocalError(errorMessage(cause)); }
  };
  const rebaseDraft = () => {
    if (!userId || !to || !targetAllowed || !offlineDraft) return;
    try {
      const draft = saveFieldTaskTransitionDraft(userId, record.id, record.version, to, offlineDraft.reason);
      setOfflineDraft(draft); setReason(draft.reason); setReviewedVersion(record.version);
      setLocalMessage('Saved change now matches the version you reviewed. Confirm to sync it.');
      setLocalError(null);
    } catch (cause) { setLocalError(errorMessage(cause)); }
  };
  const discardDraft = () => {
    if (!userId) return;
    try { removeFieldTaskTransitionDraft(userId, record.id); setOfflineDraft(null); setReason(''); setReviewedVersion(null); setLocalError(null); setLocalMessage('Saved offline status change discarded.'); }
    catch { setLocalError('The saved offline status change could not be removed.'); }
  };
  return (
    <Dialog open={!!to} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-normal text-emerald">Move to {to ? humanize(to) : ''}</DialogTitle>
          <DialogDescription>{record.title} · currently <span className="font-mono">{record.status}</span> · version {record.version}</DialogDescription>
        </DialogHeader>
        {offlineDraft && (
          <div className="space-y-2 rounded-xl border border-harvest/30 bg-harvest/5 p-4" data-testid="panel-offline-task-transition">
            <p className="text-sm font-semibold">Saved offline: {humanize(offlineDraft.targetStatus)} · version {offlineDraft.baseVersion}</p>
            <p className="text-xs text-muted-foreground">This is only a local request; the server task status has not changed.</p>
            {online && <>
              <button type="button" onClick={() => void refreshTask()} disabled={update.isPending || !onRefreshRecord} className="rounded-full border border-emerald px-3 py-1.5 text-xs font-semibold text-emerald" data-testid="button-refresh-offline-task-transition">Refresh task</button>
              {draftConflict && targetAllowed && offlineDraft.targetStatus === to && reviewedVersion === record.version &&
                <button type="button" onClick={rebaseDraft} className="ml-2 rounded-full border border-harvest px-3 py-1.5 text-xs font-semibold text-harvest" data-testid="button-rebase-offline-task-transition">Keep request on this version</button>}
            </>}
            {userId && <button type="button" onClick={discardDraft} className="ml-2 text-xs underline" data-testid="button-discard-offline-task-transition">Discard</button>}
          </div>
        )}
        {!online && isTaskTransition && <p className="rounded-xl bg-harvest/10 p-3 text-sm" role="status">Offline changes are saved on this device only. No task status is updated until you reconnect and confirm.</p>}
        <Label htmlFor="transition-reason">Reason (required, audited)</Label>
        <Textarea id="transition-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="input-transition-reason" />
        {localMessage && <p role="status" className="text-sm text-emerald">{localMessage}</p>}
        {(localError || update.isError) && <p className="text-sm text-destructive">{localError ?? errorMessage(update.error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-5 py-2.5 text-sm hover:bg-secondary" data-testid="button-cancel-transition">Cancel</button>
          <button type="button" onClick={submit} disabled={reason.trim().length < 5 || update.isPending || (!targetAllowed && online) || (!!offlineDraft && online && (draftConflict || reviewedVersion !== record.version))} className="inline-flex items-center gap-2 rounded-full bg-harvest px-6 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-confirm-transition">
            {update.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{!online && isTaskTransition ? 'Save offline' : offlineDraft ? 'Sync saved change' : 'Confirm'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RecordFields({ record, fields }: { record: PlatformRecord; fields?: Field[] }) {
  const entries = fields ? fields.map((f) => [f.label, record.data?.[f.key]] as const) : Object.entries(record.data ?? {}).map(([k, v]) => [humanize(k), v] as const);
  const shown = entries.filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">No details recorded.</p>;
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {shown.map(([label, v]) => (
        <div key={label}><dt className="eyebrow text-[10px] text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 whitespace-pre-line text-sm">{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'object' ? Object.entries(v as object).map(([a, b]) => `${humanize(a)}: ${String(b)}`).join(', ') : String(v)}</dd></div>
      ))}
    </dl>
  );
}

export function RecordRow({ record, onOpen }: { record: PlatformRecord; onOpen?: () => void }) {
  return (
    <button type="button" onClick={onOpen} disabled={!onOpen} className="flex w-full items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3.5 text-left transition-colors enabled:hover:border-leaf" data-testid={`row-record-${record.id}`}>
      <div className="min-w-0"><p className="truncate font-medium">{record.title}</p><p className="font-mono text-[11px] text-muted-foreground">{formatDate(record.createdAt)} · v{record.version}{record.assigneeName ? ` · Assigned to ${record.assigneeName}` : ''}</p></div>
      <StatusPill status={record.status} />
    </button>
  );
}
