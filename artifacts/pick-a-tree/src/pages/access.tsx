import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, History, KeyRound, LayoutGrid, Loader2, Lock, Plus, Search, ShieldCheck, Users, X } from 'lucide-react';
import {
  getGetMeQueryKey, getListAccessAuditQueryKey, getListAccessReviewQueryKey, getListAccessUsersQueryKey, useChangeAccessGrant, useGetMe, useListAccessAudit, useListAccessReview, useListAccessUsers, useReviewAccessGrant,
  AccessGrantActionRole, type AccessGrantActionRole as Role, type AccessUser,
} from '@workspace/api-client-react';
import { AppHeading, AppShell, type NavItem } from '@/components/app-shell';
import { EmptyState, ErrorState } from '@/components/site/bits';
import { Pager } from '@/components/support/support-desk';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { errorMessage, errorStatus, formatDate, humanize, useSeo } from '@/lib/brand';

const OPERATIONAL: Role[] = ['administrator', 'farm-manager', 'farm-worker', 'agronomist', 'harvest-operator'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAV: NavItem[] = [{ href: '/workspace', label: 'Workspace', icon: LayoutGrid }, { href: '/manage/access', label: 'Access', icon: KeyRound }];

type Change = { user: AccessUser; action: 'grant' | 'revoke'; role?: Role; scope?: string };

function ChangeDialog({ change, onClose }: { change: Change | null; onClose: () => void }) {
  const [role, setRole] = useState<Role>(change?.role ?? 'support');
  const [scope, setScope] = useState(change?.scope ?? '*');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const mut = useChangeAccessGrant();
  const qc = useQueryClient();
  const { toast } = useToast();
  if (!change) return null;
  const operational = OPERATIONAL.includes(role);
  const scopeOk = scope === '*' || (operational && UUID_RE.test(scope));
  const ok = scopeOk && reason.trim().length >= 10;
  const submit = () => {
    setErr(null);
    mut.mutate({ data: { userId: change.user.id, role, scope, action: change.action, reason: reason.trim() } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
        qc.invalidateQueries({ queryKey: getListAccessAuditQueryKey() });
        qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
        toast({ title: change.action === 'grant' ? 'Role granted' : 'Role revoked', description: `${humanize(role)} for ${change.user.displayName}` });
        onClose();
      },
      onError: (e) => {
        const s = errorStatus(e);
        setErr(s === 401 || s === 403 ? `${errorMessage(e)} A Super Admin must verify a second factor before changing access. Another mobile OTP alone is not sufficient.` : errorMessage(e));
      },
    });
  };
  const revoke = change.action === 'revoke';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle className="font-display text-2xl font-normal text-emerald">{revoke ? 'Revoke role' : 'Grant role'}</DialogTitle>
          <DialogDescription>{change.user.displayName} <span className="block break-all font-mono text-[11px]">{change.user.id}</span></DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label>Role</Label>
            <Select value={role} disabled={revoke} onValueChange={(v) => { setRole(v as Role); if (!OPERATIONAL.includes(v as Role)) setScope('*'); }}>
              <SelectTrigger data-testid="select-grant-role"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.values(AccessGrantActionRole).map((r) => <SelectItem key={r} value={r}>{humanize(r)}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label htmlFor="grant-scope">Scope</Label>
            <Input id="grant-scope" value={scope} disabled={revoke || !operational} maxLength={36} onChange={(e) => setScope(e.target.value.trim())} className="font-mono text-xs" data-testid="input-grant-scope" />
            <p className="text-xs text-muted-foreground">{operational ? 'Use * for all farms, or one farm ID to limit access to that farm.' : 'This role is global and always uses *.'}</p>
            {!scopeOk && <p className="text-xs text-destructive">Scope must be * or a valid farm ID.</p>}</div>
          <div className="space-y-1.5"><Label htmlFor="grant-reason">Reason (recorded in audit)</Label><Textarea id="grant-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 10 characters" data-testid="input-grant-reason" /></div>
          {err && <p className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" data-testid="text-grant-error"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{err}</p>}
          <button type="button" disabled={!ok || mut.isPending} onClick={submit} className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold text-ivory disabled:opacity-50 ${revoke ? 'bg-destructive' : 'bg-emerald'}`} data-testid="button-confirm-grant">
            {mut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{revoke ? 'Revoke access' : 'Grant access'}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UsersPanel({ meId }: { meId?: string }) {
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [change, setChange] = useState<Change | null>(null);
  useEffect(() => { const t = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [text]);
  const params = { page, ...(search ? { search } : {}) };
  const { data, isLoading, isError, error, refetch } = useListAccessUsers(params, { query: { queryKey: getListAccessUsersQueryKey(params) } });
  if (isError && errorStatus(error) === 403) return <EmptyState icon={<Lock className="h-6 w-6" />} title="Administrator access required." body="Only administrators can view staff access. Changes are limited to super-administrators." />;
  return (
    <section>
      <div className="mb-4 flex items-center gap-2"><Users className="h-5 w-5 text-leaf" /><h2 className="font-display text-2xl text-emerald">People</h2></div>
      <div className="relative mb-4"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={120} placeholder="Search by name" className="bg-card pl-9" data-testid="input-search-users" /></div>
      {data && !data.canManage && <p className="mb-4 flex items-center gap-2 rounded-xl bg-secondary/60 px-4 py-3 text-xs text-emerald"><ShieldCheck className="h-4 w-4" />Read-only. Only super-administrators can grant or revoke roles.</p>}
      {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
        : data && data.items.length > 0 ? (
          <>
            <div className="space-y-2">{data.items.map((u) => {
              const self = u.id === meId;
              const manage = data.canManage && !self;
              return (
                <div key={u.id} className="rounded-2xl border border-border bg-card p-4" data-testid={`card-user-${u.id}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><p className="font-medium text-emerald">{u.displayName}{self && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</p><p className="truncate font-mono text-[11px] text-muted-foreground">{u.id}</p></div>
                    {manage && <button type="button" onClick={() => setChange({ user: u, action: 'grant' })} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald px-3 py-1.5 text-xs font-semibold text-emerald hover:bg-emerald hover:text-ivory" data-testid={`button-grant-${u.id}`}><Plus className="h-3.5 w-3.5" />Grant</button>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">{u.grants.length ? u.grants.map((g) => (
                    <span key={g.id} className="inline-flex items-center gap-1.5 rounded-full bg-sage/60 py-1 pl-3 pr-1.5 text-xs text-emerald" data-testid={`chip-grant-${g.id}`}>
                      {humanize(g.role)}<span className="font-mono text-[10px] text-muted-foreground">{g.scope === '*' ? 'global' : g.scope.slice(0, 8)}</span>
                      {manage ? <button type="button" onClick={() => setChange({ user: u, action: 'revoke', role: g.role as Role, scope: g.scope })} className="rounded-full p-0.5 hover:bg-destructive/15 hover:text-destructive" aria-label="Revoke" data-testid={`button-revoke-${g.id}`}><X className="h-3 w-3" /></button> : <span className="w-1" />}
                    </span>)) : <span className="text-xs text-muted-foreground">Customer only, no staff roles</span>}</div>
                </div>
              );
            })}</div>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} label="people" />
          </>
        ) : <EmptyState icon={<Users className="h-6 w-6" />} title={search ? 'No one by that name.' : 'No users yet.'} body="People appear here after they sign in once with their mobile number. Never ask anyone for passwords or codes." />}
      {change && <ChangeDialog key={`${change.user.id}-${change.action}-${change.role}`} change={change} onClose={() => setChange(null)} />}
    </section>
  );
}

