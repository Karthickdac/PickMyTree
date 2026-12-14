import type { AdoptionOffer, PublicPlanTree, PublishedPlan, Scheme } from '@workspace/api-client-react';
import { resolveAdoptionOffer } from '@/lib/adoption-flow';

export const FULFIL: Record<string, string> = {
  pickup: 'Collect from the farm',
  delivery: 'Deliver my harvest',
  'sale-settlement': 'Sell the harvest, settle proceeds later',
};
export const FULFIL_NOTE: Record<string, string> = {
  pickup: 'Pick up your share at the farm during harvest.',
  delivery: 'Harvest is packed and sent to your address.',
  'sale-settlement': 'Proceeds depend on actual yield and sale prices. Never guaranteed.',
};
export const ALLOCATION: Record<string, string> = {
  'fixed-quantity': 'Fixed quantity',
  'harvest-share': 'Share of harvest',
  'exclusive-harvest': 'Whole-tree harvest',
  'sale-proceeds': 'Sale proceeds',
};

/** One plan as shown to the family: approved offer values win over public configuration. */
export type PlanView = {
  key: string;
  name: string;
  species: string;
  variety: string;
  version: number;
  feePaise: number;
  taxBps: number;
  taxKnown: boolean;
  deliveryFeePaise: number;
  durationMonths: number;
  entitlement: string;
  description: string;
  allocationType?: string;
  fulfilmentMethods: string[];
  deliveryRegions: string;
  fulfilmentPolicy: string;
  inclusions: string;
  exclusions: string;
  risks: string;
  shortfallPolicy: string;
  cancellationPolicy: string;
  disclosures: string;
  terms: string;
  agreementVersion: string;
  assignedTrees: PublicPlanTree[];
  offer?: AdoptionOffer;
};

function view(key: string, plan?: PublishedPlan, scheme?: Scheme, offer?: AdoptionOffer, treeType?: { species: string; variety: string }): PlanView {
  return {
    key,
    name: offer?.name ?? plan?.name ?? scheme?.name ?? 'Harvest plan',
    species: plan?.species ?? treeType?.species ?? '',
    variety: plan?.variety ?? treeType?.variety ?? '',
    version: offer?.version ?? plan?.version ?? scheme?.version ?? 1,
    feePaise: offer?.feePaise ?? plan?.feePaise ?? scheme?.feePaise ?? 0,
    taxBps: offer?.taxBps ?? plan?.taxBps ?? 0,
    taxKnown: !!offer || !!plan,
    deliveryFeePaise: offer?.deliveryFeePaise ?? plan?.deliveryFeePaise ?? 0,
    durationMonths: offer?.durationMonths ?? plan?.durationMonths ?? scheme?.durationMonths ?? 0,
    entitlement: offer?.benefit || plan?.entitlement || scheme?.entitlement || '',
    description: plan?.description ?? '',
    allocationType: plan?.allocationType,
    fulfilmentMethods: offer?.fulfilmentMethods ?? plan?.fulfilmentMethods ?? [],
    deliveryRegions: offer?.deliveryRegions ?? plan?.deliveryRegions ?? '',
    fulfilmentPolicy: offer?.fulfilmentPolicy ?? plan?.fulfilmentPolicy ?? '',
    inclusions: offer?.inclusions ?? plan?.inclusions ?? '',
    exclusions: offer?.exclusions ?? plan?.exclusions ?? '',
    risks: offer?.risks ?? plan?.risks ?? '',
    shortfallPolicy: offer?.shortfallPolicy ?? plan?.shortfallPolicy ?? '',
    cancellationPolicy: offer?.cancellationPolicy ?? plan?.cancellationPolicy ?? '',
    disclosures: plan?.disclosures ?? scheme?.disclosures ?? '',
    terms: offer?.terms ?? '',
    agreementVersion: offer?.agreementVersion ?? '',
    assignedTrees: plan?.trees ?? [],
    offer,
  };
}

export function buildTreePlans(input: { treeId: string; species: string; variety?: string; plans: PublishedPlan[]; schemes: Scheme[]; offers: AdoptionOffer[] }) {
  const { treeId, species, variety = '', plans, schemes, offers } = input;
  const schemeIds = new Set(schemes.map(s => s.id));
  const forTree: PlanView[] = [];
  const seen = new Set<string>();
  const add = (key: string, plan?: PublishedPlan, scheme?: Scheme) => {
    if (seen.has(key)) return;
    seen.add(key);
    forTree.push(view(key, plan, scheme ?? schemes.find(s => s.id === key), resolveAdoptionOffer(offers, key), { species, variety }));
  };
  for (const p of plans) {
    if (p.trees.some(t => t.id === treeId) || schemeIds.has(p.id)) add(p.id, p);
  }
  for (const s of schemes) add(s.id, undefined, s);
  for (const o of offers) add(o.schemeId, plans.find(p => p.id === o.schemeId));
  const normalizedSpecies = species.trim().toLocaleLowerCase();
  const elsewhere = plans
    .filter(p => !seen.has(p.id) &&
      p.species.trim().toLocaleLowerCase() === normalizedSpecies)
    .map(p => view(p.id, p));
  return { forTree, elsewhere };
}

export function lines(text: string) {
  return text.split(/\n+/).map(s => s.replace(/^\s*[-*\u2022]\s*/, '').trim()).filter(Boolean);
}
