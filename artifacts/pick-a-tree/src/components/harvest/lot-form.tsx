import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { HarvestLotDetail, HarvestLotInput, HarvestMeasurementInput, HarvestLookups } from '@workspace/api-client-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Mode = 'create' | 'update' | 'correction';
type GradeDraft = { grade: string; kg: string };
type LossDraft = { category: string; kg: string; reason: string };
type Props = {
  mode: Mode;
  farms: HarvestLookups['farms'];
  lot?: HarvestLotDetail;
  initialFarmId?: string;
  initialTreeId?: string;
  pending: boolean;
  failure: string;
  onCancel: () => void;
  onSubmit: (input: HarvestLotInput, reason: string) => void;
};

const kgText = (grams: number) => grams ? String(grams / 1000) : '';
const toGrams = (value: string) => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 1000) : 0;
};

export function HarvestLotForm({ mode, farms, lot, initialFarmId, initialTreeId, pending, failure, onCancel, onSubmit }: Props) {
  const [farmId, setFarmId] = useState(lot?.farmId ?? initialFarmId ?? '');
  const [treeId, setTreeId] = useState(lot?.treeId ?? initialTreeId ?? '');
  const [lotCode, setLotCode] = useState(lot?.lotCode ?? '');
  const [season, setSeason] = useState(lot?.season ?? String(new Date().getFullYear()));
  const [harvestDate, setHarvestDate] = useState(lot?.harvestDate ?? new Date().toISOString().slice(0, 10));
  const [harvestTime, setHarvestTime] = useState(lot?.measurement.harvestTime ?? '');
  const [grossKg, setGrossKg] = useState(kgText(lot?.measurement.grossGrams ?? 0));
  const [retainedKg, setRetainedKg] = useState(kgText(lot?.measurement.retainedGrams ?? 0));
  const [rejectedKg, setRejectedKg] = useState(kgText(lot?.measurement.rejectedGrams ?? 0));
  const [measurementMethod, setMeasurementMethod] = useState<HarvestMeasurementInput['measurementMethod']>(lot?.measurement.measurementMethod ?? 'calibrated-scale');
  const [methodReference, setMethodReference] = useState(lot?.measurement.methodReference ?? '');
  const [calibrationReference, setCalibrationReference] = useState(lot?.measurement.calibrationReference ?? '');
  const [evidenceReference, setEvidenceReference] = useState(lot?.measurement.evidenceReference ?? '');
  const [grades, setGrades] = useState<GradeDraft[]>(lot?.measurement.gradeBreakdown.map(row => ({ grade: row.grade, kg: kgText(row.grams) })) ?? [{ grade: 'A', kg: '' }]);
  const [losses, setLosses] = useState<LossDraft[]>(lot?.measurement.lossBreakdown.map(row => ({ category: row.category, kg: kgText(row.grams), reason: row.reason })) ?? []);
  const [reason, setReason] = useState('');
  const farm = farms.find(item => item.id === farmId);
  const trees = farm?.trees ?? [];
  const grossGrams = toGrams(grossKg), retainedGrams = toGrams(retainedKg), rejectedGrams = toGrams(rejectedKg);
  const gradeBreakdown = useMemo(() => grades.map(row => ({ grade: row.grade.trim(), grams: toGrams(row.kg) })).filter(row => row.grade && row.grams > 0), [grades]);
  const lossBreakdown = useMemo(() => losses.map(row => ({ category: row.category.trim(), grams: toGrams(row.kg), reason: row.reason.trim() })).filter(row => row.category && row.grams > 0 && row.reason), [losses]);
  const gradeTotal = gradeBreakdown.reduce((sum, row) => sum + row.grams, 0);
  const lossTotal = lossBreakdown.reduce((sum, row) => sum + row.grams, 0);
  const balances = grossGrams === retainedGrams + rejectedGrams && gradeTotal === retainedGrams && lossTotal === rejectedGrams;
  const baseReady = !!farmId && !!treeId && lotCode.trim().length >= 2 && season.trim().length >= 4 && !!harvestDate &&
    grossGrams > 0 && balances && methodReference.trim().length >= 3 && evidenceReference.trim().length >= 3 &&
    (measurementMethod !== 'calibrated-scale' || calibrationReference.trim().length >= 3);
  const reasonReady = mode === 'create' || reason.trim().length >= (mode === 'correction' ? 10 : 5);
  const canSubmit = baseReady && reasonReady && !pending;

  useEffect(() => {
    if (!farmId && farms[0]) setFarmId(farms[0].id);
  }, [farmId, farms]);
  useEffect(() => {
    if (trees.length && !trees.some(tree => tree.id === treeId)) setTreeId(trees[0]!.id);
    if (!trees.length && treeId) setTreeId('');
  }, [farmId, trees, treeId]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const measurement: HarvestMeasurementInput = {
      grossGrams, retainedGrams, rejectedGrams, measurementMethod,
      methodReference: methodReference.trim(),
      calibrationReference: calibrationReference.trim() || null,
      harvestTime: harvestTime || null,
      evidenceReference: evidenceReference.trim(),
      gradeBreakdown, lossBreakdown,
    };
    onSubmit({
      farmId, treeId, lotCode: lotCode.trim().toUpperCase(), season: season.trim(), harvestDate,
      measurement,
    }, reason.trim());
  }

  const fieldClass = 'mt-1.5 bg-background';
  return (
    <form onSubmit={submit} className="space-y-6" data-testid={`form-harvest-lot-${mode}`}>
      {mode === 'create' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="harvest-farm">Farm</Label><select id="harvest-farm" value={farmId} onChange={event => { setFarmId(event.target.value); setTreeId(''); }} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" required data-testid="select-harvest-farm">
            <option value="">Choose a farm</option>{farms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></div>
          <div><Label htmlFor="harvest-tree">Tree</Label><select id="harvest-tree" value={treeId} onChange={event => setTreeId(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" required data-testid="select-harvest-tree">
            <option value="">Choose a tree</option>{trees.map(item => <option key={item.id} value={item.id}>{item.name} · {item.treeCode}</option>)}
          </select></div>
          <div><Label htmlFor="harvest-lot-code">Lot reference</Label><Input id="harvest-lot-code" value={lotCode} onChange={event => setLotCode(event.target.value)} className={fieldClass} maxLength={48} required data-testid="input-harvest-lot-code" /></div>
          <div><Label htmlFor="harvest-season">Season</Label><Input id="harvest-season" value={season} onChange={event => setSeason(event.target.value)} className={fieldClass} maxLength={32} required data-testid="input-harvest-season" /><p className="mt-1 text-xs text-muted-foreground">Use the harvest year and an optional season label.</p></div>
          <div><Label htmlFor="harvest-date">Harvest date</Label><Input id="harvest-date" type="date" value={harvestDate} onChange={event => setHarvestDate(event.target.value)} className={fieldClass} required data-testid="input-harvest-date" /></div>
        </div>
      ) : (
        <div className="rounded-xl bg-secondary/50 p-4 text-sm text-muted-foreground">
          <p className="font-semibold text-emerald">{lot?.lotCode} · {lot?.treeName}</p>
          <p>{lot?.farmName} · {lot?.season} · {lot?.harvestDate}{lot?.measurement.harvestTime ? ` · ${lot.measurement.harvestTime} India` : ''}</p>
          <p className="mt-2">This action adds a new revision. Earlier measurements and reviews remain in the record.</p>
        </div>
      )}

      <section className="space-y-4 rounded-2xl border border-border p-4 sm:p-5">
        <div><h3 className="font-semibold text-emerald">Measured quantities</h3><p className="mt-1 text-xs text-muted-foreground">Enter kilograms to three decimal places. The ledger stores exact grams.</p></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><Label htmlFor="harvest-gross">Gross (kg)</Label><Input id="harvest-gross" type="number" min="0.001" step="0.001" value={grossKg} onChange={event => setGrossKg(event.target.value)} className={fieldClass} required data-testid="input-harvest-gross" /></div>
          <div><Label htmlFor="harvest-retained">Retained (kg)</Label><Input id="harvest-retained" type="number" min="0" step="0.001" value={retainedKg} onChange={event => setRetainedKg(event.target.value)} className={fieldClass} required data-testid="input-harvest-retained" /></div>
          <div><Label htmlFor="harvest-rejected">Rejected/loss (kg)</Label><Input id="harvest-rejected" type="number" min="0" step="0.001" value={rejectedKg} onChange={event => setRejectedKg(event.target.value)} className={fieldClass} required data-testid="input-harvest-rejected" /></div>
        </div>
        <p className={`text-sm ${balances ? 'text-muted-foreground' : 'text-destructive'}`} role="status">
          Gross {kgText(grossGrams)} kg = retained {kgText(retainedGrams)} kg + rejected {kgText(rejectedGrams)} kg · grades {kgText(gradeTotal)} kg · loss records {kgText(lossTotal)} kg
        </p>
        <div className="space-y-3">
          <div className="flex items-center justify-between"><h4 className="text-sm font-semibold">Retained grades</h4><button type="button" onClick={() => setGrades(rows => [...rows, { grade: '', kg: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald"><Plus className="h-3.5 w-3.5" />Add grade</button></div>
          {grades.map((row, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <div><Label htmlFor={`grade-name-${index}`}>Grade</Label><Input id={`grade-name-${index}`} value={row.grade} onChange={event => setGrades(rows => rows.map((item, i) => i === index ? { ...item, grade: event.target.value } : item))} className={fieldClass} maxLength={40} /></div>
            <div><Label htmlFor={`grade-kg-${index}`}>Quantity (kg)</Label><Input id={`grade-kg-${index}`} type="number" min="0" step="0.001" value={row.kg} onChange={event => setGrades(rows => rows.map((item, i) => i === index ? { ...item, kg: event.target.value } : item))} className={fieldClass} /></div>
            <button type="button" aria-label={`Remove grade ${index + 1}`} onClick={() => setGrades(rows => rows.filter((_, i) => i !== index))} className="mt-6 rounded-full p-2 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
          </div>)}
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between"><h4 className="text-sm font-semibold">Loss details</h4><button type="button" onClick={() => setLosses(rows => [...rows, { category: '', kg: '', reason: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald"><Plus className="h-3.5 w-3.5" />Add loss</button></div>
          {losses.map((row, index) => <div key={index} className="grid gap-2 rounded-xl bg-secondary/30 p-3 sm:grid-cols-2">
            <div><Label htmlFor={`loss-category-${index}`}>Loss category</Label><Input id={`loss-category-${index}`} value={row.category} onChange={event => setLosses(rows => rows.map((item, i) => i === index ? { ...item, category: event.target.value } : item))} className={fieldClass} maxLength={60} /></div>
            <div><Label htmlFor={`loss-kg-${index}`}>Quantity (kg)</Label><Input id={`loss-kg-${index}`} type="number" min="0" step="0.001" value={row.kg} onChange={event => setLosses(rows => rows.map((item, i) => i === index ? { ...item, kg: event.target.value } : item))} className={fieldClass} /></div>
            <div className="sm:col-span-2"><Label htmlFor={`loss-reason-${index}`}>Reason</Label><div className="flex gap-2"><Input id={`loss-reason-${index}`} value={row.reason} onChange={event => setLosses(rows => rows.map((item, i) => i === index ? { ...item, reason: event.target.value } : item))} className={fieldClass} maxLength={500} /><button type="button" aria-label={`Remove loss ${index + 1}`} onClick={() => setLosses(rows => rows.filter((_, i) => i !== index))} className="rounded-full p-2 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button></div></div>
          </div>)}
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border border-border p-4 sm:grid-cols-2 sm:p-5">
        <div><Label htmlFor="harvest-time">Harvest time (India)</Label><Input id="harvest-time" type="time" value={harvestTime} onChange={event => setHarvestTime(event.target.value)} className={fieldClass} data-testid="input-harvest-time" /><p className="mt-1 text-xs text-muted-foreground">Optional. Add the local time when a customer plan starts or ends on this date.</p></div>
        <div><Label htmlFor="harvest-method">Measurement method</Label><select id="harvest-method" value={measurementMethod} onChange={event => setMeasurementMethod(event.target.value as HarvestMeasurementInput['measurementMethod'])} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="select-harvest-method">
          <option value="calibrated-scale">Calibrated scale</option><option value="standard-container">Standard container</option>
        </select></div>
        <div><Label htmlFor="harvest-method-reference">Equipment or method reference</Label><Input id="harvest-method-reference" value={methodReference} onChange={event => setMethodReference(event.target.value)} className={fieldClass} maxLength={160} required data-testid="input-harvest-method-reference" /></div>
        {measurementMethod === 'calibrated-scale' && <div><Label htmlFor="harvest-calibration-reference">Calibration reference</Label><Input id="harvest-calibration-reference" value={calibrationReference} onChange={event => setCalibrationReference(event.target.value)} className={fieldClass} maxLength={160} required data-testid="input-harvest-calibration-reference" /></div>}
        <div><Label htmlFor="harvest-evidence-reference">Scale ticket or source reference</Label><Input id="harvest-evidence-reference" value={evidenceReference} onChange={event => setEvidenceReference(event.target.value)} className={fieldClass} maxLength={240} required data-testid="input-harvest-evidence-reference" /><p className="mt-1 text-xs text-muted-foreground">After saving, attach at least one private photo of this measured harvest before submitting it for review.</p></div>
      </section>

      {mode !== 'create' && <div><Label htmlFor="harvest-change-reason">{mode === 'correction' ? 'Correction reason' : 'Revision reason'}</Label><Input id="harvest-change-reason" value={reason} onChange={event => setReason(event.target.value)} className={fieldClass} maxLength={1000} required data-testid="input-harvest-change-reason" /></div>}
      {failure && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive" data-testid="text-harvest-error">{failure}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={!canSubmit} className="rounded-full bg-emerald px-5 py-3 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-save-harvest-lot">{pending ? 'Saving…' : mode === 'create' ? 'Save draft lot' : mode === 'correction' ? 'Append correction' : 'Save new revision'}</button>
        <button type="button" onClick={onCancel} className="rounded-full border border-border px-5 py-3 text-sm font-semibold text-emerald">Cancel</button>
      </div>
    </form>
  );
}
