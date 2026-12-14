import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Clock, Inbox, Loader2, Lock, MessageSquare, Paperclip, Plus, RotateCcw, Search, Send, ShieldAlert, Star, UserCheck, X } from 'lucide-react';
import {
  getGetCustomerDashboardQueryKey, getGetMeQueryKey, getGetSupportCaseQueryKey, getGetWorkspaceSummaryQueryKey, getListAccessUsersQueryKey, getListSupportCasesQueryKey, getListNotificationsQueryKey,
  useAddSupportMessage, useCompleteSupportAttachmentUpload, useCreateSupportCase, useGetMe, useGetSupportCase, useListAccessUsers, useListSupportCases, useRequestSupportAttachmentUpload, useUpdateSupportCase,
  SupportCaseInputCategory, SupportCaseInputRequestedOutcome, SupportCaseInputSeverity,
  type SupportCaseActionStatus, type SupportCaseDetail, type SupportCaseInput, type SupportCaseInputCategory as Category, type SupportCaseInputRequestedOutcome as RequestedOutcome, type SupportCaseInputSeverity as Severity,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { errorMessage, errorStatus, formatDate, humanize } from '@/lib/brand';

const POLL = 30_000;
const STATUSES = ['open', 'in-progress', 'escalated', 'resolved', 'reopened', 'closed'] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const newId = () => crypto.randomUUID();
type LinkedAllocation = { type: 'adoption' | 'gift'; id: string };
const REMEDY_OPTIONS: { value: RequestedOutcome; label: string }[] = [
  { value: SupportCaseInputRequestedOutcome['review-shortfall'], label: 'Review possible shortfall' },
  { value: SupportCaseInputRequestedOutcome['review-delivery'], label: 'Review delivery issue' },
  { value: SupportCaseInputRequestedOutcome['review-quality'], label: 'Review quality or damage' },
  { value: SupportCaseInputRequestedOutcome['review-refund'], label: 'Review refund eligibility' },
];

/** Draft text bound to a request ID. Same content keeps its ID (safe retry); changed content gets a new ID. */
function useIdempotentDraft<T>(initial: T) {
  const [state, setState] = useState({ value: initial, requestId: newId() });
  const set = (value: T) => setState((s) => (JSON.stringify(s.value) === JSON.stringify(value) ? s : { value, requestId: newId() }));
  const reset = () => setState({ value: initial, requestId: newId() });
  return { value: state.value, requestId: state.requestId, set, reset };
}

function mfaHint(err: unknown) {
  const s = errorStatus(err);
  const msg = errorMessage(err);
  if (s === 403) return `${msg} Staff changes require a recent second factor, not just another SMS sign-in. Use Verify second factor before retrying.`;
  if (s === 409) return `${msg} Someone else updated this case. It has been refreshed; review and try again.`;
  return msg;
}

function useInvalidateSupport() {
  const qc = useQueryClient();
  return (id?: string) => {
    qc.invalidateQueries({ queryKey: getListSupportCasesQueryKey() });
    if (id) qc.invalidateQueries({ queryKey: getGetSupportCaseQueryKey(id) });
    qc.invalidateQueries({ queryKey: getGetCustomerDashboardQueryKey() });
    qc.invalidateQueries({ queryKey: getGetWorkspaceSummaryQueryKey() });
    qc.invalidateQueries({ queryKey: getListNotificationsQueryKey() });
  };
}

function Clocks({ c }: { c: SupportCaseDetail }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border text-xs sm:grid-cols-4">
      {[
        ['First reply due', c.firstResponseAt ? `Replied ${formatDate(c.firstResponseAt)}` : formatDate(c.responseDueAt)],
        ['Resolution due', c.resolvedAt ? `Resolved ${formatDate(c.resolvedAt)}` : formatDate(c.resolutionDueAt)],
        ['Owner', c.ownerName ?? 'Unassigned'],
        ['Version', `v${c.record.version}`],
      ].map(([k, v]) => (
        <div key={k} className="bg-card px-4 py-3"><dt className="eyebrow text-[0.6rem] text-muted-foreground">{k}</dt><dd className="mt-1 font-medium text-emerald" data-testid={`text-clock-${k.toLowerCase().replace(/\s/g, '-')}`}>{v}</dd></div>
      ))}
    </dl>
  );
}

function str(v: unknown) { return typeof v === 'string' ? v : ''; }

