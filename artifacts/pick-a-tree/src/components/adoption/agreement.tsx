import type { AdoptionOffer } from '@workspace/api-client-react';

export type AgreementFields = Pick<AdoptionOffer, 'benefit' | 'inclusions' | 'exclusions' | 'risks' | 'shortfallPolicy' | 'fulfilmentPolicy' | 'deliveryRegions' | 'cancellationPolicy' | 'terms'> & { disclosures?: string };

export function AgreementText({ offer, className }: { offer: AgreementFields; className?: string }) {
  const parts: [string, string | undefined][] = [
    ['Benefit', offer.benefit], ['Included', offer.inclusions], ['Not included', offer.exclusions], ['Risks', offer.risks],
    ['Harvest shortfall', offer.shortfallPolicy], ['Fulfilment', offer.fulfilmentPolicy], ['Delivery regions', offer.deliveryRegions],
    ['Cancellation', offer.cancellationPolicy], ['Disclosures', offer.disclosures], ['Terms', offer.terms],
  ];
  return <div className={className ?? 'max-h-80 space-y-3 overflow-y-auto rounded-xl border border-border bg-background p-4 text-sm print:max-h-none print:overflow-visible'} data-testid="text-agreement">
    {parts.filter(([, v]) => v && v.trim()).map(([k, v]) => <div key={k}><p className="eyebrow text-[10px] text-muted-foreground">{k}</p><p className="mt-1 whitespace-pre-line leading-relaxed">{v}</p></div>)}
  </div>;
}
