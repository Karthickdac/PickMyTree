import { Link, useParams } from 'wouter';
import { ArrowLeft, FileText, Leaf, MapPin, ShieldCheck, TreeDeciduous } from 'lucide-react';
import { getGetPrivatePassportQueryKey, useGetPrivatePassport } from '@workspace/api-client-react';
import { AppHeading, AppShell } from '@/components/app-shell';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage, errorStatus, formatDate, humanize, ILLUSTRATIVE_LABEL, useSeo } from '@/lib/brand';

const NAV = [{ href: '/portal', label: 'Overview', icon: Leaf }, { href: '/portal/trees', label: 'My Trees', icon: TreeDeciduous }];
export default function PrivatePassportPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useGetPrivatePassport(id, {
    query: { queryKey: getGetPrivatePassportQueryKey(id), staleTime: 15_000, refetchInterval: 30_000 },
  });
  useSeo('Your Tree Passport', 'Your private tree identity, accepted harvest entitlement, inspection and reviewed farm history.');
  const tree = data?.tree, order = data?.adoption;
  return <AppShell nav={NAV} zone="Your Tree Passport" footerLink={<Link className="px-3 text-sm text-harvest" href="/portal/support">Ask about your tree</Link>}>
    <Link href="/portal/trees" className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-emerald"><ArrowLeft className="h-4 w-4" />My Trees</Link>
    {isError ? ([403, 404, 409].includes(errorStatus(error) ?? 0) ?
      <EmptyState icon={<TreeDeciduous className="h-6 w-6" />} title="Passport unavailable" body={errorMessage(error)} /> :
      <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />) : isLoading || !data || !tree || !order ? <div className="space-y-4"><Skeleton className="h-12 w-2/3" /><Skeleton className="h-64" /></div> : <>
      <AppHeading eyebrow={tree.treeCode} title={tree.name}>
        <Link href={`/adoption-orders/${order.id}`} className="inline-flex items-center gap-2 rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald"><FileText className="h-4 w-4" />Agreement & receipt</Link>
      </AppHeading>
      {order.paymentMode === 'test' && <p className="mb-6 rounded-xl border border-harvest/40 bg-harvest/10 px-5 py-3 text-sm">Non-live adoption. This record does not represent a live charge or a real harvest allocation.</p>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="rounded-3xl border border-border bg-card p-5">
          {tree.images[0] ? <figure className="relative overflow-hidden rounded-2xl">
            <img src={tree.images[0].url} alt={tree.images[0].name} className="h-52 w-full object-cover" />
            {tree.images[0].isIllustrative && <figcaption className="absolute bottom-2 left-2 rounded-full bg-emerald/85 px-3 py-1 text-xs text-ivory">{ILLUSTRATIVE_LABEL}</figcaption>}
          </figure> : <div className="flex h-40 items-center justify-center rounded-2xl bg-sage/50"><TreeDeciduous className="h-12 w-12 text-leaf" strokeWidth={1} /></div>}
          <p className="mt-5 flex items-center gap-2 text-sm text-emerald"><MapPin className="h-4 w-4" />{data.farmName}{data.district ? ` · ${data.district}` : ''}</p>
          <dl className="mt-4 divide-y divide-border text-sm">
            {[['Species', tree.species], ['Variety', tree.variety], ['Zone', tree.zone], ['Age / source', tree.age], ['Recorded condition', tree.condition]].map(([label, value]) =>
              <div className="flex justify-between gap-4 py-2.5" key={label}><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium text-emerald">{value || 'Not recorded'}</dd></div>)}
          </dl>
          <div className="mt-3 flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Current tree status</span><StatusPill status={tree.status} /></div>
          <p className="mt-4 text-xs text-muted-foreground">Current farm records are shown here. Your accepted scheme and tree snapshot remain preserved in your agreement. Exact coordinates and private authority documents are not shared.</p>
        </section>
        <div className="space-y-5">
          <section className="rounded-3xl bg-emerald p-6 text-ivory">
            <p className="eyebrow text-harvest">Your accepted harvest scheme</p><h2 className="mt-3 font-display text-3xl">{order.schemeName}</h2>
            <p className="mt-3 text-lg">{order.agreement.benefit}</p>
            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
              <div><dt className="text-ivory/60">Started</dt><dd className="mt-1">{formatDate(order.activatedAt)}</dd></div>
              <div><dt className="text-ivory/60">Term ends</dt><dd className="mt-1">{formatDate(order.endsAt)}</dd></div>
              <div><dt className="text-ivory/60">Fulfilment choice</dt><dd className="mt-1">{humanize(order.fulfilment)}</dd></div>
              <div><dt className="text-ivory/60">Accepted version</dt><dd className="mt-1">{order.schemeVersion}</dd></div>
            </dl>
            {order.endsAt && new Date(order.endsAt).getTime() < Date.now() && <p className="mt-4 text-sm text-harvest">The term has ended. This does not confirm that harvest fulfilment or account reconciliation is complete.</p>}
          </section>
          <section className="rounded-3xl border border-border bg-card p-6">
            <h2 className="flex items-center gap-2 font-display text-2xl text-emerald"><ShieldCheck className="h-5 w-5 text-leaf" />Inspection record</h2>
            <p className="mt-3 text-sm">{data.verified ? 'The current tree revision has an unexpired inspection approval.' : 'No current inspection approval is available for this revision. Contact support for an update.'}</p>
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm"><div><dt className="text-muted-foreground">Inspected on</dt><dd className="mt-1">{formatDate(data.inspectionDate)}</dd></div><div><dt className="text-muted-foreground">Review valid until</dt><dd className="mt-1">{formatDate(data.inspectionValidUntil)}</dd></div></dl>
          </section>
        </div>
      </div>
      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <section><h2 className="font-display text-2xl text-emerald">Reviewed observations</h2>
          {data.observations.length ? <ol className="mt-4 space-y-3">{data.observations.map(o => <li key={o.id} className="rounded-2xl border border-border bg-card p-5">
            <p className="eyebrow text-leaf">{humanize(o.category)}</p><h3 className="mt-2 font-medium">{o.title}</h3><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{o.description}</p>
            <p className="mt-3 text-xs text-muted-foreground">Captured {formatDate(o.capturedAt)} · Uploaded {formatDate(o.uploadedAt)}</p>
             {o.photos.length > 0 ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{o.photos.map(photo => <figure key={photo.id} className="overflow-hidden rounded-xl border border-border bg-background">
               <img src={`/api/v1/me/adoptions/${order.id}/passport/observations/${o.id}/evidence/${photo.id}/file`} alt={`Reviewed field update: ${photo.name}`} className="aspect-square w-full object-cover" loading="lazy" />
               <figcaption className="truncate px-3 py-2 text-xs text-muted-foreground">{photo.name}</figcaption>
             </figure>)}</div> : <p className="mt-3 text-xs text-muted-foreground">No approved field photos are attached to this update.</p>}
          </li>)}</ol> : <p className="mt-4 rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground">No reviewed observations have been recorded during this adoption. Updates appear only after staff review.</p>}
        </section>
        <section><h2 className="font-display text-2xl text-emerald">Recorded milestones</h2>
          <ol className="mt-4 space-y-4 border-l border-border pl-5">{data.timeline.map(e => <li key={e.id}><p className="text-xs text-muted-foreground">{formatDate(e.date)}</p><h3 className="mt-1 font-medium text-emerald">{e.title}</h3><p className="mt-1 text-sm text-muted-foreground">{e.description}</p></li>)}</ol>
        </section>
      </div>
      <section className="mt-10">
        <h2 className="font-display text-2xl text-emerald">Verified harvest allocations</h2>
        {data.harvests.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.harvests.map(item => <article key={item.id} className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow text-leaf">{item.season}</p>
          <p className="mt-2 font-display text-2xl text-emerald">{item.allocatedGrams.toLocaleString()} g</p>
          <p className="mt-2 text-sm">Measured harvest · {formatDate(item.harvestDate)}{item.harvestTime ? ` · ${item.harvestTime}` : ''}</p>
          <p className="mt-1 text-xs text-muted-foreground">Lot {item.lotCode} · {humanize(item.fulfilment)} selected</p>
          <p className="mt-3 text-xs text-muted-foreground">Allocation is recorded. Packing, dispatch and delivery are not yet confirmed.</p>
        </article>)}</div> : <p className="mt-4 rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground">No verified harvest allocations have been recorded for this adoption yet.</p>}
      </section>
    </>}
  </AppShell>;
}
