import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListObservationEvidenceQueryKey, useCompleteObservationEvidenceUpload,
  useListObservationEvidence, useRequestObservationEvidenceUpload,
  type PlatformRecord,
} from '@workspace/api-client-react';
import { errorMessage, formatDate } from '@/lib/brand';
import { StatusPill } from '@/components/site/bits';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function ObservationEvidencePanel({ record }: { record: PlatformRecord }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const listing = useListObservationEvidence(record.id, {
    query: { queryKey: getListObservationEvidenceQueryKey(record.id), refetchInterval: 30_000 },
  });
  const requestUpload = useRequestObservationEvidenceUpload();
  const completeUpload = useCompleteObservationEvidenceUpload();
  const evidence = listing.data?.items ?? [];

  const addPhoto = async (file: File) => {
    setError('');
    setMessage('');
    if (!ALLOWED.has(file.type) || file.size < 1 || file.size > MAX_BYTES) {
      setError('Choose a JPEG, PNG or WebP photo up to 10 MB.');
      return;
    }
    setBusy(true);
    try {
      const upload = await requestUpload.mutateAsync({
        observationId: record.id,
        data: { name: file.name, size: file.size, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp' },
      });
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!response.ok) throw new Error('The private photo upload did not finish. Retry the upload.');
      await completeUpload.mutateAsync({ observationId: record.id, evidenceId: upload.id });
      await qc.invalidateQueries({ queryKey: getListObservationEvidenceQueryKey(record.id) });
      setMessage('Private field photo uploaded. It will appear in the Passport only after independent review.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return <section className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5" data-testid="panel-observation-evidence">
    <div>
      <h3 className="font-display text-xl text-emerald">Private field photos</h3>
      <p className="mt-1 text-sm text-muted-foreground">Photos are sanitized and checked before upload. A new photo is required after you edit the observation; customers see approved photos only after an independent review.</p>
    </div>
    {listing.isError && <p role="alert" className="text-sm text-destructive">Photo status could not be loaded. Reopen the observation or try again.</p>}
    {listing.isLoading && <p className="text-sm text-muted-foreground">Loading private photo status…</p>}
    {evidence.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {evidence.map(photo => <article key={photo.id} className="overflow-hidden rounded-xl border border-border bg-background" data-testid={`observation-evidence-${photo.id}`}>
        {photo.fileUrl && <img src={photo.fileUrl} alt={`Private field photo: ${photo.name}`} className="aspect-square w-full object-cover" loading="lazy" />}
        <div className="space-y-2 p-3">
          <p className="truncate text-xs font-medium">{photo.name}</p>
          <StatusPill status={photo.status} />
          {['draft', 'rejected'].includes(record.status) && photo.sourceVersion !== record.version &&
            <p className="text-xs text-harvest">This photo belongs to an earlier draft. Add a photo for version {record.version} before submitting.</p>}
          <p className="text-[11px] text-muted-foreground">Uploaded by {photo.uploadedByName} · {formatDate(photo.createdAt)}</p>
          {photo.reviewerName && <p className="text-[11px] text-muted-foreground">Reviewed by {photo.reviewerName}</p>}
          {photo.sha256 && <p className="break-all font-mono text-[10px] text-muted-foreground">SHA-256 {photo.sha256}</p>}
          {photo.reviewReason && <p className="text-xs text-muted-foreground">{photo.reviewReason}</p>}
        </div>
      </article>)}
    </div>}
    {listing.data?.canUpload && <label className="inline-flex cursor-pointer items-center rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50">
      {busy ? 'Uploading…' : 'Add field photo'}
      <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
        disabled={busy} data-testid="input-observation-evidence"
        onChange={event => {
          const file = event.target.files?.[0];
          event.currentTarget.value = '';
          if (file) void addPhoto(file);
        }} />
    </label>}
    {!listing.isLoading && !listing.data?.canUpload && ['draft', 'rejected'].includes(record.status) &&
      <p className="text-xs text-muted-foreground">A recent staff verification and an authorized farm scope are required to add photos.</p>}
    {listing.data?.canReview && <p className="rounded-xl border border-leaf/40 bg-sage/40 p-3 text-sm text-emerald">Review the photos above before approving this observation. Approval publishes the observation and its approved photos to the adopting customer’s Passport.</p>}
    {message && <p role="status" className="text-sm text-emerald" data-testid="message-observation-evidence">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive" data-testid="error-observation-evidence">{error}</p>}
  </section>;
}
