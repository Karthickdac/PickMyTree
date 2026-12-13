import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListFarmAuthorityDocumentsQueryKey, useCompleteFarmAuthorityDocumentUpload,
  useListFarmAuthorityDocuments, useRequestFarmAuthorityDocumentUpload, useReviewFarmAuthorityDocument,
} from '@workspace/api-client-react';
import { errorMessage, formatDate } from '@/lib/brand';
import { StatusPill } from '@/components/site/bits';

const MAX_BYTES = 20 * 1024 * 1024;

export function FarmAuthorityDocumentsPanel({ farmId, version }: { farmId: string; version: number }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const listing = useListFarmAuthorityDocuments(farmId, {
    query: { queryKey: getListFarmAuthorityDocumentsQueryKey(farmId), refetchInterval: 30_000 },
  });
  useEffect(() => { void qc.invalidateQueries({ queryKey: getListFarmAuthorityDocumentsQueryKey(farmId) }); }, [farmId, version, qc]);
  const requestUpload = useRequestFarmAuthorityDocumentUpload();
  const completeUpload = useCompleteFarmAuthorityDocumentUpload();
  const review = useReviewFarmAuthorityDocument();

  const addDocument = async (file: File) => {
    setError(''); setMessage('');
    if (file.type !== 'application/pdf' || file.size < 1 || file.size > MAX_BYTES) {
      setError('Choose a readable PDF up to 20 MB. Do not include unnecessary personal information.'); return;
    }
    setBusy(true);
    try {
      const upload = await requestUpload.mutateAsync({ farmId, data: { name: file.name, size: file.size, contentType: 'application/pdf' } });
      const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file });
      if (!response.ok) throw new Error('The private PDF upload did not finish. Retry the upload.');
      await completeUpload.mutateAsync({ farmId, evidenceId: upload.id });
      await qc.invalidateQueries({ queryKey: getListFarmAuthorityDocumentsQueryKey(farmId) });
      setMessage('Private authority PDF uploaded. A different administrator must review it before this farm can be approved.');
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };

  const reviewDocument = async (evidenceId: string, decision: 'approve' | 'reject', sourceVersion: number) => {
    const reason = reviewReasons[evidenceId]?.trim() ?? '';
    if (reason.length < 10) { setError('Enter at least 10 characters explaining the document review.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      await review.mutateAsync({ farmId, evidenceId, data: { decision, reason, sourceVersion } });
      await qc.invalidateQueries({ queryKey: getListFarmAuthorityDocumentsQueryKey(farmId) });
      setReviewReasons(value => ({ ...value, [evidenceId]: '' }));
      setMessage(decision === 'approve' ? 'Authority document independently approved for its current farm revision.' : 'Authority document rejected. Upload a corrected document for review.');
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };

  return <section className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5" data-testid="panel-farm-authority-documents">
    <div>
      <h3 className="font-display text-xl text-emerald">Private farm authority documents</h3>
      <p className="mt-1 text-sm text-muted-foreground">Upload the executed authority or farm agreement PDF. It stays private, is tied to farm version {version}, and requires a different administrator’s review.</p>
    </div>
    {listing.isError && <p role="alert" className="text-sm text-destructive">Authority-document status could not be loaded. Reopen this farm or retry.</p>}
    {listing.isLoading && <p className="text-sm text-muted-foreground">Loading private authority documents…</p>}
    {listing.data?.items.length ? <div className="space-y-3">
      {listing.data.items.map(document => <article key={document.id} className="rounded-xl border border-border bg-background p-4" data-testid={`farm-authority-document-${document.id}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-medium">{document.name}</p><p className="text-xs text-muted-foreground">Version {document.sourceVersion} · Uploaded {formatDate(document.createdAt)}</p></div>
          <StatusPill status={document.status} />
        </div>
        {document.fileUrl && <a href={document.fileUrl} className="mt-3 inline-flex rounded-full border border-emerald px-4 py-2 text-sm font-medium text-emerald">Download private source PDF</a>}
        {document.sha256 && <p className="mt-2 break-all font-mono text-[10px] text-muted-foreground">SHA-256 {document.sha256}</p>}
        {document.reviewReason && <p className="mt-2 text-xs text-muted-foreground">{document.reviewReason}</p>}
        {document.sourceVersion !== version && <p className="mt-2 text-xs text-harvest">This document is for an earlier farm revision. Upload and review authority evidence for the current version.</p>}
        {document.canReview && <div className="mt-3 space-y-2">
          <label className="block text-xs font-medium" htmlFor={`authority-review-${document.id}`}>Review reason</label>
          <textarea id={`authority-review-${document.id}`} rows={2} value={reviewReasons[document.id] ?? ''}
            onChange={event => setReviewReasons(current => ({ ...current, [document.id]: event.target.value }))}
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm" maxLength={2000}
            data-testid={`input-farm-authority-review-${document.id}`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void reviewDocument(document.id, 'approve', document.sourceVersion)} className="rounded-full bg-emerald px-4 py-2 text-xs font-semibold text-ivory disabled:opacity-50" data-testid={`button-approve-farm-authority-${document.id}`}>Approve document</button>
            <button type="button" disabled={busy} onClick={() => void reviewDocument(document.id, 'reject', document.sourceVersion)} className="rounded-full border border-harvest px-4 py-2 text-xs font-semibold text-harvest disabled:opacity-50" data-testid={`button-reject-farm-authority-${document.id}`}>Reject document</button>
          </div>
        </div>}
      </article>)}
    </div> : null}
    {listing.data?.canUpload && <label className="inline-flex cursor-pointer items-center rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory">
      {busy ? 'Working…' : 'Add authority PDF'}
      <input className="sr-only" type="file" accept="application/pdf" disabled={busy} data-testid="input-farm-authority-document"
        onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void addDocument(file); }} />
    </label>}
    {listing.data?.canReview && <p className="rounded-xl border border-leaf/40 bg-sage/40 p-3 text-sm text-emerald">Review the original signed document and confirm its validity dates and farm authority. Upload alone does not verify legal authority.</p>}
    {message && <p role="status" className="text-sm text-emerald" data-testid="message-farm-authority-document">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive" data-testid="error-farm-authority-document">{error}</p>}
  </section>;
}
