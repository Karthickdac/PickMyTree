import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Clipboard, ExternalLink, FileText, LockKeyhole, RefreshCw, ShieldCheck, TreeDeciduous, Users } from "lucide-react";
import {
  getListOfficeBookingsQueryKey, getGetMeQueryKey, useClaimOfficeBooking, useCreateOfficeBooking,
  useRecordOfficeCashPayment,
  useGetMe, useListOfficeBookings, useListPublicTrees, useGetAdoptionCheckout,
  getGetAdoptionCheckoutQueryKey, type OfficeBooking, type OfficeBookingInput,
} from "@workspace/api-client-react";
import { AppHeading, AppShell, type NavItem } from "@/components/app-shell";
import { EmptyState, ErrorState } from "@/components/site/bits";
import { Skeleton } from "@/components/ui/skeleton";
import { basePath, errorMessage, formatDate, formatPaise, useSeo } from "@/lib/brand";
import { useToast } from "@/hooks/use-toast";

const nav: NavItem[] = [
  { href: "/workspace", label: "Workspace", icon: Users },
  { href: "/manage/office-bookings", label: "Office bookings", icon: TreeDeciduous },
];
const control = "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground focus:border-leaf focus:outline-none focus:ring-2 focus:ring-leaf/20";
const primary = "inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50";
const outline = "inline-flex items-center justify-center gap-2 rounded-full border border-emerald px-4 py-2 text-sm font-semibold text-emerald transition-colors hover:bg-secondary/50 disabled:opacity-50";

const statusMap: Record<OfficeBooking["status"], { label: string; tone: string }> = {
  "cash-received": { label: "Cash recorded", tone: "bg-leaf/15 text-emerald" },
  "cash-due": { label: "Cash due", tone: "bg-harvest/15 text-soil" },
  "link-open": { label: "Link open", tone: "bg-harvest/15 text-soil" },
  "checkout-started": { label: "Checkout started", tone: "bg-harvest/15 text-soil" },
  active: { label: "Paid", tone: "bg-leaf/15 text-emerald" },
  expired: { label: "Expired", tone: "bg-muted text-muted-foreground" },
  claimed: { label: "Claimed", tone: "bg-secondary text-emerald" },
};
export function filterTreesBySpecies<T extends { species: string }>(trees: readonly T[], species: string): T[] {
  const selected = species.trim().toLowerCase();
  return selected ? trees.filter((tree) => tree.species.trim().toLowerCase() === selected) : [];
}
function fullUrl(value: string) {
  if (/^https?:\/\//i.test(value)) return value;
  return new URL(`${basePath}${value.startsWith("/") ? value : `/${value}`}`, window.location.origin).toString();
}

export function OfficeBookingsPage() {
  useSeo("Office bookings", "Record counter bookings and create customer-specific checkout links.");
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey() } });
  const roles = me.data?.roles ?? [];
  const allowed = roles.some((role) => ["super-administrator", "administrator", "office-staff"].includes(role));
  if (me.isLoading) return <AppShell nav={nav} zone="Office bookings"><Skeleton className="h-10 w-1/3" /><Skeleton className="mt-6 h-72 rounded-2xl" /></AppShell>;
  if (!allowed) return <AppShell nav={nav} zone="Office bookings"><EmptyState icon={<LockKeyhole className="h-6 w-6" />} title="Office access is required." body="This counter workspace is available to office staff and administrators."><Link href="/portal" className={primary}>Return to account</Link></EmptyState></AppShell>;
  return <AppShell nav={nav} zone="Office bookings"><OfficeBookingWorkspace /></AppShell>;
}

