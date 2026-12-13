import { useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Eye, EyeOff, Gift, Leaf, Loader2, Lock, Pencil, Plus, ShieldCheck, Tractor } from 'lucide-react';
import {
  getGetGiftCatalogueQueryKey, getGetMeQueryKey, getListGiftCampaignsQueryKey, getListManagedSchemesQueryKey,
  useCreateGiftCampaign, useGetMe, useListGiftCampaigns, useListManagedSchemes, useUpdateGiftCampaign,
  type GiftCampaign, type GiftCampaignInput,
} from '@workspace/api-client-react';
import { AppHeading, AppShell, type NavItem } from '@/components/app-shell';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { Fact, ModeChip, giftBtn, giftBtn2, giftInput } from '@/components/gift/gift-bits';
import { errorMessage, errorStatus, formatPaise, useSeo } from '@/lib/brand';
import { ADMIN_ROLES } from '@/lib/gift-flow';
import { cn } from '@/lib/utils';

const nav: NavItem[] = [
  { href: '/manage/farms', label: 'Farms & trees', icon: Tractor },
  { href: '/manage/schemes', label: 'Customize schemes', icon: Leaf },
  { href: '/manage/gifts', label: 'Gift campaigns', icon: Gift },
  { href: '/manage/adoption-readiness', label: 'Adoption readiness', icon: ShieldCheck },
  { href: '/workspace', label: 'Operations workspace', icon: ClipboardList },
];

const blank: GiftCampaignInput = { schemeId: '', title: '', occasion: 'Personal', message: '', allocationMode: 'yield-pool', groupTreeId: null, minQuantity: 1, maxQuantity: 50, priceTiers: [], redemptionDays: 90, published: false };

function toInput(c: GiftCampaign): GiftCampaignInput {
  return { schemeId: c.schemeId, title: c.title, occasion: c.occasion, message: c.message, allocationMode: c.allocationMode, groupTreeId: c.groupTreeId, minQuantity: c.minQuantity, maxQuantity: c.maxQuantity, priceTiers: c.priceTiers, redemptionDays: c.redemptionDays, published: c.published, version: c.version };
}

export default function ManageGiftsPage() {
  useSeo('Gift campaigns', 'Create, edit, publish and unpublish personal, wedding, corporate and other harvest gift campaigns.');
  const me = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  const isAdmin = !!me.data?.roles.some(r => ADMIN_ROLES.includes(r));
  return <AppShell nav={nav} zone="Gift management">
    {me.isLoading ? <Skeleton className="h-64" /> : !isAdmin
      ? <EmptyState icon={<Lock className="h-6 w-6" />} title="Administrator access required" body="Gift campaigns are managed by authorized administrators." />
      : <Campaigns />}
  </AppShell>;
}