function CaseRow({ c, active, onOpen }: { c: SupportCaseDetail; active: boolean; onOpen: () => void }) {
  const sev = str(c.record.data.severity);
  return (
    <button type="button" onClick={onOpen} data-testid={`row-case-${c.record.id}`}
      className={`group w-full rounded-2xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 ${active ? 'border-emerald bg-sage/40 shadow-sm' : 'border-border bg-card hover:border-leaf'}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="line-clamp-2 font-medium text-emerald">{c.record.title}</p>
        <StatusPill status={c.record.status} className="shrink-0" />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{humanize(str(c.record.data.category) || 'general')}</span>
        {sev && sev !== 'normal' && <span className={`font-semibold uppercase tracking-wider ${sev === 'urgent' ? 'text-destructive' : 'text-harvest'}`}>{sev}</span>}
        {c.overdue && <span className="flex items-center gap-1 font-semibold text-destructive"><Clock className="h-3 w-3" />Overdue</span>}
        <span className="ml-auto font-mono">{formatDate(c.record.createdAt)}</span>
      </div>
    </button>
  );
}

function Pager({ page, total, pageSize, onPage, label }: { page: number; total: number; pageSize: number; onPage: (p: number) => void; label: string }) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  return (
    <div className="mt-5 flex items-center justify-between text-sm text-muted-foreground">
      <span data-testid="text-pager-total">{total} {label}</span>
      <div className="flex items-center gap-2">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-full border border-border p-2 transition hover:border-emerald disabled:opacity-40" aria-label="Previous page" data-testid="button-prev-page"><ChevronLeft className="h-4 w-4" /></button>
        <span className="font-mono text-xs">{page} / {pages}</span>
        <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-full border border-border p-2 transition hover:border-emerald disabled:opacity-40" aria-label="Next page" data-testid="button-next-page"><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
export { Pager };

function NewCaseDialog({ open, onOpenChange, onCreated, linkedAllocation }: {
  open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void; linkedAllocation?: LinkedAllocation;
}) {
  const initial = {
    title: linkedAllocation ? 'Harvest review request' : '',
    category: (linkedAllocation ? 'harvest' : 'adoption') as Category,
    severity: 'normal' as Severity,
    description: linkedAllocation ? 'Please review this recorded harvest against my purchased plan and advise the next steps.' : '',
    ...(linkedAllocation ? {
      allocationType: linkedAllocation.type, allocationId: linkedAllocation.id,
      requestedOutcome: SupportCaseInputRequestedOutcome['review-shortfall'],
    } : {}),
  };
  const draft = useIdempotentDraft<Omit<SupportCaseInput, 'requestId'>>(initial);
  const create = useCreateSupportCase();
  const invalidate = useInvalidateSupport();
  const { toast } = useToast();
  const [err, setErr] = useState<string | null>(null);
  const v = draft.value;
  const valid = v.title.trim().length >= 2 && v.description.trim().length >= 10;
  const submit = () => {
    setErr(null);
    create.mutate({ data: { ...v, title: v.title.trim(), description: v.description.trim(), requestId: draft.requestId } }, {
      onSuccess: (c) => { invalidate(c.record.id); toast({ title: 'Case opened', description: 'We will reply here. Watch your notifications.' }); draft.reset(); onOpenChange(false); onCreated(c.record.id); },
      onError: (e) => setErr(mfaHint(e)),
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle className="font-display text-2xl font-normal text-emerald">Open a case</DialogTitle>
          <DialogDescription>Tell us what happened with your tree, harvest or account. A person on our team reads every case.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="case-title">Subject</Label><Input id="case-title" maxLength={200} value={v.title} onChange={(e) => draft.set({ ...v, title: e.target.value })} data-testid="input-case-title" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Topic</Label>
              <Select value={v.category} onValueChange={(c) => draft.set({ ...v, category: c as Category })}><SelectTrigger data-testid="select-case-category"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.values(SupportCaseInputCategory).map((c) => <SelectItem key={c} value={c}>{humanize(c)}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Urgency</Label>
              <Select value={v.severity} onValueChange={(s) => draft.set({ ...v, severity: s as Severity })}><SelectTrigger data-testid="select-case-severity"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.values(SupportCaseInputSeverity).map((s) => <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>)}</SelectContent></Select></div>
          </div>
          {linkedAllocation && <>
            <div className="rounded-xl border border-leaf/20 bg-sage/30 px-4 py-3 text-sm text-emerald">
              Linked to your {linkedAllocation.type === 'gift' ? 'claimed gift' : 'adoption'} harvest allocation.
            </div>
            <div className="space-y-1.5"><Label>What should our team review?</Label>
              <Select value={v.requestedOutcome ?? SupportCaseInputRequestedOutcome['review-shortfall']} onValueChange={(value) => draft.set({ ...v, requestedOutcome: value as RequestedOutcome })}>
                <SelectTrigger data-testid="select-harvest-remedy"><SelectValue /></SelectTrigger>
                <SelectContent>{REMEDY_OPTIONS.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <p className="rounded-xl bg-secondary/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">This asks for a review; it does not approve extra harvest, a replacement or a refund. Our team will check the saved plan terms. Refunds still use the separate approval process.</p>
          </>}
          <div className="space-y-1.5"><Label htmlFor="case-desc">What happened</Label><Textarea id="case-desc" rows={6} maxLength={10000} value={v.description} onChange={(e) => draft.set({ ...v, description: e.target.value })} data-testid="input-case-description" />
            <p className="text-xs text-muted-foreground">At least 10 characters. Do not share card numbers, one-time codes or passwords.</p></div>
          {v.category === 'payment' && <p className="rounded-xl bg-secondary/60 px-4 py-3 text-xs text-emerald">Opening or resolving a case does not issue refunds or move money. Our team will explain any payment next steps in writing.</p>}
          {err && <p className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px4 px-4 py-3 text-sm text-destructive" data-testid="text-create-error"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{err} Retrying sends the same request safely.</p>}
          <button type="button" disabled={!valid || create.isPending} onClick={submit} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-emerald px-6 py-3 text-sm font-semibold text-ivory transition disabled:opacity-50" data-testid="button-submit-case">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{err ? 'Retry' : 'Send to support'}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Composer({ c, staff }: { c: SupportCaseDetail; staff: boolean }) {
  const draft = useIdempotentDraft({ body: '', audience: 'customer' as 'customer' | 'internal' });
  const add = useAddSupportMessage();
  const requestUpload = useRequestSupportAttachmentUpload();
  const completeUpload = useCompleteSupportAttachmentUpload();
  const invalidate = useInvalidateSupport();
  const [err, setErr] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<{ id: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const v = draft.value;
  const internal = staff && v.audience === 'internal';
  const uploadAttachment = async (file?: File) => {
    if (!file) return;
    setErr(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 8_388_608) {
      setErr('Choose a JPEG, PNG or WebP image up to 8 MB.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    setUploading(true);
    try {
      const request = await requestUpload.mutateAsync({
        id: c.record.id,
        data: { name: file.name, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp', size: file.size, audience: staff ? v.audience : 'customer' },
      });
      const put = await fetch(request.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!put.ok) throw new Error('The image upload did not finish. Choose it again.');
      const uploaded = await completeUpload.mutateAsync({ id: c.record.id, attachmentId: request.id });
      setAttachment({ id: uploaded.id, name: uploaded.name });
    } catch (e) {
      setErr(mfaHint(e));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  const send = () => {
    setErr(null);
    add.mutate({ id: c.record.id, data: { body: v.body.trim(), audience: staff ? v.audience : 'customer', requestId: draft.requestId, ...(attachment ? { attachmentIds: [attachment.id] } : {}) } }, {
      onSuccess: () => { invalidate(c.record.id); draft.reset(); setAttachment(null); },
      onError: (e) => setErr(mfaHint(e)),
    });
  };
  return (
    <div className={`rounded-2xl border p-3 transition-colors ${internal ? 'border-harvest/50 bg-harvest/5' : 'border-border bg-card'}`}>
      {staff && (
        <div className="mb-2 inline-flex rounded-full bg-muted p-1 text-xs" role="group" aria-label="Reply audience">
          {(['customer', 'internal'] as const).map((a) => (
            <button key={a} type="button" disabled={add.isPending || uploading || !!attachment} aria-pressed={v.audience === a} onClick={() => draft.set({ ...v, audience: a })} data-testid={`button-audience-${a}`}
              className={`rounded-full px-3 py-1 font-medium transition ${v.audience === a ? (a === 'internal' ? 'bg-harvest text-ivory' : 'bg-emerald text-ivory') : 'text-muted-foreground'}`}>
              {a === 'customer' ? 'Reply to customer' : 'Internal note'}</button>
          ))}
        </div>
      )}
      <Textarea rows={3} maxLength={10000} disabled={add.isPending} value={v.body} onChange={(e) => draft.set({ ...v, body: e.target.value })} placeholder={internal ? 'Visible to staff only' : 'Write a message'} className="border-0 bg-transparent shadow-none focus-visible:ring-0" data-testid="input-message" />
      {attachment && <div className="mt-2 flex items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2 text-sm" data-testid="text-staged-attachment">
        <Paperclip className="h-4 w-4 shrink-0 text-emerald" /><span className="min-w-0 flex-1 truncate">{attachment.name}</span>
        <button type="button" disabled={add.isPending} onClick={() => setAttachment(null)} aria-label="Remove attachment" className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-emerald"><X className="h-4 w-4" /></button>
      </div>}
      {err && <p className="mt-2 flex gap-2 text-sm text-destructive" data-testid="text-message-error"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{err}</p>}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Choose a support image" onChange={(e) => void uploadAttachment(e.target.files?.[0])} />
          <button type="button" disabled={add.isPending || uploading || !!attachment} onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-2 text-xs font-medium text-emerald disabled:opacity-50" data-testid="button-attach-image">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}Attach image</button>
          {internal && <span className="flex items-center gap-1 text-xs text-harvest"><Lock className="h-3 w-3" />Staff only</span>}
        </div>
        <button type="button" disabled={!v.body.trim() || add.isPending || uploading} onClick={send} className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold text-ivory disabled:opacity-50 ${internal ? 'bg-harvest' : 'bg-emerald'}`} data-testid="button-send-message">
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{err ? 'Retry' : internal ? 'Add note' : 'Send'}</button>
      </div>
    </div>
  );
}