function AuditPanel() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useListAccessAudit({ page }, { query: { queryKey: getListAccessAuditQueryKey({ page }) } });
  return (
    <section>
      <div className="mb-4 flex items-center gap-2"><History className="h-5 w-5 text-leaf" /><h2 className="font-display text-2xl text-emerald">Permission audit</h2></div>
      {isError ? (errorStatus(error) === 403 ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Audit restricted." body="Your role cannot view the permission audit." /> : <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />)
        : isLoading ? <Skeleton className="h-64 rounded-2xl" /> : data && data.items.length > 0 ? (
          <>
            <ol className="relative space-y-4 border-l border-border pl-5">{data.items.map((a) => (
              <li key={a.id} className="relative" data-testid={`row-audit-${a.id}`}>
                <span className={`absolute -left-[1.6rem] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-background ${a.action.includes('revoke') ? 'bg-destructive' : 'bg-leaf'}`} />
                <p className="text-sm"><span className="font-semibold text-emerald">{humanize(a.action)}</span> {humanize(a.role)} <span className="font-mono text-[11px] text-muted-foreground">{a.scope === '*' ? 'global' : a.scope}</span></p>
                <p className="mt-0.5 text-sm text-muted-foreground">{a.reason}</p>
                <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{formatDate(a.createdAt)}{a.targetId && ` · user ${a.targetId.slice(0, 8)}`}</p>
              </li>))}</ol>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} label="entries" />
          </>
        ) : <EmptyState icon={<History className="h-6 w-6" />} title="No changes recorded." body="Every grant and revoke is listed here with its reason." />}
    </section>
  );
}

