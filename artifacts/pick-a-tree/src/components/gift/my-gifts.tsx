import { useRef, useState } from 'react';
import { Link } from 'wouter';
import { Download, Gift, Loader2 } from 'lucide-react';
import { downloadClaimedGiftCertificate, getListMyGiftsQueryKey, useListMyGifts } from '@workspace/api-client-react';
import { EmptyState, ErrorState, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { AgreementText } from '@/components/adoption/agreement';
import { Fact, ModeChip, giftBtn } from '@/components/gift/gift-bits';
import { errorMessage, formatDate } from '@/lib/brand';
import { savePdf } from '@/lib/gift-flow';

const formatKg = (grams: number) => `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;

export function MyGifts() {
  const q = useListMyGifts({ query: { queryKey: getListMyGiftsQueryKey() } });
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const lock = useRef(false);

  async function download(id: string, number: string) {
    if (lock.current) return;
    lock.current = true; setBusy(id); setErrors(e => ({ ...e, [id]: '' }));
    try { savePdf(await downloadClaimedGiftCertificate(id, { responseType: 'blob' }), `harvest-gift-${number}.pdf`); }
    catch (e) { setErrors(x => ({ ...x, [id]: errorMessage(e) })); }
    finally { lock.current = false; setBusy(null); }
  }

  if (q.isLoading) return <div className="space-y-4">{[0, 1].map(i => <Skeleton key={i} className="h-48 rounded-2xl" />)}</div>;
  if (q.isError || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  if (q.data.length === 0) return <EmptyState icon={<Gift className="h-6 w-6" />} title="No claimed gifts yet." body="When you scan a harvest gift QR and claim it, it appears here with a downloadable certificate.">
    <Link href="/redeem" className={giftBtn} data-testid="link-redeem-gift">Redeem a gift</Link></EmptyState>;

  return <ul className="space-y-5">{q.data.map(g => <li key={g.id} className="gift-paper gift-frame rounded-[1.6rem] p-6 md:p-7" data-testid={`card-my-gift-${g.id}`}>
    <div className="flex flex-wrap items-center gap-2"><StatusPill status={g.status} /><ModeChip mode={g.allocationMode} />{g.testOnly && <span className="rounded-full bg-harvest/15 px-2.5 py-0.5 font-mono text-[10px] uppercase text-soil">Test claim · no real entitlement</span>}</div>
    <h3 className="mt-3 font-display text-2xl text-emerald">{g.title}</h3>
    <p className="text-sm italic text-muted-foreground">{g.occasion}{g.message ? ` · “${g.message}”` : ''}</p>
    <dl className="mt-5 grid grid-cols-2 gap-4 text-sm md:grid-cols-4"><Fact k="Benefit" v={g.benefit} /><Fact k="Harvest" v={g.fulfilment === 'pickup' ? 'Farm pickup' : 'Delivery'} /><Fact k="Claimed" v={formatDate(g.claimedAt)} /><Fact k="Term ends" v={formatDate(g.endsAt)} />
      {g.groupTreeCode && <Fact k="Shared group tree" v={g.groupTreeCode} mono />}<Fact k="Certificate" v={g.number} mono /></dl>
    <section className="mt-5 rounded-2xl border border-leaf/25 bg-leaf/5 p-4" aria-label="Measured harvest allocations">
      <h4 className="font-semibold text-emerald">Measured yield allocated</h4>
      {g.allocations.length ? <ul className="mt-3 divide-y divide-leaf/15">
        {g.allocations.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <span>{item.season} · {item.treeName} · {item.farmName}<span className="block text-xs text-muted-foreground">{item.lotCode} · harvested {formatDate(item.harvestDate)}</span></span>
          <span className="font-semibold text-emerald">{formatKg(item.allocatedGrams)}</span>
        </li>)}
      </ul> : <p className="mt-2 text-sm text-muted-foreground">Yield allocations appear here after the farm records and verifies a harvest.</p>}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Allocated yield is an entitlement record. Packing, dispatch, delivery, and any sale proceeds are tracked separately.</p>
    </section>
    <details className="mt-4 border-t border-gilt/30 pt-3"><summary className="cursor-pointer text-sm font-semibold text-emerald">Scheme terms</summary><div className="mt-3"><AgreementText offer={g.agreement} /></div></details>
    <button type="button" onClick={() => download(g.id, g.number)} disabled={busy !== null} className={`${giftBtn} mt-5`} data-testid={`button-download-gift-${g.id}`}>{busy === g.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download certificate PDF</button>
    {errors[g.id] && <p role="alert" className="mt-3 text-sm text-destructive">{errors[g.id]}</p>}
  </li>)}</ul>;
}