function ActionError({ err }: { err: string | null }) {
  return err ? <p className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" data-testid="text-action-error"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />{err}</p> : null;
}

function CustomerActions({ c }: { c: SupportCaseDetail }) {
  const update = useUpdateSupportCase();
  const invalidate = useInvalidateSupport();
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const done = c.record.status === 'resolved' || c.record.status === 'closed';
  if (!done) return null;
  const run = (data: { reason: string; status?: SupportCaseActionStatus; rating?: number; feedback?: string }, ok: string) => {
    setErr(null);
    update.mutate({ id: c.record.id, data: { version: c.record.version, ...data } }, {
      onSuccess: () => { invalidate(c.record.id); toast({ title: ok }); setReason(''); },
      onError: (e) => { setErr(mfaHint(e)); invalidate(c.record.id); },
    });
  };
  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
      {c.rating == null ? (
        <div>
          <p className="eyebrow text-leaf">How did we do</p>
          <div className="mt-3 flex gap-1">{[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} of 5`} data-testid={`button-rating-${n}`} className="p-1 transition-transform hover:scale-110">
              <Star className={`h-7 w-7 ${n <= rating ? 'fill-harvest text-harvest' : 'text-border'}`} strokeWidth={1.5} /></button>))}</div>
          <Textarea rows={2} maxLength={2000} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Optional feedback" className="mt-3" data-testid="input-feedback" />
          <button type="button" disabled={!rating || update.isPending} onClick={() => run({ reason: 'Customer rating submitted', rating, ...(feedback.trim() ? { feedback: feedback.trim() } : {}) }, 'Thank you for the rating')} className="mt-3 rounded-full bg-emerald px-5 py-2 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-submit-rating">Submit rating</button>
        </div>
      ) : <p className="flex items-center gap-2 text-sm text-emerald" data-testid="text-rating">You rated this case {c.rating} of 5.{c.feedback && <span className="text-muted-foreground">"{c.feedback}"</span>}</p>}
      <div className="border-t border-border pt-4">
        <Label htmlFor="reopen-reason">Not fixed? Reopen with a reason</Label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <Input id="reopen-reason" value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} placeholder="What is still wrong (5+ characters)" data-testid="input-reopen-reason" />
          <button type="button" disabled={reason.trim().length < 5 || update.isPending} onClick={() => run({ reason: reason.trim(), status: 'reopened' }, 'Case reopened')} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-emerald px-5 py-2 text-sm font-semibold text-emerald disabled:opacity-50" data-testid="button-reopen"><RotateCcw className="h-4 w-4" />Reopen</button>
        </div>
      </div>
      <ActionError err={err} />
    </div>
  );
}

function StaffActions({ c }: { c: SupportCaseDetail }) {
  const { data: me } = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  const isAdmin = !!me?.roles.some((r) => r === 'administrator' || r === 'super-administrator');
  const users = useListAccessUsers({ page: 1 }, { query: { enabled: isAdmin, queryKey: getListAccessUsersQueryKey({ page: 1 }) } });
  const update = useUpdateSupportCase();
  const invalidate = useInvalidateSupport();
  const { toast } = useToast();
  const [owner, setOwner] = useState(c.ownerId ?? '');
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [resolution, setResolution] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const transitions = c.record.allowedTransitions ?? [];
  const resolving = status === 'resolved';
  const ownerChanged = (owner || null) !== (c.ownerId ?? null);
  const ownerOk = !owner || UUID_RE.test(owner);
  const can = reason.trim().length >= 5 && ownerOk && (ownerChanged || !!status) && (!resolving || resolution.trim().length >= 10);
  const save = () => {
    setErr(null);
    update.mutate({ id: c.record.id, data: {
      version: c.record.version, reason: reason.trim(),
      ...(status ? { status: status as SupportCaseActionStatus } : {}),
      ...(ownerChanged ? { ownerId: owner || null } : {}),
      ...(resolving ? { resolution: resolution.trim() } : {}),
    } }, {
      onSuccess: () => { invalidate(c.record.id); toast({ title: 'Case updated' }); setStatus(''); setReason(''); setResolution(''); },
      onError: (e) => { setErr(mfaHint(e)); invalidate(c.record.id); },
    });
  };
  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <p className="eyebrow text-leaf">Triage</p>
      <div className="space-y-1.5">
        <Label>Owner</Label>
        {isAdmin && users.data ? (
          <Select value={owner || 'none'} onValueChange={(v) => setOwner(v === 'none' ? '' : v)}>
            <SelectTrigger data-testid="select-owner"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Unassigned</SelectItem>
              {c.ownerId && !users.data.items.some((u) => u.id === c.ownerId) && <SelectItem value={c.ownerId}>{c.ownerName ?? c.ownerId}</SelectItem>}
              {users.data.items.filter((u) => u.grants.some(g => ['support', 'administrator', 'super-administrator'].includes(g.role) && g.scope === '*')).map((u) => <SelectItem key={u.id} value={u.id}>{u.displayName}</SelectItem>)}</SelectContent>
          </Select>
        ) : (
          <div className="flex gap-2">
            <Input value={owner} onChange={(e) => setOwner(e.target.value.trim())} placeholder="Staff user ID (UUID) or blank" className="font-mono text-xs" data-testid="input-owner-id" />
            {me && <button type="button" onClick={() => setOwner(me.id)} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald px-3 text-xs font-semibold text-emerald" data-testid="button-assign-self"><UserCheck className="h-3.5 w-3.5" />Me</button>}
          </div>
        )}
        {!ownerOk && <p className="text-xs text-destructive">Enter a valid user ID.</p>}
      </div>
      <div className="space-y-1.5">
        <Label>Move to</Label>
        {transitions.length ? (
          <div className="flex flex-wrap gap-2">{transitions.map((t) => (
            <button key={t} type="button" onClick={() => setStatus(status === t ? '' : t)} data-testid={`button-transition-${t}`}
              className={`rounded-full border px-3.5 py-1.5 text-sm transition ${status === t ? 'border-emerald bg-emerald text-ivory' : 'border-border text-emerald hover:border-emerald'}`}>{humanize(t)}</button>))}</div>
        ) : <p className="text-sm text-muted-foreground">No status changes available to your role from here.</p>}
      </div>
      {resolving && <div className="space-y-1.5"><Label htmlFor="resolution">Resolution (shared with customer)</Label><Textarea id="resolution" rows={3} maxLength={10000} value={resolution} onChange={(e) => setResolution(e.target.value)} data-testid="input-resolution" />
        <p className="text-xs text-muted-foreground">Resolving does not trigger refunds or payments. Describe any money steps as separate, manual actions.</p></div>}
      <div className="space-y-1.5"><Label htmlFor="action-reason">Reason for the audit trail</Label><Input id="action-reason" maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="input-action-reason" /></div>
      <ActionError err={err} />
      <button type="button" disabled={!can || update.isPending} onClick={save} className="inline-flex items-center gap-2 rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-save-triage">
        {update.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save changes</button>
      <p className="text-xs text-muted-foreground">Staff changes require a recent second factor. <a className="underline" href="/api/auth/step-up">Verify second factor</a></p>
    </div>
  );
}

function CaseDetail({ id, staffView, onBack }: { id: string; staffView: boolean; onBack: () => void }) {
  const { data: c, isLoading, isError, error, refetch } = useGetSupportCase(id, { query: { queryKey: getGetSupportCaseQueryKey(id), refetchInterval: POLL } });
  if (isError) return errorStatus(error) === 404 || errorStatus(error) === 403
    ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Case unavailable." body="It does not exist or is not visible to your account." />
    : <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />;
  if (isLoading || !c) return <div className="space-y-3"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-20" /><Skeleton className="h-48" /></div>;
  const d = c.record.data;
  const staff = staffView && c.staff;
  const remedy = typeof d.harvestRemedy === 'object' && d.harvestRemedy !== null ? d.harvestRemedy as Record<string, unknown> : null;
  const policy = remedy && typeof remedy.policySnapshot === 'object' && remedy.policySnapshot !== null
    ? remedy.policySnapshot as Record<string, unknown> : null;
  const msgs = staff ? c.messages : c.messages.filter((m) => m.audience === 'customer');
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 space-y-5 duration-300" data-testid={`panel-case-${id}`}>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-emerald lg:hidden" data-testid="button-case-back"><ArrowLeft className="h-4 w-4" />All cases</button>
      <div>
        <div className="flex flex-wrap items-center gap-2"><StatusPill status={c.record.status} />
          <span className="eyebrow text-muted-foreground">{humanize(str(d.category) || 'general')} · {str(d.severity) || 'normal'}</span>
          {c.overdue && <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive">Overdue</span>}</div>
        <h2 className="mt-3 font-display text-3xl font-light leading-tight text-emerald" data-testid="text-case-title">{c.record.title}</h2>
      </div>
      <Clocks c={c} />
      {str(d.resolution) && <div className="rounded-2xl border-l-4 border-leaf bg-sage/40 px-5 py-4"><p className="eyebrow text-leaf">Resolution</p><p className="mt-1 whitespace-pre-wrap text-sm">{str(d.resolution)}</p></div>}
      {remedy && <section className="rounded-2xl border border-leaf/25 bg-sage/25 p-4" data-testid="panel-harvest-remedy">
        <p className="eyebrow text-leaf">Harvest review · {str(remedy.allocationType) === 'gift' ? 'Gift' : 'Adoption'}</p>
        <p className="mt-2 font-semibold text-emerald">{str(remedy.schemeName)} · {str(remedy.treeName)} · {str(remedy.season)}</p>
        <p className="mt-1 text-sm text-muted-foreground">Recorded allocation: {Number(remedy.allocatedGrams).toLocaleString('en-IN')} g · Requested: {humanize(str(remedy.requestedOutcome) || 'review-shortfall')}</p>
        {str(policy?.shortfallPolicy) && <p className="mt-3 whitespace-pre-wrap text-sm"><strong>Purchased shortfall terms:</strong> {str(policy?.shortfallPolicy)}</p>}
        <p className="mt-2 text-xs text-muted-foreground">This case is a request for review, not an automatic replacement, additional harvest or refund.</p>
      </section>}
      <ol className="space-y-3">
        <li className="rounded-2xl bg-secondary/50 px-5 py-4"><p className="eyebrow text-muted-foreground">Original request · {formatDate(c.record.createdAt)}</p><p className="mt-2 whitespace-pre-wrap text-sm">{str(d.description)}</p></li>
        {msgs.map((m) => (
          <li key={m.id} data-testid={`msg-${m.id}`} className={`rounded-2xl border px-5 py-4 ${m.audience === 'internal' ? 'border-dashed border-harvest/60 bg-harvest/5' : 'border-border bg-card'}`}>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className="font-semibold text-emerald">{m.authorName}</span>{m.audience === 'internal' && <span className="flex items-center gap-1 text-harvest"><Lock className="h-3 w-3" />Internal</span>}<span className="ml-auto font-mono">{formatDate(m.createdAt)}</span></p>
            <p className="mt-2 whitespace-pre-wrap text-sm">{m.body}</p>
            {m.attachments.map((file) => <a key={file.id} href={file.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-background px-3 py-2 text-xs font-medium text-emerald hover:border-emerald" data-testid={`link-attachment-${file.id}`}>
              <Paperclip className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{file.name}</span></a>)}
          </li>
        ))}
      </ol>
      {c.record.status !== 'closed' && <Composer key={id} c={c} staff={staff} />}
      {staff ? <StaffActions key={`${id}-${c.record.version}`} c={c} /> : <CustomerActions key={`${id}-${c.record.version}`} c={c} />}
    </div>
  );
}

export function SupportDesk({ mode, header }: { mode: 'customer' | 'staff'; header: (actions: ReactNode) => ReactNode }) {
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(() => {
    const value = new URLSearchParams(window.location.search).get('case');
    return value && UUID_RE.test(value) ? value : null;
  });
  const query = new URLSearchParams(window.location.search);
  const allocationId = query.get('allocationId') ?? '';
  const allocationType = query.get('allocationType');
  const linkedAllocation: LinkedAllocation | undefined = mode === 'customer' && UUID_RE.test(allocationId) &&
    (allocationType === 'adoption' || allocationType === 'gift') ? { type: allocationType, id: allocationId } : undefined;
  const [creating, setCreating] = useState(!!linkedAllocation);
  useEffect(() => { const t = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [text]);
  const params = { view: mode === 'staff' ? 'queue' as const : 'mine' as const, page, ...(search ? { search } : {}), ...(status !== 'all' ? { status } : {}) };
  const { data, isLoading, isError, error, refetch, isFetching } = useListSupportCases(params, { query: { queryKey: getListSupportCasesQueryKey(params), refetchInterval: POLL } });
  const staffView = mode === 'staff';
  const denied = staffView && ((isError && errorStatus(error) === 403) || (data && !data.staff));
  const actions = mode === 'customer' ? (
    <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-2 rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory transition hover:-translate-y-0.5" data-testid="button-new-case"><Plus className="h-4 w-4" />Open a case</button>
  ) : <span className="flex items-center gap-2 text-xs text-muted-foreground">{isFetching && <Loader2 className="h-3 w-3 animate-spin" />}Refreshes every 30s</span>;

  if (denied) return <>{header(null)}<EmptyState icon={<Lock className="h-6 w-6" />} title="Support role required." body="The global queue is visible only to staff with a support or administrator role. Roles are granted by a super-administrator." /></>;

  return (
    <>
      {header(actions)}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={selected ? 'hidden lg:block' : ''}>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
            <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="Search cases" className="bg-card pl-9" data-testid="input-search-cases" /></div>
            <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
              <SelectTrigger className="bg-card sm:w-44" data-testid="select-case-status"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All statuses</SelectItem>{STATUSES.map((s) => <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
            : data && data.items.length > 0 ? (
              <>
                <div className="space-y-2">{data.items.map((c) => <CaseRow key={c.record.id} c={c} active={selected === c.record.id} onOpen={() => setSelected(c.record.id)} />)}</div>
                <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} label="cases" />
              </>
            ) : (
              <EmptyState icon={<Inbox className="h-6 w-6" />} title={search || status !== 'all' ? 'No matching cases.' : staffView ? 'The queue is clear.' : 'No cases yet.'}
                body={staffView ? 'New customer cases arrive here automatically.' : 'Questions about your tree, harvest or account? Open a case and a person will reply.'} />
            )}
        </div>
        <div className={selected ? '' : 'hidden lg:block'}>
          {selected ? <CaseDetail key={selected} id={selected} staffView={staffView} onBack={() => setSelected(null)} /> : (
            <div className="topo-bg flex h-full min-h-64 flex-col items-center justify-center rounded-[1.5rem] border border-dashed border-border p-10 text-center">
              <MessageSquare className="h-8 w-8 text-leaf" strokeWidth={1.25} />
              <p className="mt-3 font-display text-xl text-emerald">Select a case to read the thread.</p>
            </div>
          )}
        </div>
      </div>
      {mode === 'customer' && <NewCaseDialog open={creating} onOpenChange={setCreating} onCreated={setSelected} linkedAllocation={linkedAllocation} />}
    </>
  );
}
