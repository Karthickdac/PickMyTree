import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'wouter';
import { motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CheckCircle2, Gift, KeyRound, Loader2, RotateCw, ScanLine, ShieldAlert, Smartphone } from 'lucide-react';
import {
  getGetMeQueryKey, getListMyGiftsQueryKey, useGetMe, useInspectGift, useRedeemGift, useVerifyPurchaseCertificate,
  type GiftClaim, type GiftRedemption, type PurchaseVerification,
} from '@workspace/api-client-react';
import { Section } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { AgreementText } from '@/components/adoption/agreement';
import { Fact, GiltRule, ModeChip, TestBanner, giftBtn, giftBtn2, giftInput } from '@/components/gift/gift-bits';
import { errorMessage, errorStatus, formatDate, useSeo } from '@/lib/brand';
import { clearRedeemCode, giftFulfilments, loadRedeemCode, MODE_LINE, readFragmentCode, storeRedeemCode, stripFragment, validCode } from '@/lib/gift-flow';
import { cn } from '@/lib/utils';

function ManualCode({ onSubmit, label, busy }: { onSubmit: (c: string) => void; label: string; busy: boolean }) {
  const [v, setV] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (validCode(v)) onSubmit(v.trim()); };
  return <form onSubmit={submit} className="space-y-3" data-testid="form-manual-code">
    <label className="block"><span className="text-sm font-semibold text-emerald">Certificate code</span>
      <input value={v} onChange={e => setV(e.target.value)} autoComplete="off" spellCheck={false} placeholder="Type the redemption code under the QR" className={cn(giftInput, 'mt-2 font-mono')} data-testid="input-code" aria-describedby="code-help" /></label>
    <p id="code-help" className="text-xs text-muted-foreground">Codes are 20 to 250 characters. Spaces at either end are ignored.</p>
    <button type="submit" disabled={!validCode(v) || busy} className={giftBtn} data-testid="button-submit-code">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{label}</button>
  </form>;
}

