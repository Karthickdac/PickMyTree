import { useMemo, useState } from 'react';
import {
  getListHarvestFulfilmentsQueryKey, useCreateHarvestFulfilment, useListHarvestFulfilments,
  useTransitionHarvestFulfilment, type GiftHarvestAllocation, type HarvestAllocation,
  type HarvestFulfilment, type HarvestFulfilmentInput,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { errorMessage, formatDate } from '@/lib/brand';
import { FulfilmentEvidencePanel } from './fulfilment-evidence';

const formatKg = (grams: number) => `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;
const fieldClass = 'mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm';
const buttonClass = 'rounded-full border border-emerald px-3 py-2 text-xs font-semibold text-emerald disabled:opacity-50';

type Target = { id: string; type: 'adoption' | 'gift'; label: string; grams: number; reference: string; recipientClaimed?: boolean };

export function HarvestFulfilmentPanel({
  farmId, lotId, lotCode, adoptions, gifts,
}: {
  farmId: string; lotId: string; lotCode: string;
  adoptions: HarvestAllocation[]; gifts: GiftHarvestAllocation[];
}) {
  const queryClient = useQueryClient();
  const params = useMemo(() => ({ farmId, lotId, page: 1 }), [farmId, lotId]);
  const query = useListHarvestFulfilments(params, { query: { enabled: Boolean(farmId && lotId) } });
  const create = useCreateHarvestFulfilment();
  const transition = useTransitionHarvestFulfilment();
  const [failure, setFailure] = useState('');
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [proof, setProof] = useState('');
  const pending = create.isPending || transition.isPending;
  const targets: Target[] = [
    ...adoptions.map(item => ({
      id: item.id, type: 'adoption' as const, label: `${item.schemeName} · ${item.customerName}`,
      grams: item.allocatedGrams, reference: `${lotCode}-A-${item.id.slice(0, 6)}`,
    })),
    ...gifts.map(item => ({
      id: item.id, type: 'gift' as const, label: `${item.certificateNumber} · ${item.schemeName}`,
      grams: item.allocatedGrams, reference: `${lotCode}-G-${item.certificateSequence}`,
      recipientClaimed: item.recipientClaimed,
    })),
  ];
  const packages = query.data?.items ?? [];

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: getListHarvestFulfilmentsQueryKey(params) });
  }
  function createPackage(input: HarvestFulfilmentInput) {
    setFailure('');
    create.mutate({ data: input }, {
      onSuccess: refresh,
      onError: error => setFailure(errorMessage(error)),
    });
  }
  function advance(item: HarvestFulfilment, action: 'ready' | 'dispatch' | 'delivered' | 'collected' | 'exception' | 'resolve' | 'cancel') {
    setFailure('');
    transition.mutate({
      id: item.id,
      data: {
        action,
        reason: action === 'resolve' ? 'Operations resolved the recorded fulfilment exception.' : `Operations recorded ${action} for this package.`,
        ...(action === 'dispatch' ? { carrierName: carrier.trim(), trackingReference: tracking.trim() } : {}),
        ...(['delivered', 'collected'].includes(action) ? { evidenceReference: proof.trim() } : {}),
      },
    }, {
      onSuccess: () => { setCarrier(''); setTracking(''); setProof(''); refresh(); },
      onError: error => setFailure(errorMessage(error)),
    });
  }

  return <section className="mt-5 rounded-2xl border border-leaf/30 bg-card p-4" data-testid="panel-harvest-fulfilment">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="font-semibold text-emerald">Packing and delivery</h3>
        <p className="mt-1 text-xs text-muted-foreground">Packing records track each allocated quantity. Dispatch does not mean the customer has received it.</p>
      </div>
      {query.data && <span className="text-xs text-muted-foreground">{query.data.total} packages</span>}
    </div>
    {query.isError && <p role="alert" className="mt-3 text-sm text-destructive">{errorMessage(query.error)}</p>}
    {query.isLoading && <p className="mt-3 text-sm text-muted-foreground">Loading package records…</p>}
    {targets.map(target => {
      const existing = packages.filter(item => item.allocationId === target.id && item.allocationType === target.type);
      const used = existing.filter(item => item.status !== 'cancelled').reduce((sum, item) => sum + item.quantityGrams, 0);
      const remaining = Math.max(0, target.grams - used);
      return <div key={`${target.type}-${target.id}`} className="mt-4 rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <strong className="text-emerald">{target.label}</strong>
          <span>{formatKg(used)} packed · {formatKg(remaining)} remaining</span>
        </div>
        {remaining > 0 && target.type === 'gift' && !target.recipientClaimed
          ? <p className="mt-2 text-xs text-muted-foreground">The recipient must claim this gift QR before the farm can pack its yield.</p>
          : remaining > 0 && <CreatePackageForm key={`${target.type}-${target.id}-${remaining}`}
          target={target} remaining={remaining} disabled={pending || query.isLoading}
          onCreate={createPackage}
        />}
        {existing.map(item => <div key={item.id} className="mt-3 rounded-lg bg-secondary/40 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><strong>{item.packageReference}</strong> · {formatKg(item.quantityGrams)} · {item.fulfilmentMethod} · {item.status}</span>
            {item.trackingReference && <span className="text-xs text-muted-foreground">{item.carrierName} · {item.trackingReference}</span>}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Updated {formatDate(item.updatedAt)}{item.lastEvidenceReference ? ` · Proof ${item.lastEvidenceReference}` : ''}</p>
          <FulfilmentEvidencePanel fulfilment={item} />
          <div className="mt-2 flex flex-wrap gap-2">
            {item.status === 'packed' && <button type="button" disabled={pending} className={buttonClass} onClick={() => advance(item, 'ready')}>Mark ready</button>}
            {item.status === 'ready' && item.fulfilmentMethod === 'delivery' && <div className="grid w-full gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input aria-label="Carrier name" className={fieldClass} placeholder="Carrier name" value={carrier} onChange={event => setCarrier(event.target.value)} />
              <input aria-label="Tracking reference" className={fieldClass} placeholder="Tracking reference" value={tracking} onChange={event => setTracking(event.target.value)} />
              <button type="button" disabled={pending || !carrier.trim() || !tracking.trim()} className={buttonClass} onClick={() => advance(item, 'dispatch')}>Dispatch</button>
            </div>}
            {item.status === 'ready' && item.fulfilmentMethod === 'pickup' && <div className="flex w-full gap-2">
              <input aria-label="Pickup proof reference" className={fieldClass} placeholder="Pickup proof reference" value={proof} onChange={event => setProof(event.target.value)} />
              <button type="button" disabled={pending || proof.trim().length < 5} className={buttonClass} onClick={() => advance(item, 'collected')}>Record pickup</button>
            </div>}
            {item.status === 'dispatched' && <div className="flex w-full gap-2">
              <input aria-label="Delivery proof reference" className={fieldClass} placeholder="Delivery proof reference" value={proof} onChange={event => setProof(event.target.value)} />
              <button type="button" disabled={pending || proof.trim().length < 5} className={buttonClass} onClick={() => advance(item, 'delivered')}>Record delivery</button>
            </div>}
            {item.status === 'exception' && <button type="button" disabled={pending} className={buttonClass} onClick={() => advance(item, 'resolve')}>Resolve exception</button>}
            {!['received', 'cancelled', 'exception'].includes(item.status) && <button type="button" disabled={pending} className={buttonClass} onClick={() => advance(item, 'exception')}>Record exception</button>}
            {['packed', 'ready', 'exception'].includes(item.status) && <button type="button" disabled={pending} className={buttonClass} onClick={() => advance(item, 'cancel')}>Cancel package</button>}
          </div>
        </div>)}
      </div>;
    })}
    {failure && <p role="alert" className="mt-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{failure}</p>}
  </section>;
}

function CreatePackageForm({ target, remaining, disabled, onCreate }: {
  target: Target; remaining: number; disabled: boolean; onCreate: (input: HarvestFulfilmentInput) => void;
}) {
  const [quantity, setQuantity] = useState(String(remaining));
  const [reference, setReference] = useState(target.reference);
  return <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={event => {
    event.preventDefault();
    const quantityGrams = Number(quantity);
    if (!Number.isSafeInteger(quantityGrams) || quantityGrams <= 0 || quantityGrams > remaining) return;
    onCreate({
      allocationType: target.type, allocationId: target.id, quantityGrams,
      packageReference: reference.trim(), reason: 'Packed measured harvest for the saved customer allocation.',
    });
  }}>
    <input aria-label={`Package quantity for ${target.label}`} type="number" min="1" max={remaining} step="1" className={fieldClass} value={quantity} onChange={event => setQuantity(event.target.value)} />
    <input aria-label={`Package reference for ${target.label}`} className={fieldClass} maxLength={120} value={reference} onChange={event => setReference(event.target.value)} />
    <button type="submit" disabled={disabled || !reference.trim() || !Number(quantity)} className={buttonClass}>Record packed amount</button>
  </form>;
}
