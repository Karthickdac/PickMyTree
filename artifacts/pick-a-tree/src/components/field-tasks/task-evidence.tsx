import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Loader2, UploadCloud, XCircle } from 'lucide-react';
import {
  getListTaskEvidenceQueryKey, useCompleteTaskEvidenceUpload, useListTaskEvidence,
  useRequestTaskEvidenceUpload, useReviewTaskEvidence, useSubmitTaskEvidence,
  type PlatformRecord, type TaskEvidenceUploadInputContentType,
} from '@workspace/api-client-react';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, humanize } from '@/lib/brand';
import { useInvalidateRecords } from '@/components/records';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 8;

export function TaskEvidencePanel({ task }: { task: PlatformRecord }) {
  const [reason, setReason] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const invalidateRecords = useInvalidateRecords();
  const list = useListTaskEvidence(task.id);
  const requestUpload = useRequestTaskEvidenceUpload();
  const completeUpload = useCompleteTaskEvidenceUpload();
  const submitEvidence = useSubmitTaskEvidence();
  const reviewEvidence = useReviewTaskEvidence();
  const items = list.data?.items ?? [];
  const readyMine = items.filter(item => item.status === 'ready' && item.ownedByMe);
  const submitted = items.find(item => item.status === 'submitted' && item.submissionId);
  const canUpload = list.data?.canUpload === true;
  const canReview = list.data?.canReview === true;
  const busy = working || requestUpload.isPending || completeUpload.isPending || submitEvidence.isPending || reviewEvidence.isPending;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: getListTaskEvidenceQueryKey(task.id) });
    invalidateRecords('tasks');
  };
  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null); setMessage(null); setWorking(true);
    try {
      const selected = Array.from(files);
      if (selected.length > MAX_FILES || items.filter(item => item.ownedByMe && ['ready', 'submitted', 'approved'].includes(item.status)).length + selected.length > MAX_FILES) {
        throw new Error(`A task submission can include up to ${MAX_FILES} photos.`);
      }
      for (const file of selected) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > MAX_FILE_SIZE) {
          throw new Error('Choose a JPEG, PNG or WebP photo up to 10 MB.');
        }
        const upload = await requestUpload.mutateAsync({
          taskId: task.id, data: { name: file.name, size: file.size, contentType: file.type as TaskEvidenceUploadInputContentType },
        });
        const response = await fetch(upload.uploadUrl, {
          method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
        });
        if (!response.ok) throw new Error('The photo upload did not finish. Retry this photo.');
        await completeUpload.mutateAsync({ taskId: task.id, evidenceId: upload.id });
      }
      setMessage('Photos uploaded privately. Submit them when your task notes are ready.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      await refresh();
    } finally {
      setWorking(false);
    }
  };
  const finishPendingUpload = async (evidenceId: string) => {
    setError(null); setMessage(null); setWorking(true);
    try {
      await completeUpload.mutateAsync({ taskId: task.id, evidenceId });
      setMessage('Photo uploaded privately.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking(false);
    }
  };
  const submit = async () => {
    if (reason.trim().length < 5 || !readyMine.length) return;
    setError(null); setMessage(null); setWorking(true);
    try {
      await submitEvidence.mutateAsync({
        taskId: task.id,
        data: { version: task.version, reason: reason.trim(), evidenceIds: readyMine.map(item => item.id) },
      });
      setReason('');
      setMessage('Submitted to a farm reviewer. This task is not complete until it is approved.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking(false);
    }
  };
  const review = async (decision: 'approve' | 'reject') => {
    if (reviewReason.trim().length < 5 || !submitted?.submissionId) return;
    setError(null); setMessage(null); setWorking(true);
    try {
      await reviewEvidence.mutateAsync({
        taskId: task.id,
        data: { version: task.version, submissionId: submitted.submissionId, decision, reason: reviewReason.trim() },
      });
      setReviewReason('');
      setMessage(decision === 'approve' ? 'Evidence approved. The task is complete.' : 'Evidence returned to the worker for another attempt.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5" aria-labelledby="task-evidence-title">
      <div>
        <p className="eyebrow text-muted-foreground">Private field record</p>
        <h3 id="task-evidence-title" className="mt-1 font-display text-xl text-emerald">Task photos and review</h3>
        <p className="mt-1 text-sm text-muted-foreground">Photos stay private, lose location metadata, and are visible only to this task’s assigned worker and farm reviewers.</p>
      </div>
      {list.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(list.error)}</p> : list.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading task photos…</p>
      ) : items.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map(item => (
            <article key={item.id} className="overflow-hidden rounded-xl border border-border bg-background">
              {item.status !== 'pending' && <img
                src={`/api/v1/workspace/tasks/${task.id}/evidence/${item.id}/file`}
                alt={`Field photo: ${item.name}`}
                className="aspect-square w-full object-cover"
                loading="lazy"
              />}
              <div className="p-3">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">{humanize(item.status)}</p>
                {item.reviewReason && <p className="mt-2 text-xs text-muted-foreground">{item.reviewReason}</p>}
                {canUpload && item.status === 'pending' && item.ownedByMe && <button type="button" onClick={() => void finishPendingUpload(item.id)} disabled={busy} className="mt-2 text-xs font-semibold text-emerald underline">Finish photo upload</button>}
              </div>
            </article>
          ))}
        </div>
      ) : <p className="rounded-xl bg-background p-4 text-sm text-muted-foreground">No field photos have been added to this task.</p>}

      {canUpload && task.status === 'in-progress' && (
        <div className="space-y-3 rounded-xl border border-dashed border-border p-4">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            {busy ? 'Working…' : 'Add field photos'}
            <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple disabled={busy} onChange={event => {
              const input = event.currentTarget;
              void uploadFiles(input.files).finally(() => { input.value = ''; });
            }} />
          </label>
          <p className="text-xs text-muted-foreground">Take photos with the camera or choose existing photos. Up to 8 per submission; JPEG, PNG or WebP, 10 MB each.</p>
          {readyMine.length > 0 && (
            <>
              <label htmlFor={`task-submit-reason-${task.id}`} className="block text-sm font-medium">Work completed or exception notes</label>
              <Textarea id={`task-submit-reason-${task.id}`} rows={3} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} placeholder="Describe what you completed or why the work needs review." />
              <button type="button" onClick={() => void submit()} disabled={busy || reason.trim().length < 5} className="inline-flex items-center gap-2 rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-submit-task-evidence">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}Submit for review
              </button>
            </>
          )}
        </div>
      )}

      {canReview && task.status === 'evidence-submitted' && submitted && (
        <div className="space-y-3 rounded-xl border border-emerald/20 bg-emerald/5 p-4">
          <p className="text-sm font-medium text-emerald">Independent review required</p>
          <label htmlFor={`task-review-reason-${task.id}`} className="block text-sm font-medium">Review reason</label>
          <Textarea id={`task-review-reason-${task.id}`} rows={3} maxLength={2000} value={reviewReason} onChange={event => setReviewReason(event.target.value)} placeholder="Record what you checked and why you approve or return this work." />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void review('approve')} disabled={busy || reviewReason.trim().length < 5} className="inline-flex items-center gap-2 rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-approve-task-evidence">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Approve and complete
            </button>
            <button type="button" onClick={() => void review('reject')} disabled={busy || reviewReason.trim().length < 5} className="inline-flex items-center gap-2 rounded-full border border-destructive px-5 py-2.5 text-sm font-semibold text-destructive disabled:opacity-50" data-testid="button-reject-task-evidence">
              <XCircle className="h-4 w-4" />Return to worker
            </button>
          </div>
          <p className="text-xs text-muted-foreground">Your account must have recent second-factor verification. The assigned worker and task creator cannot approve their own work.</p>
        </div>
      )}

      {message && <p role="status" className="text-sm text-emerald">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
    </section>
  );
}
