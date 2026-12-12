import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListProductSafetyDocumentsQueryKey, useCompleteProductSafetyDocumentUpload,
  useListProductSafetyDocuments, useRequestProductSafetyDocumentUpload,
  type PlatformRecord,
} from '@workspace/api-client-react';
import { errorMessage, formatDate } from '@/lib/brand';
import { StatusPill } from '@/components/site/bits';

const MAX_BYTES = 20 * 1024 * 1024;

export function ProductSafetyDocumentsPanel({ record }: { record: PlatformRecord }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const listing = useListProductSafetyDocuments(record.id, {
    query: { queryKey: getListProductSafetyDocumentsQueryKey(record.id), refetchInterval: 30_000 },
  });
  const requestUpload = useRequestProductSafetyDocumentUpload();
  const completeUpload = useCompleteProductSafetyDocumentUpload();

  const addDocument = async (file: File) => {
    setError('');
    setMessage('');
    if (file.type !== 'application/pdf' || file.size < 1 || file.size > MAX_BYTES) {
      setError('Choose a readable PDF up to 20 MB. Do not include unnecessary personal information.');
      return;
    }
    setBusy(true);
    try {
      const upload = await requestUpload.mutateAsync({
        productId: record.id,
        data: { name: file.name, size: file.size, contentType: 'application/pdf' },
      });
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: file,
      });
      if (!response.ok) throw new Error('The private PDF upload did not finish. Retry the upload.');
      await completeUpload.mutateAsync({ productId: record.id, evidenceId: upload.id });
      await qc.invalidateQueries({ queryKey: getListProductSafetyDocumentsQueryKey(record.id) });
      setMessage('Private safety document uploaded. It is available to reviewers only after they open this product record.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return <section className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5" data-testid="panel-product-safety-documents">
    <div>
      <h3 className="font-display text-xl text-emerald">Private safety documents</h3>
      <p className="mt-1 text-sm text-muted-foreground">Upload the original PDF. The source is kept private with its SHA-256 fingerprint; independent agronomy review is required before product approval.</p>
    </div>
    {listing.isError && <p role="alert" className="text-sm text-destructive">Document status could not be loaded. Reopen this record or try again.</p>}
    {listing.isLoading && <p className="text-sm text-muted-foreground">Loading private document status…</p>}
    {listing.data?.items.length ? <div className="space-y-3">
      {listing.data.items.map(document => <article key={document.id} className="rounded-xl border border-border bg-background p-4" data-testid={`product-safety-document-${document.id}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-medium">{document.name}</p><p className="text-xs text-muted-foreground">Version {document.sourceVersion} · Uploaded {formatDate(document.createdAt)} by {document.uploadedByName}</p></div>
          <StatusPill status={document.status} />
        </div>
        {document.fileUrl && <a href={document.fileUrl} className="mt-3 inline-flex rounded-full border border-emerald px-4 py-2 text-sm font-medium text-emerald" data-testid={`download-product-safety-document-${document.id}`}>Download source PDF</a>}
        {document.reviewerName && <p className="mt-2 text-xs text-muted-foreground">Reviewed by {document.reviewerName}</p>}
        {document.sha256 && <p className="mt-2 break-all font-mono text-[10px] text-muted-foreground">SHA-256 {document.sha256}</p>}
        {document.reviewReason && <p className="mt-2 text-xs text-muted-foreground">{document.reviewReason}</p>}
        {['draft', 'rejected'].includes(record.status) && document.sourceVersion !== record.version &&
          <p className="mt-2 text-xs text-harvest">This document belongs to an earlier product draft. Upload the current version’s safety documents before submitting.</p>}
      </article>)}
    </div> : null}
    {listing.data?.canUpload && <label className="inline-flex cursor-pointer items-center rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory">
      {busy ? 'Uploading…' : 'Add safety PDF'}
      <input className="sr-only" type="file" accept="application/pdf" disabled={busy} data-testid="input-product-safety-document"
        onChange={event => {
          const file = event.target.files?.[0];
          event.currentTarget.value = '';
          if (file) void addDocument(file);
        }} />
    </label>}
    {listing.data?.canReview && <p className="rounded-xl border border-leaf/40 bg-sage/40 p-3 text-sm text-emerald">Open and review the original safety PDF before approving this product. The uploaded file does not itself prove product authorization.</p>}
    {message && <p role="status" className="text-sm text-emerald" data-testid="message-product-safety-document">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive" data-testid="error-product-safety-document">{error}</p>}
  </section>;
}