function Campaigns() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useListGiftCampaigns({ query: { queryKey: getListGiftCampaignsQueryKey() } });
  const update = useUpdateGiftCampaign();
  const [editing, setEditing] = useState<GiftCampaign | 'new' | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: getListGiftCampaignsQueryKey() }); void qc.invalidateQueries({ queryKey: getGetGiftCatalogueQueryKey() }); };

  const toggle = (c: GiftCampaign) => {
    if (toggling) return;
    setToggling(c.id);
    update.mutate({ id: c.id, data: { ...toInput(c), published: !c.published } }, {
      onSuccess: (n) => { refresh(); toast({ title: n.published ? 'Published' : 'Unpublished', description: n.title }); },
      onError: (e) => { if (errorStatus(e) === 409) refresh(); toast({ title: errorStatus(e) === 409 ? 'Changed elsewhere; reloaded' : 'Could not update', description: errorMessage(e), variant: 'destructive' }); },
      onSettled: () => setToggling(null),
    });
  };

  return <>
    <AppHeading eyebrow="Harvest gifts · personal, wedding, corporate, other" title="Gift campaigns"><button type="button" onClick={() => setEditing('new')} className={giftBtn} data-testid="button-new-campaign"><Plus className="h-4 w-4" />New campaign</button></AppHeading>
    <p className="-mt-6 mb-8 max-w-2xl text-sm text-muted-foreground">Campaigns sell an existing scheme as a gift. Benefits and prices come from the scheme: <Link href="/manage/schemes" className="font-semibold text-emerald underline underline-offset-4">edit them in the scheme editor</Link>.</p>
    {q.isLoading ? <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
      : q.isError || !q.data ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      : q.data.length === 0 ? <EmptyState icon={<Gift className="h-6 w-6" />} title="No gift campaigns yet." body="Create one from an approved scheme, then publish it to the public gift catalogue."><button type="button" onClick={() => setEditing('new')} className={giftBtn}>Create the first campaign</button></EmptyState>
      : <ul className="space-y-4">{q.data.map(c => <li key={c.id} className="rounded-2xl border border-border bg-card p-5" data-testid={`row-campaign-${c.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><StatusPill status={c.published ? 'published' : 'draft'} /><ModeChip mode={c.allocationMode} /><span className="font-mono text-[11px] text-muted-foreground">v{c.version}</span></div>
              <p className="mt-2 font-display text-2xl text-emerald">{c.title}</p><p className="text-sm text-muted-foreground">{c.occasion} · {c.schemeName}</p></div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditing(c)} className={giftBtn2} data-testid={`button-edit-${c.id}`}><Pencil className="h-4 w-4" />Edit</button>
              <button type="button" onClick={() => toggle(c)} disabled={toggling !== null} className={cn(giftBtn2, c.published && 'border-gift text-gift')} data-testid={`button-toggle-${c.id}`}>{toggling === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : c.published ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{c.published ? 'Unpublish' : 'Publish'}</button>
              <Link href={`/manage/schemes/${c.schemeId}`} className={giftBtn2} data-testid={`link-scheme-${c.id}`}>Scheme</Link>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm md:grid-cols-5"><Fact k="Per gift" v={formatPaise(c.unitFeePaise + c.unitTaxPaise)} /><Fact k="Quantity" v={`${c.minQuantity}–${c.maxQuantity}`} /><Fact k="Available" v={c.availableQuantity} /><Fact k="Claim window" v={`${c.redemptionDays} days`} /><Fact k="Term" v={`${c.durationMonths} months`} /></dl>
          {c.unavailableMessage && <p className="mt-3 rounded-lg bg-harvest/10 px-3 py-2 text-xs text-soil">{c.unavailableMessage}</p>}
        </li>)}</ul>}
    <Sheet open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader><SheetTitle className="font-display text-2xl text-emerald">{editing === 'new' ? 'New gift campaign' : 'Edit gift campaign'}</SheetTitle></SheetHeader>
        {editing && <CampaignForm key={editing === 'new' ? 'new' : `${editing.id}-${editing.version}`} campaign={editing === 'new' ? null : editing} onDone={() => { setEditing(null); refresh(); }} onConflict={refresh} />}
      </SheetContent>
    </Sheet>
  </>;
}

function CampaignForm({ campaign, onDone, onConflict }: { campaign: GiftCampaign | null; onDone: () => void; onConflict: () => void }) {
  const { toast } = useToast();
  const schemes = useListManagedSchemes({ query: { queryKey: getListManagedSchemesQueryKey() } });
  const create = useCreateGiftCampaign(), update = useUpdateGiftCampaign();
  const [f, setF] = useState<GiftCampaignInput>(campaign ? toInput(campaign) : blank);
  const [error, setError] = useState('');
  const set = <K extends keyof GiftCampaignInput>(k: K, v: GiftCampaignInput[K]) => setF(x => ({ ...x, [k]: v }));
  const pending = create.isPending || update.isPending;
  const problems = [
    !f.schemeId && 'Choose a scheme.',
    (f.title.trim().length < 2 || f.title.length > 100) && 'Title must be 2–100 characters.',
    (f.occasion.trim().length < 2 || f.occasion.length > 60) && 'Occasion must be 2–60 characters.',
    f.message.length > 300 && 'Message must be 300 characters or fewer.',
    !(f.minQuantity >= 1 && f.maxQuantity <= 500 && f.minQuantity <= f.maxQuantity) && 'Quantities must satisfy 1 ≤ min ≤ max ≤ 500.',
    !(f.redemptionDays >= 1 && f.redemptionDays <= 730) && 'Redemption window must be 1–730 days.',
    f.allocationMode === 'shared-tree' && !f.groupTreeId?.trim() && 'Shared-tree campaigns need a group tree ID.',
    f.priceTiers.length > 6 && 'Use no more than six quantity discount tiers.',
    ...f.priceTiers.map((tier, index) => (
      tier.minimumQuantity < f.minQuantity || tier.minimumQuantity > f.maxQuantity ||
      tier.discountBps < 1 || tier.discountBps > 9999 ||
      (index > 0 && tier.minimumQuantity <= f.priceTiers[index - 1]!.minimumQuantity)
    ) && `Quantity tier ${index + 1} needs a unique increasing quantity and a discount below 100%.`),
  ].filter(Boolean) as string[];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending || problems.length) return;
    setError('');
    const data: GiftCampaignInput = { ...f, title: f.title.trim(), occasion: f.occasion.trim(), groupTreeId: f.allocationMode === 'shared-tree' ? f.groupTreeId!.trim() : null };
    const opts = {
      onSuccess: () => { toast({ title: campaign ? 'Campaign saved' : 'Campaign created' }); onDone(); },
      onError: (err: unknown) => { if (errorStatus(err) === 409) { setError('Someone else changed this campaign. Close and reopen to edit the latest version.'); onConflict(); } else setError(errorMessage(err)); },
    };
    if (campaign) update.mutate({ id: campaign.id, data }, opts); else create.mutate({ data }, opts);
  };
  const num = (v: string) => (v === '' ? 0 : Math.floor(Number(v)));

  return <form onSubmit={submit} className="mt-6 space-y-4 px-1 pb-8" data-testid="form-campaign">
    <label className="block"><span className="text-sm font-semibold">Scheme</span>
      {schemes.isLoading ? <Skeleton className="mt-2 h-11" /> : schemes.isError ? <p className="mt-2 text-sm text-destructive">Schemes could not load. <button type="button" className="underline" onClick={() => schemes.refetch()}>Retry</button></p>
        : <select value={f.schemeId} onChange={e => set('schemeId', e.target.value)} disabled={!!campaign} className={cn(giftInput, 'mt-2')} data-testid="select-scheme"><option value="">Choose a scheme</option>{(schemes.data ?? []).filter(s => s.status !== 'archived').map(s => <option key={s.id} value={s.id}>{s.name} · v{s.version} · {s.status}</option>)}</select>}
      {f.schemeId && <Link href={`/manage/schemes/${f.schemeId}`} className="mt-1 inline-block text-xs text-leaf underline">Edit benefit and price in the scheme editor</Link>}</label>
    <label className="block"><span className="text-sm font-semibold">Title</span><input value={f.title} maxLength={100} onChange={e => set('title', e.target.value)} className={cn(giftInput, 'mt-2')} data-testid="input-title" /></label>
    <div className="flex flex-wrap gap-2">{['Personal', 'Wedding', 'Corporate', 'Other'].map(o => <button key={o} type="button" onClick={() => set('occasion', o === 'Other' ? '' : o)} className={cn('rounded-full border px-3 py-1 text-xs', f.occasion === o ? 'border-emerald bg-emerald text-ivory' : 'border-border')} data-testid={`button-preset-${o.toLowerCase()}`}>{o}</button>)}</div>
    <p className="-mt-2 text-xs text-muted-foreground">Set min 1 for single personal gifts. Use the title and message for a person, couple or company name.</p>
    <label className="block"><span className="text-sm font-semibold">Occasion</span><input value={f.occasion} maxLength={60} onChange={e => set('occasion', e.target.value)} className={cn(giftInput, 'mt-2')} data-testid="input-occasion" /></label>
    <label className="block"><span className="text-sm font-semibold">Default message ({f.message.length}/300)</span><textarea value={f.message} maxLength={300} rows={3} onChange={e => set('message', e.target.value)} className={cn(giftInput, 'mt-2 resize-none')} data-testid="input-message" /></label>
    <fieldset><legend className="text-sm font-semibold">Allocation</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">
      {(['yield-pool', 'shared-tree'] as const).map(m => <label key={m} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm', f.allocationMode === m ? 'border-emerald bg-secondary/50' : 'border-border')}><input type="radio" checked={f.allocationMode === m} onChange={() => set('allocationMode', m)} className="mt-1" data-testid={`radio-mode-${m}`} /><span><span className="font-semibold">{m === 'yield-pool' ? 'Yield pool' : 'Shared tree'}</span><span className="block text-xs text-muted-foreground">{m === 'yield-pool' ? 'Entitlements from orchard yield.' : 'All recipients share one tree as a group.'}</span></span></label>)}
    </div></fieldset>
    {f.allocationMode === 'shared-tree' && <label className="block"><span className="text-sm font-semibold">Group tree ID</span><input value={f.groupTreeId ?? ''} onChange={e => set('groupTreeId', e.target.value)} className={cn(giftInput, 'mt-2 font-mono')} data-testid="input-group-tree" /></label>}
    <div className="grid grid-cols-3 gap-3">
      <label className="block"><span className="text-sm font-semibold">Min</span><input type="number" min={1} max={500} value={f.minQuantity} onChange={e => set('minQuantity', num(e.target.value))} className={cn(giftInput, 'mt-2')} data-testid="input-min" /></label>
      <label className="block"><span className="text-sm font-semibold">Max</span><input type="number" min={1} max={500} value={f.maxQuantity} onChange={e => set('maxQuantity', num(e.target.value))} className={cn(giftInput, 'mt-2')} data-testid="input-max" /></label>
      <label className="block"><span className="text-sm font-semibold">Claim days</span><input type="number" min={1} max={730} value={f.redemptionDays} onChange={e => set('redemptionDays', num(e.target.value))} className={cn(giftInput, 'mt-2')} data-testid="input-days" /></label>
    </div>
    <fieldset className="rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-3"><legend className="text-sm font-semibold">Optional quantity discounts</legend>
        <button type="button" disabled={f.priceTiers.length >= 6} onClick={() => set('priceTiers', [...f.priceTiers, { minimumQuantity: 0, discountBps: 0 }])} className={giftBtn2} data-testid="button-add-price-tier">Add tier</button></div>
      <p className="mt-1 text-xs text-muted-foreground">Each discount applies to every gift once the order reaches that quantity. No discount applies unless you add a tier.</p>
      {f.priceTiers.length > 0 && <div className="mt-3 space-y-2">{f.priceTiers.map((tier, index) => <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <label className="text-xs"><span>From quantity</span><input type="number" min={f.minQuantity} max={f.maxQuantity} value={tier.minimumQuantity} onChange={e => set('priceTiers', f.priceTiers.map((item, i) => i === index ? { ...item, minimumQuantity: num(e.target.value) } : item))} className={cn(giftInput, 'mt-1')} data-testid={`input-tier-quantity-${index}`} /></label>
        <label className="text-xs"><span>Discount (%)</span><input type="number" min="0.01" max="99.99" step="0.01" value={(tier.discountBps / 100).toFixed(2)} onChange={e => set('priceTiers', f.priceTiers.map((item, i) => i === index ? { ...item, discountBps: Math.round(Number(e.target.value) * 100) || 0 } : item))} className={cn(giftInput, 'mt-1')} data-testid={`input-tier-discount-${index}`} /></label>
        <button type="button" aria-label={`Remove quantity tier ${index + 1}`} onClick={() => set('priceTiers', f.priceTiers.filter((_, i) => i !== index))} className={giftBtn2} data-testid={`button-remove-price-tier-${index}`}>Remove</button>
      </div>)}</div>}
    </fieldset>
    <p className="text-xs text-muted-foreground">The claim deadline never extends past the scheme term, which starts at payment.</p>
    <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={f.published} onChange={e => set('published', e.target.checked)} data-testid="checkbox-published" />Published in the public gift catalogue</label>
    {problems.length > 0 && <ul className="space-y-1 text-xs text-soil">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
    {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" data-testid="text-campaign-error">{error}</p>}
    <button type="submit" disabled={pending || problems.length > 0} className={giftBtn} data-testid="button-save-campaign">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{campaign ? 'Save changes' : 'Create campaign'}</button>
  </form>;
}