function OfficeBookingWorkspace() {
  const queryClient = useQueryClient();
  const records = useListOfficeBookings();
  const treesQuery = useListPublicTrees({});
  const create = useCreateOfficeBooking();
  const { toast } = useToast();
  const trees = treesQuery.data ?? [];
  const [treeSpecies, setTreeSpecies] = useState("");
  const [treeId, setTreeId] = useState("");
  const treeTypes = useMemo(
    () => [...new Set(trees.map((tree) => tree.species.trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b)),
    [trees],
  );
  const treesOfType = useMemo(
    () => filterTreesBySpecies(trees, treeSpecies),
    [trees, treeSpecies],
  );
  const checkout = useGetAdoptionCheckout(treeId, { query: { enabled: !!treeId, queryKey: getGetAdoptionCheckoutQueryKey(treeId) } });
  const [offerId, setOfferId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "online">("cash");
  const [consentMethod, setConsentMethod] = useState<OfficeBookingInput["consentMethod"]>("signed-paper");
  const [fulfilment, setFulfilment] = useState<OfficeBookingInput["fulfilment"]>("pickup");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("+91");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrLine2, setAddrLine2] = useState("");
  const [addrPin, setAddrPin] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrState, setAddrState] = useState("");
  const [pinNote, setPinNote] = useState("");
  const cityEdited = useRef(false), stateEdited = useRef(false);
  const address = [addrLine1.trim(), addrLine2.trim(), addrCity.trim(), addrState.trim()].filter(Boolean).join(", ") + (addrPin ? ` – ${addrPin}` : "");
  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(addrPin)) { setPinNote(addrPin ? "Enter the 6-digit PIN code." : ""); return; }
    const timer = window.setTimeout(() => {
      fetch(`${basePath}/api/v1/public/pincode/${addrPin}`).then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!r.ok || !body?.city) { setPinNote("PIN not found — type city and state yourself."); return; }
        if (!cityEdited.current) setAddrCity(body.city);
        if (!stateEdited.current) setAddrState(body.state);
        setPinNote(`City and state auto-filled from PIN ${addrPin}. You can edit them.`);
      }).catch(() => setPinNote("PIN lookup unavailable — type city and state yourself."));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [addrPin]);
  const [reference, setReference] = useState("");
  const [receipt, setReceipt] = useState("");
  const [created, setCreated] = useState<OfficeBooking | null>(null);
  const offer = checkout.data?.offers.find((item) => item.id === offerId);
  const availableOffers = checkout.data?.offers ?? [];
  const liveCollectionReady = checkout.data?.payment.mode === "live" && checkout.data.payment.acceptingPayments;
  const canSubmit = !!treeId && !!offerId && customerName.trim().length >= 2 && /^\+[1-9][0-9]{7,14}$/.test(customerPhone.trim()) &&
    (paymentMethod !== "cash" || consentMethod !== "signed-paper" || (receipt.trim().length >= 3 && reference.trim().length >= 3)) &&
    (fulfilment !== "delivery" || (addrLine1.trim().length > 0 && /^[1-9]\d{5}$/.test(addrPin) && addrCity.trim().length > 0 && addrState.trim().length > 0));
  const cashCount = useMemo(() => (records.data?.items ?? []).filter((item) =>
    item.paymentMethod === "cash" && ["cash-received", "active", "claimed"].includes(item.status),
  ).length, [records.data]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || create.isPending) return;
    setCreated(null);
    const payload: OfficeBookingInput = {
      treeId, offerId, customerName: customerName.trim(), customerPhone: customerPhone.trim(),
      fulfilment, paymentMethod, consentMethod: paymentMethod === "online" ? "customer-otp" : consentMethod,
      ...(fulfilment === "delivery" ? { deliveryAddress: address.trim() } : {}),
      ...(paymentMethod === "cash" && consentMethod === "signed-paper" ? { consentReference: reference.trim(), cashReceiptReference: receipt.trim() } : {}),
    };
    create.mutate({ data: payload }, {
      onSuccess: (booking) => {
        setCreated(booking);
        setCustomerName(""); setCustomerPhone("+91"); setReference(""); setReceipt(""); setAddrLine1(""); setAddrLine2(""); setAddrPin(""); setAddrCity(""); setAddrState("");
        toast({ title: paymentMethod === "cash" && consentMethod === "signed-paper" ? "Cash booking recorded" : paymentMethod === "cash" ? "Customer consent link created" : "Customer checkout link created" });
        void queryClient.invalidateQueries({ queryKey: getListOfficeBookingsQueryKey() });
      },
      onError: (error) => toast({ title: "Booking could not be created", description: errorMessage(error), variant: "destructive" }),
    });
  }

  return <>
    <AppHeading eyebrow="Counter workspace" title="Office bookings" />
    <div className="mb-7 grid gap-4 sm:grid-cols-[1fr_auto]">
      <div className="rounded-2xl border border-leaf/25 bg-leaf/5 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-emerald"><ShieldCheck className="h-4 w-4" />A clear record, every time</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">For cash, record signed-paper consent and the receipt now, or send an OTP-consent link and record cash after the customer accepts. Online links use customer OTP. Links are copied or shared in your browser only.</p>
      </div>
      <div className="flex min-w-40 flex-col justify-center rounded-2xl bg-emerald px-5 py-4 text-ivory"><span className="eyebrow text-ivory/60">Recorded cash</span><strong className="mt-1 font-display text-3xl">{cashCount}</strong></div>
    </div>
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section className="rounded-2xl border border-border bg-card p-5 md:p-6">
        <p className="eyebrow text-harvest">New transaction</p>
        <h2 className="mt-1 font-display text-2xl text-emerald">Book at the counter</h2>
        <form className="mt-5 space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Customer name<input required minLength={2} maxLength={120} value={customerName} onChange={(event) => setCustomerName(event.target.value)} className={control} data-testid="input-office-customer-name" /></label>
            <label className="grid gap-1.5 text-sm font-medium">Mobile number<input required type="tel" inputMode="tel" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="+919876543210" className={control} data-testid="input-office-customer-phone" /><span className="text-[11px] text-muted-foreground">Include country code, for example +91.</span></label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Tree type<select required value={treeSpecies} className={control} disabled={treesQuery.isLoading || treesQuery.isError} onChange={(event) => { setTreeSpecies(event.target.value); setTreeId(""); setOfferId(""); setCreated(null); }} data-testid="select-office-tree-type"><option value="">Choose a type</option>{treeTypes.map((species) => <option key={species} value={species}>{species}</option>)}</select></label>
            <label className="grid gap-1.5 text-sm font-medium">Tree<select required value={treeId} className={control} disabled={!treeSpecies || treesQuery.isLoading || treesQuery.isError} onChange={(event) => { setTreeId(event.target.value); setOfferId(""); setCreated(null); }} data-testid="select-office-tree"><option value="">{treeSpecies ? `Choose a ${treeSpecies} tree` : "Choose a tree type first"}</option>{treesOfType.map((tree) => <option key={tree.id} value={tree.id}>{tree.name} · {tree.farmName}</option>)}</select></label>
          </div>
          {treesQuery.isLoading && <Skeleton className="h-11 rounded-xl" />}
          {treesQuery.isError && <ErrorState message={errorMessage(treesQuery.error)} onRetry={() => treesQuery.refetch()} />}
          {!!treeSpecies && !treesQuery.isLoading && !treesQuery.isError && treesOfType.length === 0 && <p className="rounded-xl border border-harvest/30 bg-harvest/10 p-3 text-sm text-soil">No listed {treeSpecies} trees are currently available to book.</p>}
          <label className="grid gap-1.5 text-sm font-medium">Current offer<select required value={offerId} className={control} disabled={!treeId || checkout.isLoading || checkout.isError} onChange={(event) => setOfferId(event.target.value)} data-testid="select-office-offer"><option value="">Choose an offer for this tree</option>{availableOffers.map((item) => <option key={item.id} value={item.id}>{item.name} · {formatPaise(item.feePaise)}</option>)}</select></label>
          {checkout.isLoading && <div className="space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-11 rounded-xl" /></div>}
          {checkout.isError && <ErrorState message={errorMessage(checkout.error)} onRetry={() => checkout.refetch()} />}
          {checkout.data && availableOffers.length === 0 && <p className="rounded-xl border border-harvest/30 bg-harvest/10 p-3 text-sm text-soil">No active online offers are available for this tree.</p>}
           {checkout.data && !liveCollectionReady && <p className="rounded-xl border border-harvest/30 bg-harvest/10 p-3 text-sm text-soil">Office bookings are available only after owner-enabled live collection is ready. Test or unconfigured payment mode cannot create real office bookings.</p>}
          {offer && <div className="flex items-center justify-between rounded-xl bg-secondary/60 px-4 py-3 text-sm"><span>{offer.name} · {offer.durationMonths} months</span><strong className="font-mono text-emerald">{formatPaise(offer.feePaise)}</strong></div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Fulfilment<select className={control} value={fulfilment} onChange={(event) => setFulfilment(event.target.value as OfficeBookingInput["fulfilment"])} data-testid="select-office-fulfilment"><option value="pickup">Pickup</option><option value="delivery">Delivery</option><option value="sale-settlement">Sale settlement</option></select></label>
            <fieldset className="grid gap-1.5 text-sm"><legend className="font-medium">Payment method</legend><div className="flex gap-2">
              {(["cash", "online"] as const).map((method) => <button key={method} type="button" role="radio" aria-checked={paymentMethod === method} onClick={() => { setPaymentMethod(method); setReference(""); setReceipt(""); }} className={`flex-1 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${paymentMethod === method ? "border-emerald bg-secondary text-emerald" : "border-border text-muted-foreground hover:border-leaf"}`} data-testid={`option-office-payment-${method}`}>{method === "cash" ? "Cash at counter" : "Online checkout"}</button>)}
            </div></fieldset>
          </div>
          {fulfilment === "delivery" && <div className="grid gap-4 rounded-xl border border-border p-4">
            <label className="grid gap-1.5 text-sm font-medium">Address line 1<input required maxLength={200} autoComplete="address-line1" value={addrLine1} onChange={(event) => setAddrLine1(event.target.value)} className={control} placeholder="House / flat number, street" data-testid="input-office-address-line1" /></label>
            <label className="grid gap-1.5 text-sm font-medium">Address line 2 <span className="font-normal text-muted-foreground">(optional)</span><input maxLength={200} autoComplete="address-line2" value={addrLine2} onChange={(event) => setAddrLine2(event.target.value)} className={control} placeholder="Area, landmark" data-testid="input-office-address-line2" /></label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium">PIN code<input required inputMode="numeric" autoComplete="postal-code" maxLength={6} value={addrPin} onChange={(event) => { cityEdited.current = false; stateEdited.current = false; setAddrPin(event.target.value.replace(/\D/g, "").slice(0, 6)); }} className={control} placeholder="624001" data-testid="input-office-pin" /></label>
              <label className="grid gap-1.5 text-sm font-medium">City<input required maxLength={80} autoComplete="address-level2" value={addrCity} onChange={(event) => { cityEdited.current = true; setAddrCity(event.target.value); }} className={control} placeholder="Auto-filled from PIN" data-testid="input-office-city" /></label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">State<input required maxLength={80} autoComplete="address-level1" value={addrState} onChange={(event) => { stateEdited.current = true; setAddrState(event.target.value); }} className={control} placeholder="Auto-filled from PIN" data-testid="input-office-state" /></label>
            {pinNote && <p className="text-xs text-muted-foreground" role="status">{pinNote}</p>}
          </div>}
           {paymentMethod === "cash" ? <div className="space-y-3 rounded-xl border border-leaf/25 bg-leaf/5 p-4">
             <fieldset className="grid gap-2 text-sm"><legend className="font-medium">Consent method</legend><div className="grid gap-2 sm:grid-cols-2">
               {(["signed-paper", "customer-otp"] as const).map((method) => <button key={method} type="button" role="radio" aria-checked={consentMethod === method} onClick={() => { setConsentMethod(method); setReference(""); setReceipt(""); }} className={`rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-colors ${consentMethod === method ? "border-emerald bg-secondary text-emerald" : "border-border text-muted-foreground hover:border-leaf"}`} data-testid={`option-office-consent-${method}`}>{method === "signed-paper" ? "Signed-paper consent" : "Customer OTP consent"}</button>)}
             </div></fieldset>
             {consentMethod === "signed-paper" ? <div className="grid gap-4 sm:grid-cols-2">
               <label className="grid gap-1.5 text-sm font-medium">Signed-paper consent reference<input required minLength={3} maxLength={160} value={reference} onChange={(event) => setReference(event.target.value)} className={control} placeholder="Form or register reference" data-testid="input-office-consent-reference" /></label>
               <label className="grid gap-1.5 text-sm font-medium">Cash receipt reference<input required minLength={3} maxLength={160} value={receipt} onChange={(event) => setReceipt(event.target.value)} className={control} placeholder="Receipt number" data-testid="input-office-receipt-reference" /></label>
               <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">Record the signed-consent reference and cash receipt now. The customer can claim this booking later by OTP.</p>
             </div> : <p className="text-xs leading-relaxed text-muted-foreground">Create a private link for the customer to sign in and accept the agreement. The booking stays pending until office staff records the cash receipt.</p>}
           </div> : <p className="rounded-xl border border-harvest/25 bg-harvest/10 p-3 text-sm text-soil">Customer OTP consent is required. The customer signs in with this phone number and completes payment online.</p>}
          <button type="submit" disabled={!canSubmit || create.isPending || treesQuery.isLoading || !liveCollectionReady} className={`${primary} w-full`} data-testid="button-create-office-booking">{create.isPending ? "Saving booking…" : paymentMethod === "cash" ? "Record cash booking" : "Create customer checkout link"}<ArrowRight className="h-4 w-4" /></button>
          {create.isError && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errorMessage(create.error)} Check the customer, selection and references, then try again.</p>}
        </form>
        {created && <CreatedResult booking={created} />}
      </section>
      <section className="rounded-2xl border border-border bg-card p-5 md:p-6" aria-labelledby="recent-office-title">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="eyebrow text-harvest">Transaction log</p><h2 id="recent-office-title" className="mt-1 font-display text-2xl text-emerald">Recent bookings</h2></div><button type="button" onClick={() => void records.refetch()} className={outline} data-testid="button-refresh-office-bookings"><RefreshCw className={`h-4 w-4 ${records.isFetching ? "animate-spin" : ""}`} />Refresh</button></div>
        {records.isLoading ? <div className="mt-5 space-y-3">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-32 rounded-xl" />)}</div>
          : records.isError ? <div className="mt-5 space-y-3"><ErrorState message={errorMessage(records.error)} onRetry={() => records.refetch()} />{/second-factor|MFA/i.test(errorMessage(records.error)) && <div className="rounded-xl border border-harvest/30 bg-harvest/10 p-4 text-sm text-soil"><p className="font-semibold">Second-factor verification needed</p><p className="mt-1">Office bookings move money and records, so a recent second factor (authenticator app) is required — mobile OTP alone is not enough. Verify, then return here.</p><a href={`${basePath}/api/auth/step-up?returnTo=${encodeURIComponent("/manage/office-bookings")}`} className={`${primary} mt-3`} data-testid="link-office-step-up">Verify second factor</a></div>}</div>
          : records.data?.items.length ? <div className="mt-5 space-y-3">{records.data.items.map((booking) => <BookingRow key={booking.id} booking={booking} />)}</div>
          : <div className="mt-5 rounded-2xl border border-dashed border-leaf/30 bg-secondary/20 p-8 text-center"><div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-secondary text-emerald"><FileText className="h-5 w-5" /></div><h3 className="mt-3 font-display text-lg text-emerald">No counter bookings yet</h3><p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Your cash records and customer checkout links will appear here with payment and claim status.</p></div>}
      </section>
    </div>
  </>;
}