function AccessReviewPanel() {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ grantId: string; displayName: string; role: string; scope: string; decision: 'keep' | 'revoke' } | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const params = { page };
  const { data, isLoading, isError, error, refetch } = useListAccessReview(params, { query: { queryKey: getListAccessReviewQueryKey(params) } });
  const review = useReviewAccessGrant();
  const qc = useQueryClient();
  const { toast } = useToast();
  const submit = () => {
    if (!selected) return;
    setErr(null);
    review.mutate({ data: { grantId: selected.grantId, decision: selected.decision, reason: reason.trim() } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListAccessReviewQueryKey() });
        qc.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
        qc.invalidateQueries({ queryKey: getListAccessAuditQueryKey() });
        qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
        toast({ title: selected.decision === 'keep' ? 'Access review recorded' : 'Access revoked' });
        setSelected(null); setReason('');
      },
      onError: (e) => {
        const s = errorStatus(e);
        setErr(s === 401 || s === 403 ? `${errorMessage(e)} Verify a recent second factor as Super Admin before reviewing access.` : errorMessage(e));
      },
    });
  };
  return (
    <section>
      <div className="mb-4 flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-leaf" /><h2 className="font-display text-2xl text-emerald">Access review</h2></div>
      <p className="mb-4 max-w-2xl text-sm text-muted-foreground">Review active staff grants. Keep records why access remains needed, or revoke it immediately. Every decision requires recent Super Admin verification.</p>
      {isError ? (errorStatus(error) === 403 ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Review access after verification." body="Only a Super Admin with a recent second factor can review active grants."><a className="rounded-full bg-emerald px-4 py-2 text-sm font-semibold text-ivory" href="/api/auth/step-up">Verify second factor</a></EmptyState> : <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />)
        : isLoading ? <Skeleton className="h-64 rounded-2xl" /> : data && data.items.length > 0 ? (
          <>
            <div className="space-y-2">{data.items.map((item) => (
              <article key={item.grantId} className="rounded-2xl border border-border bg-card p-4" data-testid={`card-access-review-${item.grantId}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-emerald">{item.displayName} <span className="ml-1 text-xs text-muted-foreground">{humanize(item.role)} · {item.scope === '*' ? 'all farms' : item.scope.slice(0, 8)}</span></p>
                    <p className="mt-1 text-xs text-muted-foreground">Granted {formatDate(item.grantedAt)} · {item.grantReason}</p>
                    {item.reviewedAt && <p className="mt-2 flex items-center gap-1 text-xs text-leaf"><Check className="h-3 w-3" />Last {item.decision === 'keep' ? 'kept' : 'reviewed'} by {item.reviewerName ?? 'Super Admin'} · {formatDate(item.reviewedAt)}{item.reviewReason && ` · ${item.reviewReason}`}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => { setReason(''); setSelected({ grantId: item.grantId, displayName: item.displayName, role: item.role, scope: item.scope, decision: 'keep' }); }} className="rounded-full border border-emerald px-3 py-1.5 text-xs font-semibold text-emerald hover:bg-emerald hover:text-ivory" data-testid={`button-review-keep-${item.grantId}`}>Keep access</button>
                    <button type="button" onClick={() => { setReason(''); setSelected({ grantId: item.grantId, displayName: item.displayName, role: item.role, scope: item.scope, decision: 'revoke' }); }} className="rounded-full border border-destructive/40 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white" data-testid={`button-review-revoke-${item.grantId}`}>Revoke</button>
                  </div>
                </div>
              </article>
            ))}</div>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} label="active grants" />
          </>
        ) : <EmptyState icon={<ShieldCheck className="h-6 w-6" />} title="No active staff grants." body="New staff access will appear here for review." />}
      <Dialog open={!!selected} onOpenChange={(open) => { if (!open && !review.isPending) { setSelected(null); setReason(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="font-display text-2xl font-normal text-emerald">{selected?.decision === 'revoke' ? 'Revoke staff access?' : 'Keep staff access?'}</DialogTitle>
            <DialogDescription>{selected?.displayName} · {selected && humanize(selected.role)} · {selected?.scope === '*' ? 'all farms' : selected?.scope.slice(0, 8)}</DialogDescription></DialogHeader>
          {selected?.decision === 'revoke' && <p className="rounded-xl bg-destructive/5 px-4 py-3 text-sm text-destructive">This removes the grant immediately and may stop the person from using staff tools.</p>}
          <div className="space-y-1.5"><Label htmlFor="access-review-reason">Review reason</Label><Textarea id="access-review-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 10 characters" /></div>
          {err && <p className="flex gap-2 text-sm text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" />{err}</p>}
          <button type="button" disabled={!selected || reason.trim().length < 10 || review.isPending} onClick={submit} className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-ivory disabled:opacity-50 ${selected?.decision === 'revoke' ? 'bg-destructive' : 'bg-emerald'}`}>
            {review.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{selected?.decision === 'revoke' ? 'Revoke and record' : 'Keep and record'}</button>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default function AccessPage() {
  useSeo('Access management', 'Staff roles, grants and permission audit.');
  const { data: me } = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  return (
    <AppShell nav={NAV} zone="Operations" footerLink={<Link href="/portal" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-harvest hover:bg-sidebar-accent" data-testid="link-to-portal">Customer portal</Link>}>
      <AppHeading eyebrow="Governance" title="Staff access" />
      <p className="-mt-6 mb-8 max-w-2xl text-muted-foreground">People appear after their first mobile sign-in. Staff changes need a Super Admin with a recent second factor and a written reason. You cannot change your own permissions. <a className="underline" href="/api/auth/step-up">Verify second factor</a></p>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"><UsersPanel meId={me?.id} /><AuditPanel /></div>
      {me?.roles.includes('super-administrator') && <div className="mt-10"><AccessReviewPanel /></div>}
    </AppShell>
  );
}
