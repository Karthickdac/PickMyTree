import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  getGetInventoryBatchQueryKey, useCompleteInventoryBatchEvidenceUpload, useRequestInventoryBatchEvidenceUpload,
  type InventoryBatchEvidence, type InventoryBatchEvidenceUploadInput,
} from '@workspace/api-client-react';
import { errorMessage, humanize } from '@/lib/brand';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 8;

export function InventoryEvidencePanel({ batchId, evidence, canUpload }: {
  batchId: string;
  evidence: InventoryBatchEvidence[];
  canUpload: boolean;
}) {
  const queryClient = useQueryClient();
  const requestUpload = useRequestInventoryBatchEvidenceUpload();
  const completeUpload = useCompleteInventoryBatchEvidenceUpload();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const busy = working || requestUpload.isPending || completeUpload.isPending;
  const activeCount = evidence.filter(item => ['pending', 'ready', 'released'].includes(item.status)).length;
  const refresh = () => queryClient.invalidateQueries({ queryKey: getGetInventoryBatchQueryKey(batchId) });

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setWorking(true); setMessage(''); setError('');
    try {
      const selected = Array.from(files);
      if (selected.length > MAX_FILES || activeCount + selected.length > MAX_FILES) {
        throw new Error(`A supplier batch allows up to ${MAX_FILES} photos.`);
      }
      for (const file of selected) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > MAX_FILE_SIZE) {
          throw new Error('Choose a JPEG, PNG or WebP photo up to 10 MB.');
        }
        const upload = await requestUpload.mutateAsync({
          batchId,
          data: { name: file.name, size: file.size, contentType: file.type as InventoryBatchEvidenceUploadInput['contentType'] },
        });
        const response = await fetch(upload.uploadUrl, {
          method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
        });
        if (!response.ok) throw new Error('The photo upload did not finish. Retry this photo.');
        await completeUpload.mutateAsync({ batchId, evidenceId: upload.id });
      }
      setMessage('Private supplier photo evidence added for independent review.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      await refresh();
    } finally {
      setWorking(false);
    }
  };

  const finishPendingUpload = async (evidenceId: string) => {
    setWorking(true); setMessage(''); setError('');
    try {
      await completeUpload.mutateAsync({ batchId, evidenceId });
      setMessage('Private supplier photo is ready for review.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      await refresh();
    } finally {
      setWorking(false);
    }
  };

  return <section className="mt-5 space-y-4 rounded-2xl border border-border bg-card p-4" data-testid="panel-inventory-evidence">
    <div className="flex items-start gap-3">
      <span className="mt-0.5 rounded-full bg-emerald/10 p-2 text-emerald"><ShieldCheck className="h-4 w-4" /></span>
      <div>
        <h3 className="font-semibold text-emerald">Private supplier-batch photos</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Add photos of the received batch and its labels. Photos are sanitized, fingerprinted and visible only to staff with access to this farm. At least one validated photo is required before independent release.
        </p>
      </div>
    </div>
    {evidence.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {evidence.map(item => <article key={item.id} className="overflow-hidden rounded-xl border border-border bg-background">
        {item.sha256 && <img src={`/api/v1/inventory/batches/${batchId}/evidence/${item.id}/file`} alt={`Supplier batch photo: ${item.name}`} className="aspect-square w-full object-cover" loading="lazy" />}
        <div className="p-3">
          <p className="truncate text-sm font-medium" title={item.name}>{item.name}</p>
          <p className="mt-1 text-xs text-muted-foreground">{humanize(item.status)} · {item.uploadedByName}</p>
          {item.sha256 && <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">SHA-256 {item.sha256.slice(0, 16)}…</p>}
          {item.reviewReason && <p className="mt-2 text-xs text-muted-foreground">{item.reviewReason}</p>}
          {canUpload && item.status === 'pending' && item.ownedByMe && <button type="button" onClick={() => void finishPendingUpload(item.id)} disabled={busy} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald underline" data-testid="button-finish-inventory-upload">
            <RefreshCw className="h-3 w-3" />Finish photo upload
          </button>}
        </div>
      </article>)}
    </div> : <p className="rounded-xl bg-background p-3 text-sm text-muted-foreground">No supplier photos have been attached to this batch.</p>}
    {canUpload && <div className="space-y-2 rounded-xl border border-dashed border-border p-4">
      <label aria-disabled={busy} className={`inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory ${busy ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
        {busy ? 'Uploading privately…' : 'Add supplier photos'}
        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple disabled={busy} data-testid="input-inventory-evidence-photos" onChange={event => {
          const input = event.currentTarget;
          void uploadFiles(input.files).finally(() => { input.value = ''; });
        }} />
      </label>
      <p className="text-xs text-muted-foreground">JPEG, PNG or WebP · up to 8 photos · 10 MB each. This photo record does not replace product or safety approval.</p>
    </div>}
    {message && <p role="status" className="inline-flex items-center gap-2 text-sm text-emerald"><CheckCircle2 className="h-4 w-4" />{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive" data-testid="error-inventory-evidence">{error}</p>}
  </section>;
}
