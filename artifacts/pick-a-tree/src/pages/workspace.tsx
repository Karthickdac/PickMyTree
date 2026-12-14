import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'wouter';
import { ArrowLeft, Bell, ChevronLeft, ChevronRight, ClipboardList, FileClock, LayoutGrid, Lock, Pencil, Plus, Search, Tractor } from 'lucide-react';
import { getListRecordsQueryKey, useCreateRecord, useGetWorkspaceSummary, useListRecords, useListWorkspaceModules, type Module, type PlatformRecord, type RecordPage } from '@workspace/api-client-react';
import { AppHeading, AppShell, type NavItem } from '@/components/app-shell';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { RecordFields, RecordFormDialog, RecordRow, TransitionDialog } from '@/components/records';
import { ObservationEvidencePanel } from '@/components/records/observation-evidence';
import { AssessmentEvidencePanel } from '@/components/records/assessment-evidence';
import { ProductSafetyDocumentsPanel } from '@/components/records/product-safety-documents';
import { TreeIdentityQrPanel } from '@/components/records/tree-identity-qr';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { errorMessage, errorStatus, formatDate, humanize, useSeo } from '@/lib/brand';
import { SupportDesk } from '@/components/support/support-desk';
import { useGetMe } from '@workspace/api-client-react';
import { HarvestLedgerPage } from '@/components/harvest/harvest-ledger';
import { InventoryLedgerPage } from '@/components/inventory/inventory-ledger';
import { TaskEvidencePanel } from '@/components/field-tasks/task-evidence';
import { hasFieldTaskListCache, loadFieldTaskList, rememberedFieldTaskUser, rememberFieldTaskUser, saveFieldTaskList } from '@/lib/field-task-list-cache';
import { baselineContentForModule } from '@/lib/public-content';

function useOnlineStatus() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return online;
}

const OFFLINE_TASK_MODULE: Module = {
  key: 'tasks', title: 'Field tasks', description: 'Previously loaded assigned tasks. Refresh online before acting.',
  canCreate: false, fields: [
    { key: 'category', label: 'Task type', type: 'text', required: false },
    { key: 'dueDate', label: 'Due date', type: 'date', required: false },
    { key: 'instructions', label: 'Instructions', type: 'textarea', required: false },
  ], statuses: ['planned', 'assigned', 'accepted', 'in-progress', 'blocked', 'evidence-submitted', 'reviewed', 'completed', 'cancelled'],
};

function Overview({ modules }: { modules: Module[] }) {
  const { data, isLoading, isError, error, refetch } = useGetWorkspaceSummary();
  return (
    <>
      <AppHeading eyebrow="Operations workspace" title="Today on the farms" />
      {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {isLoading ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />) : data?.counts.map((c) => (
            <div key={c.label} className="rounded-2xl border border-border bg-card p-5" data-testid={`text-count-${c.label}`}>
              <p className="font-display text-5xl font-light text-emerald">{c.value}</p><p className="mt-1 text-sm text-muted-foreground">{c.label}</p>
            </div>
          ))}
        </div>
      )}
      <div className="mt-12 grid gap-10 lg:grid-cols-5">
        <section className="lg:col-span-3">
          <h2 className="mb-4 font-display text-2xl text-emerald">Modules you can access</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {modules.map((m) => (
              <Link key={m.key} href={`/workspace/${m.key}`} className="rounded-2xl border border-border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-leaf" data-testid={`link-module-${m.key}`}>
                <p className="font-semibold text-emerald">{m.title}</p><p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{m.description}</p>
              </Link>
            ))}
          </div>
        </section>
        <section className="lg:col-span-2">
          <h2 className="mb-4 font-display text-2xl text-emerald">Recent activity</h2>
          {isLoading ? <Skeleton className="h-40" /> : data && data.recent.length > 0 ? <div className="space-y-2">{data.recent.map((r) => <RecordRow key={r.id} record={r} />)}</div> : (
            <EmptyState icon={<FileClock className="h-6 w-6" />} title="No records yet." body="Activity appears as staff register farms, trees and tasks." />
          )}
        </section>
      </div>
    </>
  );
}

