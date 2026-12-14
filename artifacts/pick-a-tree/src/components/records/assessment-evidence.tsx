import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAssessmentEvidenceQueryKey,
  useCompleteAssessmentEvidenceUpload,
  useListAssessmentEvidence,
  useRequestAssessmentEvidenceUpload,
  type PlatformRecord,
} from '@workspace/api-client-react';
import { errorMessage, formatDate } from '@/lib/brand';
import { StatusPill } from '@/components/site/bits';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function AssessmentEvidencePanel({ record }: { record: PlatformRecord }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const listing = useListAssessmentEvidence(record.id, {
    query: { queryKey: getListAssessmentEvidenceQueryKey(record.id), refetchInterval: 30_000 },
  });
  const requestUpload = useRequestAssessmentEvidenceUpload();
  const completeUpload = useCompleteAssessmentEvidenceUpload();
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
        assessmentId: record.id,
        data: { name: file.name, size: file.size, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp' },
      });
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!response.ok) throw new Error('The private assessment photo upload did not finish. Retry the upload.');
      await completeUpload.mutateAsync({ assessmentId: record.id, evidenceId: upload.id });
      await qc.invalidateQueries({ queryKey: getListAssessmentEvidenceQueryKey(record.id) });
      setMessage('Private assessment photo uploaded. It requires an independent review before it can support a recommendation.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return <section className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5" data-testid="panel-assessment-evidence">
    <div>
      <h3 className="font-display text-xl text-emerald">Assessment evidence</h3>
      <p className="mt-1 text-sm text-muted-foreground">Private photos are sanitized and bound to this draft version. At least one approved photo is required before a care recommendation can use this assessment.</p>
    </div>
    {listing.isError && <p role="alert" className="text-sm text-destructive">Assessment photo status could not be loaded. Reopen the record or try again.</p>}
    {listing.isLoading && <p className="text-sm text-muted-foreground">Loading private photo status…</p>}
    {evidence.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {evidence.map(photo => <article key={photo.id} className="overflow-hidden rounded-xl border border-border bg-background" data-testid={`assessment-evidence-${photo.id}`}>
        {photo.fileUrl && <img src={photo.fileUrl} alt={`Private assessment photo: ${photo.name}`} className="aspect-square w-full object-cover" loading="lazy" />}
        <div className="space-y-2 p-3">
          <p className="truncate text-xs font-medium">{photo.name}</p>
          <StatusPill status={photo.status} />
          {['draft', 'rejected'].includes(record.status) && photo.sourceVersion !== record.version &&
            <p className="text-xs text-harvest">This photo belongs to an earlier draft. Add a photo for version {record.version} before submitting.</p>}
          <p className="text-[11px] text-muted-foreground">Uploaded by {photo.uploadedByName} · {formatDate(photo.createdAt)}</p>
          {photo.reviewerName && <p className="text-[11px] text-muted-foreground">Reviewed by {photo.reviewerName}</p>}
          {photo.reviewReason && <p className="text-xs text-muted-foreground">{photo.reviewReason}</p>}
        </div>
      </article>)}
    </div>}
    {listing.data?.canUpload && <label className="inline-flex cursor-pointer items-center rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory">
      {busy ? 'Uploading…' : 'Add assessment photo'}
      <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
        disabled={busy} data-testid="input-assessment-evidence"
        onChange={event => {
          const file = event.target.files?.[0];
          event.currentTarget.value = '';
          if (file) void addPhoto(file);
        }} />
    </label>}
    {listing.data?.canReview && <p className="rounded-xl border border-leaf/40 bg-sage/40 p-3 text-sm text-emerald">Review the private photos before approving this assessment. A different authorized agronomist must make the approval.</p>}
    {message && <p role="status" className="text-sm text-emerald" data-testid="message-assessment-evidence">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive" data-testid="error-assessment-evidence">{error}</p>}
  </section>;
}