function CreatedResult({ booking }: { booking: OfficeBooking }) {
  const [copied, setCopied] = useState(false);
  const resource = booking.claimUrl ?? booking.checkoutUrl;
  const href = resource ? fullUrl(resource) : "";
  async function copy() { if (!href) return; await navigator.clipboard.writeText(href); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
  const title = booking.paymentMethod === "cash" && booking.consentMethod === "signed-paper"
    ? "Cash booking recorded"
    : booking.paymentMethod === "cash" ? "Customer consent link ready" : "Customer checkout link ready";
  return <div className="mt-5 rounded-xl border border-leaf/35 bg-leaf/5 p-4" role="status" data-testid="panel-office-created">
    <p className="flex items-center gap-2 font-semibold text-emerald"><Check className="h-4 w-4" />{title}</p>
    <p className="mt-1 text-sm text-muted-foreground">{booking.treeName} · {booking.schemeName} · {formatPaise(booking.totalPaise)}</p>
    {href && <><a className="mt-3 block break-all font-mono text-xs text-emerald underline" href={href} target="_blank" rel="noreferrer" data-testid="link-office-created">{href}</a><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={copy} className={outline} data-testid="button-copy-office-link"><Clipboard className="h-4 w-4" />{copied ? "Copied" : "Copy link"}</button><a className={outline} href={href} target="_blank" rel="noreferrer" data-testid="button-open-office-link"><ExternalLink className="h-4 w-4" />Open link</a></div></>}
    {booking.consentMethod === "customer-otp" && <p className="mt-3 text-xs text-muted-foreground">{booking.paymentMethod === "cash" ? "The customer must sign in and accept the agreement before you record the cash receipt. " : ""}No SMS or WhatsApp has been sent. Share this link yourself.</p>}
  </div>;
}

function BookingRow({ booking }: { booking: OfficeBooking }) {
  const [copied, setCopied] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");
  const collectCash = useRecordOfficeCashPayment();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const status = statusMap[booking.status];
  const shareable = booking.claimUrl ?? booking.checkoutUrl;
  const url = shareable ? fullUrl(shareable) : "";
  async function copy() { if (!url) return; await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
  function recordCash(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reference = receipt.trim();
    if (reference.length < 3 || collectCash.isPending) return;
    setError("");
    collectCash.mutate({ bookingId: booking.id, data: { cashReceiptReference: reference } }, {
      onSuccess: () => {
        setReceipt("");
        toast({ title: "Cash receipt recorded", description: "The adoption is active and its certificate is ready." });
        void queryClient.invalidateQueries({ queryKey: getListOfficeBookingsQueryKey() });
      },
      onError: (reason) => setError(errorMessage(reason)),
    });
  }
  return <article className="rounded-xl border border-border bg-background/60 p-4 transition-colors hover:border-leaf/40" data-testid={`row-office-booking-${booking.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-emerald">{booking.customerName}</p><p className="mt-0.5 text-xs text-muted-foreground">{booking.customerPhoneMasked} · {booking.treeName} · {booking.schemeName}</p></div><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${status.tone}`} data-testid={`status-office-${booking.id}`}>{status.label}</span></div>
    <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-4"><div><span className="eyebrow text-[9px] text-muted-foreground">Amount</span><p className="mt-1 font-mono font-semibold text-emerald">{formatPaise(booking.totalPaise)}</p></div><div><span className="eyebrow text-[9px] text-muted-foreground">Method</span><p className="mt-1">{booking.paymentMethod === "cash" ? `Cash · ${booking.consentMethod === "signed-paper" ? "signed paper" : "customer OTP"}` : "Online · customer OTP"}</p></div><div><span className="eyebrow text-[9px] text-muted-foreground">Reference</span><p className="mt-1 font-mono">{booking.cashReceiptReference ?? booking.orderId ?? "—"}</p></div><div><span className="eyebrow text-[9px] text-muted-foreground">Recorded</span><p className="mt-1">{formatDate(booking.createdAt)}</p></div></div>
    {(url || booking.certificateUrl) && <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">{url && <button type="button" onClick={copy} className={outline} data-testid={`button-copy-office-${booking.id}`}><Clipboard className="h-3.5 w-3.5" />{copied ? "Copied" : booking.claimUrl ? "Copy claim link" : "Copy checkout link"}</button>}{booking.certificateUrl && <a href={`${basePath}${booking.certificateUrl}`} className={outline} target="_blank" rel="noreferrer" data-testid={`link-certificate-office-${booking.id}`}><FileText className="h-3.5 w-3.5" />Print certificate</a>}</div>}
    {booking.status === "cash-due" && <form onSubmit={recordCash} className="mt-3 grid gap-2 rounded-xl border border-harvest/30 bg-harvest/10 p-3 sm:grid-cols-[1fr_auto] sm:items-end" data-testid={`form-collect-cash-${booking.id}`}>
      <label className="grid gap-1.5 text-xs font-medium">Cash receipt reference<input required minLength={3} maxLength={160} value={receipt} onChange={(event) => setReceipt(event.target.value)} className={control} placeholder="Receipt number" data-testid={`input-collect-cash-${booking.id}`} /></label>
      <button type="submit" disabled={receipt.trim().length < 3 || collectCash.isPending} className={primary} data-testid={`button-collect-cash-${booking.id}`}>{collectCash.isPending ? "Recording…" : "Confirm cash received"}</button>
      {error && <p role="alert" className="text-xs text-destructive sm:col-span-2">{error}</p>}
    </form>}
    {booking.paymentMethod === "cash" && !booking.identityClaimed && booking.status !== "claimed" && <p className="mt-2 text-[11px] text-muted-foreground">Awaiting customer identity claim after sign-in.</p>}
  </article>;
}

export function ClaimOfficeBookingPage() {
  useSeo("Claim your tree booking", "Sign in to claim a tree adoption booked at an office.");
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(useSearch());
  const token = params.get("token") ?? params.get("claimToken") ?? "";
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const claim = useClaimOfficeBooking();
  const { toast } = useToast();
  const [claimed, setClaimed] = useState(false);
  const returnTo = `/claim-office-booking?token=${encodeURIComponent(token)}`;
  function doClaim() {
    if (!me.data || !token || claim.isPending || claimed) return;
    claim.mutate({ data: { token } }, {
      onSuccess: () => { setClaimed(true); toast({ title: "Booking claimed", description: "Your office booking is now linked to this signed-in account." }); },
      onError: (error) => toast({ title: "Could not claim booking", description: errorMessage(error), variant: "destructive" }),
    });
  }
  if (me.isLoading) return <div className="mx-auto max-w-2xl px-5 py-16"><Skeleton className="h-10 w-1/2" /><Skeleton className="mt-5 h-48 rounded-2xl" /></div>;
  if (!me.data) return <div className="topo-bg min-h-[100dvh] px-5 py-16"><div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-7 md:p-10"><p className="eyebrow text-harvest">Office booking</p><h1 className="mt-2 font-display text-3xl text-emerald">Sign in to claim your tree</h1><p className="mt-3 text-sm leading-relaxed text-muted-foreground">Use the mobile number given to the office staff. We’ll only connect the booking after your existing secure sign-in is complete.</p><Link href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`} className={`${primary} mt-6`} data-testid="link-claim-signin">Sign in with mobile<ArrowRight className="h-4 w-4" /></Link>{!token && <p className="mt-4 rounded-xl bg-harvest/10 p-3 text-sm text-soil">This claim link is missing its token. Ask the office for the original link.</p>}</div></div>;
  return <div className="topo-bg min-h-[100dvh] px-5 py-16"><div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-7 md:p-10"><p className="eyebrow text-harvest">Identity confirmation</p><h1 className="mt-2 font-display text-3xl text-emerald">{claimed ? "Booking claimed" : "Claim your office booking"}</h1><p className="mt-3 text-sm leading-relaxed text-muted-foreground">{claimed ? "Your cash booking is now associated with your account. You can find it in your adoption portal." : `Signed in as ${me.data.profile.displayName || me.data.displayName}. Continue to connect the booking to this account.`}</p>{!claimed && <button type="button" disabled={!token || claim.isPending} onClick={doClaim} className={`${primary} mt-6`} data-testid="button-claim-office">{claim.isPending ? "Connecting booking…" : "Claim this booking"}<ArrowRight className="h-4 w-4" /></button>}{claim.isError && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errorMessage(claim.error)} Confirm you signed in with the customer’s office phone number, then try again.</p>}{claimed && <Link href="/portal" className={`${primary} mt-6`} data-testid="link-claimed-portal">Open my account<ArrowRight className="h-4 w-4" /></Link>}</div></div>;
}