function ModuleView({ mod, userId, canGenerateTreeQr }: { mod: Module; userId?: string; canGenerateTreeQr: boolean }) {
  const online = useOnlineStatus();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [mineOnly, setMineOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<PlatformRecord | null>(null);
  const [editing, setEditing] = useState<PlatformRecord | null>(null);
  const [transition, setTransition] = useState<string | null>(null);
  const [offlineData, setOfflineData] = useState<RecordPage | null>(null);
  const [importingBaseline, setImportingBaseline] = useState(false);
  const [baselineMessage, setBaselineMessage] = useState<string | null>(null);
  const [baselineError, setBaselineError] = useState<string | null>(null);
  const createRecord = useCreateRecord();
  const queryClient = useQueryClient();
  useEffect(() => { const t = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [text]);
  const params = { page, ...(mineOnly ? { mine: true } : {}), ...(search ? { search } : {}), ...(status !== 'all' ? { status } : {}) };
  const listQueryKey = [...getListRecordsQueryKey(mod.key, params), userId ?? 'signed-out'];
  const { data, isLoading, isError, error, refetch } = useListRecords(mod.key, params, { query: { queryKey: listQueryKey } });
  useEffect(() => {
    setOfflineData(null);
    if (mod.key !== 'tasks' || !userId) return;
    if (data && !isError) {
      saveFieldTaskList(userId, { page: 1 }, data);
      return;
    }
    if (isError && ![401, 403].includes(errorStatus(error) ?? 0)) {
      setOfflineData(loadFieldTaskList(userId, { page: 1 }));
    }
  }, [userId, mod.key, data, isError, error, page, search, status]);
  useEffect(() => {
    if (mod.key !== 'assessments' && mineOnly) setMineOnly(false);
  }, [mod.key, mineOnly]);
  const displayData = data ?? offlineData;
  const canShowCachedTasks = mod.key === 'tasks' && !!displayData && ![401, 403].includes(errorStatus(error) ?? 0);
  useEffect(() => {
    if (selected && displayData) { const fresh = displayData.items.find((r) => r.id === selected.id); if (fresh && fresh.version !== selected.version) setSelected(fresh); }
  }, [displayData, selected]);
  const pages = displayData ? Math.max(1, Math.ceil(displayData.total / displayData.pageSize)) : 1;
  const baselineRecords = baselineContentForModule(mod.key);
  const existingTitles = new Set(displayData?.items.map((record) => record.title) ?? []);
  const missingBaseline = baselineRecords.filter((record) => !existingTitles.has(record.title));
  const canImportBaseline = mod.canCreate && baselineRecords.length > 0 && !!displayData && page === 1 && !search && status === 'all';

  const importBaseline = async () => {
    if (!online || importingBaseline || !missingBaseline.length) return;
    setImportingBaseline(true);
    setBaselineMessage(null);
    setBaselineError(null);
    let created = 0;
    try {
      for (const record of missingBaseline) {
        await createRecord.mutateAsync({ module: mod.key, data: record });
        created += 1;
      }
      setBaselineMessage(`Created ${created} unpublished draft${created === 1 ? '' : 's'}. Review each entry before publishing.`);
    } catch (cause) {
      setBaselineError(`Created ${created} draft${created === 1 ? '' : 's'} before the import stopped. Retry to add the remaining copy. ${errorMessage(cause)}`);
    } finally {
      await queryClient.invalidateQueries({ queryKey: getListRecordsQueryKey(mod.key).slice(0, 1) });
      setImportingBaseline(false);
    }
  };

  return (
    <>
      <Link href="/workspace" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-emerald" data-testid="link-workspace-back"><ArrowLeft className="h-4 w-4" />Overview</Link>
      <AppHeading eyebrow="Module" title={mod.title}>
        <div className="flex flex-wrap gap-2">
          {canImportBaseline && missingBaseline.length > 0 && <button type="button" onClick={() => void importBaseline()} disabled={!online || importingBaseline} className="inline-flex items-center gap-2 rounded-full border border-emerald px-4 py-2.5 text-sm font-semibold text-emerald disabled:opacity-50" data-testid="button-import-baseline">
            {importingBaseline ? 'Loading drafts…' : `Load ${mod.key === 'faqs' ? 'FAQ copy' : 'homepage copy'} as drafts`}
          </button>}
          {mod.canCreate && <button type="button" onClick={() => setCreating(true)} disabled={mod.key === 'tasks' && !online} className="inline-flex items-center gap-2 rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-new-record"><Plus className="h-4 w-4" />New draft</button>}
        </div>
      </AppHeading>
      <p className="-mt-6 mb-8 max-w-2xl text-muted-foreground">{mod.description}</p>
      {canImportBaseline && <div className="mb-5 space-y-2">
        <p className="text-sm text-muted-foreground">Starting copy is added as unpublished English and Tamil drafts. Review it before publishing to the public site.</p>
        {baselineMessage && <p role="status" className="text-sm text-emerald">{baselineMessage}</p>}
        {baselineError && <p role="alert" className="text-sm text-destructive">{baselineError}</p>}
      </div>}
      {mod.key === 'tasks' && displayData && (!online || isError) && canShowCachedTasks && <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-harvest/25 bg-harvest/5 px-4 py-3 text-sm text-muted-foreground" role="status" data-testid="banner-cached-task-list">
        <span>{online ? 'The latest refresh failed. Showing tasks loaded earlier.' : 'Offline: showing the task list saved on this device. Server refresh is required before any change is submitted.'}</span>
        <button type="button" onClick={() => void refetch()} disabled={!online} className="rounded-full border border-emerald px-3 py-1.5 text-xs font-semibold text-emerald disabled:opacity-50" data-testid="button-refresh-cached-tasks">Refresh tasks</button>
      </div>}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search titles" className="bg-card pl-9" data-testid="input-search-records" /></div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="bg-card sm:w-52" data-testid="select-status-filter"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All statuses</SelectItem>{mod.statuses.map((s) => <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {mod.key === 'assessments' && <label className="mb-5 inline-flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={mineOnly} onChange={event => { setMineOnly(event.target.checked); setPage(1); }}
          className="h-4 w-4 accent-emerald" data-testid="checkbox-my-assessments" />
        Show only assessments assigned to me
      </label>}
      {isError && !canShowCachedTasks ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading && !displayData ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div> : displayData && displayData.items.length > 0 ? (
        <>
          <div className="space-y-2">{displayData.items.map((r) => <RecordRow key={r.id} record={r} onOpen={() => setSelected(r)} />)}</div>
          <div className="mt-6 flex items-center justify-between text-sm text-muted-foreground">
            <span data-testid="text-records-total">{displayData.total} records</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-full border border-border p-2 disabled:opacity-40" aria-label="Previous" data-testid="button-prev-page"><ChevronLeft className="h-4 w-4" /></button>
              <span>{page} / {pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-full border border-border p-2 disabled:opacity-40" aria-label="Next" data-testid="button-next-page"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        </>
      ) : (
        <EmptyState icon={<ClipboardList className="h-6 w-6" />} title={search || status !== 'all' ? 'No matching records.' : `No ${mod.title.toLowerCase()} yet.`}
          body={mod.canCreate ? 'Start with a draft. Approvals and state changes are recorded with reasons.' : 'Your role can view this module but not create records here.'} />
      )}

      {creating && <RecordFormDialog module={mod} open={creating} onOpenChange={setCreating} />}
      {editing && <RecordFormDialog key={editing.id + editing.version} module={mod} record={editing} open={!!editing} onOpenChange={(o) => !o && setEditing(null)} />}
      {selected && <TransitionDialog moduleKey={mod.key} record={selected} to={transition} userId={userId}
        onRefreshRecord={async () => { await refetch(); }} onClose={() => setTransition(null)} />}

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {selected && (<>
            <SheetHeader><SheetTitle className="pr-6 font-display text-2xl font-normal text-emerald">{selected.title}</SheetTitle></SheetHeader>
            <div className="mt-2 flex flex-wrap items-center gap-3"><StatusPill status={selected.status} /><span className="font-mono text-xs text-muted-foreground">v{selected.version} · {formatDate(selected.createdAt)}</span></div>
             <div className="mt-6 rounded-2xl border border-border bg-card p-5">
               <RecordFields record={selected} fields={['tasks', 'assessments'].includes(mod.key) ? mod.fields.filter(field => !['evidenceIds', 'assigneeId'].includes(field.key)) : mod.fields} />
               {mod.key === 'assessments' && <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">Assigned agronomist: <span className="font-medium text-foreground">{selected.assigneeName ?? 'Assignment unavailable'}</span></p>}
             </div>
             {mod.key === 'updates' && <ObservationEvidencePanel key={`${userId ?? 'unknown'}:${selected.id}`} record={selected} />}
             {mod.key === 'assessments' && <AssessmentEvidencePanel key={`${userId ?? 'unknown'}:${selected.id}`} record={selected} />}
             {mod.key === 'products' && <ProductSafetyDocumentsPanel key={`${userId ?? 'unknown'}:${selected.id}`} record={selected} />}
              {mod.key === 'trees' && canGenerateTreeQr && <TreeIdentityQrPanel key={`${selected.id}:${selected.version}`} record={selected} />}
              {mod.key === 'tasks' && <TaskEvidencePanel key={`${userId ?? 'unknown'}:${selected.id}`} task={selected}
                userId={userId} onRefreshTask={async () => { await refetch(); }} />}
            {(selected.farmId || selected.treeId) && <p className="mt-3 break-all font-mono text-[11px] text-muted-foreground">{selected.farmId && `Farm ${selected.farmId}`} {selected.treeId && `· Tree ${selected.treeId}`}</p>}
            <div className="mt-6">
              <p className="eyebrow mb-3 text-muted-foreground">Next steps allowed</p>
              {selected.allowedTransitions && selected.allowedTransitions.length > 0 ? (
                <div className="flex flex-wrap gap-2">{selected.allowedTransitions.map((t) => (
                  <button key={t} type="button" onClick={() => setTransition(t)} className="rounded-full border border-emerald px-4 py-2 text-sm font-medium text-emerald hover:bg-emerald hover:text-ivory" data-testid={`button-transition-${t}`}>{humanize(t)}</button>
                ))}</div>
              ) : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="h-4 w-4" />No transitions available to your role, or this step is gated on a later milestone.</p>}
            </div>
            {mod.canCreate && <button type="button" onClick={() => setEditing(selected)} disabled={mod.key === 'tasks' && !online} className="mt-6 inline-flex items-center gap-2 rounded-full bg-secondary px-5 py-2.5 text-sm font-medium text-emerald disabled:opacity-50" data-testid="button-edit-record"><Pencil className="h-4 w-4" />Edit details</button>}
          </>)}
        </SheetContent>
      </Sheet>
    </>
  );
}

export default function WorkspacePage() {
  const { module: key } = useParams<{ module?: string }>();
  const { data: modules, isLoading, isError, error, refetch } = useListWorkspaceModules();
  const { data: me, isError: meIsError, error: meError } = useGetMe();
  const online = useOnlineStatus();
  const currentUserId = me?.id ?? (!online && ![401, 403].includes(errorStatus(meError) ?? 0) ? rememberedFieldTaskUser() : undefined);
  useEffect(() => { if (me?.id) rememberFieldTaskUser(me.id); }, [me?.id]);
  useSeo('Operations workspace', 'Staff workspace for farms, trees, tasks, harvest and support records.');
  const offlineTasksReady = !online && !!currentUserId
    && ![401, 403].includes(errorStatus(meError) ?? 0) && hasFieldTaskListCache(currentUserId);
  const nav: NavItem[] = [{ href: '/workspace', label: 'Overview', icon: LayoutGrid },
    { href: '/portal/notifications', label: 'My notifications', icon: Bell }, { href: '/manage/farms', label: 'Manage farms', icon: Tractor },
    { href: '/manage/reports', label: 'Reports', icon: ClipboardList },
    ...(me?.roles.some(r => ['administrator', 'super-administrator'].includes(r)) ? [{ href: '/manage/access', label: 'Staff access', icon: Lock }] : []),
    ...(modules ?? []).map((m) => ({ href: m.key === 'schemes' ? '/manage/schemes' : m.key === 'tickets' ? '/workspace/support' : `/workspace/${m.key}`, label: m.key === 'schemes' ? 'Customize schemes' : m.title, icon: ClipboardList })),
    ...(!modules && offlineTasksReady ? [{ href: '/workspace/tasks', label: 'Field tasks', icon: ClipboardList }] : [])];
  const mod = modules?.find((m) => m.key === key) ?? (key === 'tasks' && offlineTasksReady ? OFFLINE_TASK_MODULE : undefined);
  let body;
  if (isError && [401, 403].includes(errorStatus(error) ?? 0) || meIsError && [401, 403].includes(errorStatus(meError) ?? 0)) body = <EmptyState icon={<Lock className="h-6 w-6" />} title="Staff access required." body="Your account does not have an operations role. Roles are granted by a verified administrator." />;
  else if (isLoading && !modules && !offlineTasksReady) body = <Skeleton className="h-96" />;
  else if (isError && !modules && !offlineTasksReady) body = <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />;
  else if (key === 'support') body = <SupportDesk mode="staff" header={actions => <AppHeading eyebrow="Operations" title="Support desk">{actions}</AppHeading>} />;
  else if (!key) body = <Overview modules={modules ?? []} />;
  else if (!mod) body = <EmptyState icon={<Lock className="h-6 w-6" />} title="Module unavailable." body="It does not exist or your role cannot access it." />;
  else if (key === 'harvest') body = <HarvestLedgerPage />;
  else if (key === 'batches') body = <InventoryLedgerPage />;
  else body = <ModuleView key={mod.key} mod={mod} userId={currentUserId}
    canGenerateTreeQr={me?.roles.some(role => ['administrator', 'super-administrator', 'farm-manager'].includes(role)) === true} />;
  return <AppShell nav={nav} zone="Operations" footerLink={<Link href="/portal" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-harvest hover:bg-sidebar-accent" data-testid="link-to-portal">Customer portal</Link>}>
    {modules && (!online || isError) && ![401, 403].includes(errorStatus(error) ?? 0) && <p className="mx-auto mt-4 max-w-6xl rounded-xl border border-harvest/25 bg-harvest/5 px-4 py-3 text-sm text-muted-foreground" role="status">
      {online ? 'Showing the last loaded workspace because the latest refresh failed.' : 'Offline: showing the workspace already loaded in this session. Refresh when you reconnect.'}
    </p>}
    {body}
  </AppShell>;
}
