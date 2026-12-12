import { useState } from 'react';
import { Link } from 'wouter';
import { Download, LayoutGrid, Loader2, Lock, TableProperties } from 'lucide-react';
import { getGetOperationsReportQueryKey, useGetOperationsReport, useExportOperationsReport, type OperationsMetric } from '@workspace/api-client-react';
import { AppShell, AppHeading } from '@/components/app-shell';
import { EmptyState, ErrorState } from '@/components/site/bits';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { errorMessage, errorStatus, formatPaise, useSeo } from '@/lib/brand';

function value(m: OperationsMetric) {
  if (m.value === null) return 'Not recorded';
  if (m.unit === 'paise') return formatPaise(m.value);
  if (m.unit === 'grams') return `${m.value.toLocaleString('en-IN')} g · ${(m.value / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;
  return `${m.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}${m.unit === 'percent' ? '%' : m.unit === 'hours' ? ' h' : ''}`;
}
export default function ReportsPage() {
  const [mode, setMode] = useState<'live' | 'test'>('live');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filters, setFilters] = useState<{ mode: 'live' | 'test'; from?: string; to?: string }>({ mode: 'live' });
  const [exporting, setExporting] = useState(false);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState('');
  const { data, isLoading, isError, error, refetch } = useGetOperationsReport(filters, { query: { queryKey: getGetOperationsReportQueryKey(filters), refetchInterval: 60_000 } });
  const exportReport = useExportOperationsReport();
  useSeo('Operations reports', 'Permission-scoped inventory, field work, support and payment metrics with auditable CSV exports.');
  const groups = [...new Set(data?.metrics.map(m => m.group) ?? [])];
  const download = () => {
    setFailure('');
    exportReport.mutate({ data: { ...filters, reason } }, {
      onSuccess: result => {
        const url = URL.createObjectURL(new Blob([result.csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a'); link.href = url; link.download = result.filename;
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        setExporting(false); setReason('');
      },
      onError: e => setFailure(errorMessage(e)),
    });
  };
  return <AppShell zone="Operations" nav={[{ href: '/workspace', label: 'Workspace', icon: LayoutGrid }, { href: '/manage/reports', label: 'Reports', icon: TableProperties }]} footerLink={<Link href="/portal" className="px-3 text-sm text-harvest">Customer portal</Link>}>
    <AppHeading eyebrow="Recorded activity" title="Operations reports">
      {data && <button onClick={() => setExporting(true)} className="inline-flex items-center gap-2 rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald"><Download className="h-4 w-4" />Export CSV</button>}
    </AppHeading>
    <form className="mb-8 flex flex-wrap items-end gap-4 rounded-2xl border border-border bg-card p-5" onSubmit={e => { e.preventDefault(); setFilters({ mode, ...(from ? { from } : {}), ...(to ? { to } : {}) }); }}>
      <div><Label htmlFor="report-mode">Payment environment</Label><select id="report-mode" value={mode} onChange={e => setMode(e.target.value as 'live' | 'test')} className="mt-2 block h-10 rounded-md border border-input bg-background px-3 text-sm"><option value="live">Live payments</option><option value="test">Non-live payments</option></select></div>
      <div><Label htmlFor="report-from">From</Label><Input className="mt-2" id="report-from" type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
      <div><Label htmlFor="report-to">Through</Label><Input className="mt-2" id="report-to" type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></div>
      <button className="h-10 rounded-full bg-emerald px-5 text-sm font-semibold text-ivory">Apply filters</button>
    </form>
    {isError ? errorStatus(error) === 403 ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Reporting access required" body="Your role does not have access to operational reports." /> : <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? <Skeleton className="h-96" /> : data && <>
      <p className="mb-5 text-sm text-muted-foreground">Showing only metrics your role can access. {data.mode === 'test' ? 'Payment figures are non-live and do not represent real collections.' : 'Payment figures exclude all non-live transactions.'} Refreshed {new Date(data.generatedAt).toLocaleString('en-IN')}.</p>
      <div className="space-y-8">{groups.map(group => <section key={group}>
        <h2 className="mb-4 font-display text-2xl text-emerald">{group}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.metrics.filter(m => m.group === group).map(m => <div key={m.key} className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">{m.label}</p><p className="mt-2 font-display text-3xl text-emerald">{value(m)}</p><p className="mt-3 text-xs leading-relaxed text-muted-foreground">{m.definition}</p>
        </div>)}</div>
      </section>)}</div>
      <section className="mt-8 rounded-2xl bg-secondary/60 p-5"><h2 className="font-semibold text-emerald">How to read these figures</h2><ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">{data.limitations.map(note => <li key={note}>{note}</li>)}</ul></section>
    </>}
    <Dialog open={exporting} onOpenChange={setExporting}><DialogContent>
      <DialogHeader><DialogTitle>Export authorized metrics</DialogTitle><DialogDescription>This downloads aggregate metrics without customer contact data. Exports require a recent second factor and are recorded in the audit trail.</DialogDescription></DialogHeader>
      <Label htmlFor="report-reason">Reason for export</Label><Input id="report-reason" maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} />
      {failure && <p role="alert" className="text-sm text-destructive">{failure} <a href="/api/auth/step-up" className="underline">Verify second factor</a></p>}
      <button disabled={exportReport.isPending || reason.trim().length < 5} onClick={download} className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-5 py-3 text-sm font-semibold text-ivory disabled:opacity-50">{exportReport.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download CSV</button>
    </DialogContent></Dialog>
  </AppShell>;
}