function Shell({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return <div className="gift-paper min-h-[70dvh] border-b border-gilt/20">
    <Section className="max-w-3xl pt-10 md:pt-16">
      <p className="eyebrow text-gift">{eyebrow}</p>
      <h1 className="mt-3 text-4xl font-light leading-tight text-emerald md:text-5xl" data-testid="text-page-title">{title}</h1>
      <div className="mt-8">{children}</div>
    </Section>
  </div>;
}

/* ================= Redeem ================= */

export function RedeemPage() {
  useSeo('Redeem your harvest gift', 'Claim a harvest gift with your mobile number. Single use, no payment needed.');
  const qc = useQueryClient();
  const me = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  const inspect = useInspectGift(), redeem = useRedeemGift();
  const [code, setCode] = useState('');
  const [gift, setGift] = useState<GiftRedemption | null>(null);
  const [claim, setClaim] = useState<GiftClaim | null>(null);
  const [err, setErr] = useState('');
  const inspectRef = useRef(inspect.mutate); inspectRef.current = inspect.mutate;

  const runInspect = (c: string) => {
    setErr(''); setGift(null);
    inspectRef.current({ data: { code: c } }, { onSuccess: setGift, onError: (e) => setErr(errorStatus(e) === 404 ? 'We could not find a gift for this code. Check it and try again.' : errorMessage(e)) });
  };
  useEffect(() => {
    const fromUrl = readFragmentCode();
    if (fromUrl) { storeRedeemCode(fromUrl); stripFragment(); }
    const c = fromUrl || loadRedeemCode();
    if (c && validCode(c)) { setCode(c); runInspect(c); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const enterCode = (c: string) => { storeRedeemCode(c); setCode(c); runInspect(c); };
  const reset = () => { clearRedeemCode(); setCode(''); setGift(null); setErr(''); };

  if (claim) return <Shell eyebrow="Gift claimed" title="It’s yours to enjoy.">
    <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="gift-frame rounded-[1.6rem] bg-card p-7" data-testid="panel-claimed">
      {claim.testOnly && <div className="mb-5"><TestBanner>Test claim only. This does not give you a real harvest entitlement.</TestBanner></div>}
      <p className="flex items-center gap-2 font-semibold text-leaf"><CheckCircle2 className="h-5 w-5" />{claim.testOnly ? 'Test claim recorded' : 'Claimed to your account'}</p>
      <h2 className="mt-2 font-display text-3xl text-emerald">{claim.title}</h2>
      <dl className="mt-5 grid grid-cols-2 gap-4 text-sm"><Fact k="Certificate" v={claim.number} mono /><Fact k="Benefit" v={claim.benefit} /><Fact k="Harvest" v={claim.fulfilment === 'pickup' ? 'Farm pickup' : 'Delivery'} /><Fact k="Term ends" v={formatDate(claim.endsAt)} /></dl>
      <div className="mt-6 flex flex-wrap gap-3"><Link href="/portal/gifts" className={giftBtn} data-testid="link-portal-gifts">Open my gifts</Link><Link href="/gift" className={giftBtn2}>About harvest gifts</Link></div>
    </motion.div>
  </Shell>;

  return <Shell eyebrow="Redeem a harvest gift" title={gift ? gift.title : 'Claim your harvest gift'}>
    {!code ? <div className="grid gap-6 md:grid-cols-[1fr_220px]">
      <div className="rounded-[1.6rem] border border-border bg-card p-6"><ManualCode onSubmit={enterCode} label="Find my gift" busy={inspect.isPending} /></div>
      <div className="rounded-[1.6rem] bg-emerald p-6 text-ivory"><ScanLine className="h-7 w-7 text-harvest" /><p className="mt-3 text-sm text-ivory/85">Scanning the QR on your certificate opens this page with the code already filled in.</p></div>
    </div>
      : inspect.isPending ? <div className="space-y-4" aria-busy="true"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-48 rounded-2xl" /></div>
      : err ? <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6" data-testid="state-error"><p className="flex items-center gap-2 font-semibold text-destructive"><ShieldAlert className="h-5 w-5" />{err}</p>
          <div className="mt-4 flex flex-wrap gap-3"><button type="button" onClick={() => runInspect(code)} className={giftBtn2} data-testid="button-retry"><RotateCw className="h-4 w-4" />Try again</button><button type="button" onClick={reset} className={giftBtn2} data-testid="button-enter-different">Enter a different code</button></div></div>
      : gift ? <GiftClaimView gift={gift} code={code} signedIn={!!me.data} meLoading={me.isLoading} onReset={reset} redeeming={redeem.isPending}
          onClaim={(input, setError) => redeem.mutate({ data: { code, ...input } }, {
            onSuccess: (c) => { clearRedeemCode(); void qc.invalidateQueries({ queryKey: getListMyGiftsQueryKey() }); setClaim(c); },
            onError: (e) => setError(errorStatus(e) === 409 ? 'This code has already been claimed by another account.' : errorMessage(e)),
          })} />
      : null}
  </Shell>;
}

type ClaimFields = { name: string; fulfilment: 'pickup' | 'delivery'; deliveryAddress?: string; acceptedTerms: boolean };

function GiftClaimView({ gift, signedIn, meLoading, onReset, onClaim, redeeming }: { gift: GiftRedemption; code: string; signedIn: boolean; meLoading: boolean; onReset: () => void; redeeming: boolean; onClaim: (i: ClaimFields, setError: (s: string) => void) => void }) {
  const methods = giftFulfilments(gift.agreement);
  const [name, setName] = useState(''), [method, setMethod] = useState<'pickup' | 'delivery' | ''>(methods.length === 1 ? methods[0] : '');
  const [address, setAddress] = useState(''), [accepted, setAccepted] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  useEffect(() => { if (!redeeming) lock.current = false; }, [redeeming]);
  const ok = name.trim().length >= 2 && !!method && (method !== 'delivery' || address.trim().length >= 10) && accepted;
  const claimable = gift.status === 'unclaimed';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (lock.current || !ok || !method) return;
    lock.current = true; setError('');
    onClaim({ name: name.trim(), fulfilment: method, deliveryAddress: method === 'delivery' ? address.trim() : undefined, acceptedTerms: true }, (s) => { lock.current = false; setError(s); });
  };
  const statusText: Record<string, string> = { claimed: 'This gift has already been claimed. If it was you, find it in your portal.', expired: 'The redemption window for this gift has closed.', 'awaiting-payment': 'The giver’s payment has not been confirmed yet. Please try again later.', unavailable: 'This gift is not available to claim.' };

  return <div className="space-y-6">
    {gift.testOnly && <TestBanner>Test certificate. Claiming it is a demonstration only and gives no real harvest entitlement.</TestBanner>}
    <div className="gift-frame rounded-[1.6rem] bg-card p-6 md:p-8" data-testid="panel-gift">
      <div className="flex flex-wrap items-center gap-2"><ModeChip mode={gift.allocationMode} /><span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{gift.occasion}</span></div>
      {gift.message && <p className="mt-4 font-display text-xl italic text-gift">“{gift.message}”</p>}
      <GiltRule className="my-5" />
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3"><Fact k="Your benefit" v={gift.benefit} /><Fact k="Claim by" v={formatDate(gift.redeemUntil)} /><Fact k="Term ends" v={formatDate(gift.endsAt)} />{gift.groupTreeCode && <Fact k="Shared group tree" v={gift.groupTreeCode} mono />}<Fact k="Certificate" v={gift.number} mono /></dl>
      <p className="mt-5 text-sm text-muted-foreground">{MODE_LINE[gift.allocationMode]} The term started when the giver paid, so it ends on the same date however soon you claim.</p>
      <details className="mt-5 border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold text-emerald">Scheme terms, risks and exclusions</summary><div className="mt-3"><AgreementText offer={gift.agreement} /></div></details>
    </div>

    {!claimable ? <div className="rounded-2xl border border-border bg-card p-6" data-testid="text-gift-status"><p className="font-semibold text-emerald">{statusText[gift.status] ?? 'This gift cannot be claimed.'}</p>
      <div className="mt-4 flex flex-wrap gap-3">{gift.status === 'claimed' && signedIn && <Link href="/portal/gifts" className={giftBtn}>My gifts</Link>}<button type="button" onClick={onReset} className={giftBtn2} data-testid="button-enter-different">Enter a different code</button></div></div>
      : meLoading ? <Skeleton className="h-24 rounded-2xl" />
      : !signedIn ? <div className="rounded-2xl bg-emerald p-6 text-ivory" data-testid="panel-signin"><Smartphone className="h-6 w-6 text-harvest" /><p className="mt-3 font-display text-2xl">Verify your mobile to claim</p><p className="mt-1 text-sm text-ivory/75">We keep your code safely in this tab while you sign in. No payment is needed.</p>
          <Link href="/sign-in?returnTo=%2Fredeem" className="mt-5 inline-flex rounded-full bg-harvest px-6 py-3 font-semibold text-ivory" data-testid="link-signin-redeem">Continue with mobile OTP</Link></div>
      : methods.length === 0 ? <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">No gift-eligible harvest option is configured for this scheme. Please contact support before claiming.</p>
      : <form onSubmit={submit} className="space-y-4 rounded-[1.6rem] border border-border bg-card p-6" data-testid="form-claim">
          <label className="block"><span className="text-sm font-semibold text-emerald">Your name</span><input value={name} maxLength={100} onChange={e => setName(e.target.value)} className={cn(giftInput, 'mt-2')} data-testid="input-claim-name" autoComplete="name" /></label>
          <fieldset><legend className="text-sm font-semibold text-emerald">How you will receive the harvest</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">{methods.map(m => <label key={m} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-colors', method === m ? 'border-emerald bg-secondary/50' : 'border-border')}><input type="radio" name="fulfilment" value={m} checked={method === m} onChange={() => setMethod(m)} className="accent-[hsl(var(--emerald))]" data-testid={`radio-${m}`} />{m === 'pickup' ? 'Collect at the farm' : 'Delivery, no fee'}</label>)}</div></fieldset>
          {method === 'delivery' && <label className="block"><span className="text-sm font-semibold text-emerald">Delivery address <span className="font-normal text-muted-foreground">({gift.agreement.deliveryRegions})</span></span><textarea value={address} maxLength={1000} rows={3} onChange={e => setAddress(e.target.value)} className={cn(giftInput, 'mt-2 resize-none')} data-testid="input-address" autoComplete="street-address" /></label>}
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--emerald))]" data-testid="checkbox-claim-terms" /><span>I accept the scheme terms above and understand this is a share of harvest, not ownership of a tree.</span></label>
          {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" data-testid="text-claim-error">{error}</p>}
          <button type="submit" disabled={!ok || redeeming} className={cn(giftBtn, 'bg-gift')} data-testid="button-claim">{redeeming && <Loader2 className="h-4 w-4 animate-spin" />}Claim my gift</button>
        </form>}
  </div>;
}

/* ================= Verify ================= */

export function VerifyPage() {
  useSeo('Verify a certificate', 'Check whether a Pick My Tree adoption or harvest gift certificate is genuine.');
  const verify = useVerifyPurchaseCertificate();
  const [code, setCode] = useState('');
  const [result, setResult] = useState<PurchaseVerification | null>(null);
  const [err, setErr] = useState('');
  const ref = useRef(verify.mutate); ref.current = verify.mutate;
  const run = (c: string) => { setErr(''); setResult(null); ref.current({ data: { code: c } }, { onSuccess: setResult, onError: (e) => setErr(errorMessage(e)) }); };
  useEffect(() => { const c = readFragmentCode(); if (c) { stripFragment(); if (validCode(c)) { setCode(c); run(c); } } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const kind: Record<string, string> = { adoption: 'Tree adoption', 'yield-gift': 'Harvest gift', 'shared-tree-gift': 'Shared harvest gift' };

  return <Shell eyebrow="Certificate verification" title="Is this certificate genuine?">
    {!code ? <div className="rounded-[1.6rem] border border-border bg-card p-6"><ManualCode onSubmit={(c) => { setCode(c); run(c); }} label="Verify" busy={verify.isPending} /></div>
      : verify.isPending ? <div aria-busy="true" className="space-y-3"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-40 rounded-2xl" /></div>
      : err ? <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6" data-testid="state-error"><p className="font-semibold text-destructive">{err}</p><div className="mt-4 flex gap-3"><button type="button" onClick={() => run(code)} className={giftBtn2} data-testid="button-retry"><RotateCw className="h-4 w-4" />Try again</button><button type="button" onClick={() => { setCode(''); setErr(''); }} className={giftBtn2}>Different code</button></div></div>
      : result ? <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-5" data-testid="panel-verification">
          <div className={cn('flex items-start gap-4 rounded-[1.6rem] p-6', result.status === 'verified' ? 'bg-emerald text-ivory' : result.status === 'test' ? 'border border-harvest/45 bg-harvest/10 text-soil' : 'border border-border bg-card')}>
            {result.status === 'verified' ? <BadgeCheck className="h-8 w-8 shrink-0 text-harvest" /> : result.status === 'test' ? <KeyRound className="h-8 w-8 shrink-0" /> : <ShieldAlert className="h-8 w-8 shrink-0 text-muted-foreground" />}
            <div><p className="font-display text-2xl" data-testid="text-verification-status">{result.status === 'verified' ? 'Verified certificate' : result.status === 'test' ? 'Test certificate, not a real purchase' : 'Not verifiable'}</p><p className="mt-1 text-sm opacity-85" data-testid="text-verification-message">{result.message}</p></div>
          </div>
          {result.status !== 'unavailable' && <dl className="grid grid-cols-2 gap-4 rounded-2xl border border-border bg-card p-6 text-sm sm:grid-cols-3">
            <Fact k="Type" v={kind[result.kind] ?? result.kind} />{result.schemeName && <Fact k="Scheme" v={result.schemeName} />}{result.benefit && <Fact k="Benefit" v={result.benefit} />}
            {result.treeCode && <Fact k="Tree code" v={result.treeCode} mono />}{result.issuedAt && <Fact k="Issued" v={formatDate(result.issuedAt)} />}{result.certificateId && <Fact k="Certificate" v={result.certificateId} mono />}
          </dl>}
          <p className="text-xs text-muted-foreground">For privacy, verification never shows names, mobile numbers or addresses.</p>
          <button type="button" onClick={() => { setCode(''); setResult(null); }} className={giftBtn2} data-testid="button-verify-another">Verify another</button>
        </motion.div>
      : null}
    <p className="mt-10 flex items-center gap-2 text-sm text-muted-foreground"><Gift className="h-4 w-4 text-gift" />Received a harvest gift? <Link href="/redeem" className="font-semibold text-emerald underline underline-offset-4" data-testid="link-to-redeem">Redeem it here</Link></p>
  </Shell>;
}
