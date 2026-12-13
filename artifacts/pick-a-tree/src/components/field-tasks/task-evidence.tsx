import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Loader2, QrCode, Trash2, UploadCloud, XCircle } from 'lucide-react';
import {
  getListTaskEvidenceQueryKey, useCompleteTaskEvidenceUpload, useListTaskEvidence,
  useRequestTaskEvidenceUpload, useReviewTaskEvidence, useSubmitTaskEvidence, useVerifyTaskTreeQrScan,
  type PlatformRecord, type TaskEvidenceUploadInputContentType,
} from '@workspace/api-client-react';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, humanize } from '@/lib/brand';
import { useInvalidateRecords } from '@/components/records';
import { loadFieldTaskNoteDraft, removeFieldTaskNoteDraft, saveFieldTaskNoteDraft } from '@/lib/field-task-drafts';
import {
  listFieldTaskOfflinePhotos, removeFieldTaskOfflinePhoto, rebaseFieldTaskOfflinePhotos, saveFieldTaskOfflinePhoto,
  type FieldTaskOfflinePhoto,
} from '@/lib/field-task-offline-photos';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 8;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function treeIdFromQr(raw: string) {
  const trimmed = raw.trim();
  if (UUID_PATTERN.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed, window.location.origin);
    const match = url.pathname.match(/\/adopt\/([0-9a-f-]{36})(?:\/|$)/i);
    return match && UUID_PATTERN.test(match[1]!) ? match[1]! : null;
  } catch { return null; }
}

function TaskTreeQrScanner({ task, online }: { task: PlatformRecord; online: boolean }) {
  const [rawCode, setRawCode] = useState('');
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const scan = useVerifyTaskTreeQrScan();

  const stopCamera = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  };
  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  const verify = async (raw: string) => {
    const scannedTreeId = treeIdFromQr(raw);
    if (!scannedTreeId) { setScanError('That QR is not a Pick My Tree identity label.'); return; }
    if (!online) { setScanError('Reconnect before verifying a tree scan.'); return; }
    setScanError(null); setScanMessage(null);
    try {
      const result = await scan.mutateAsync({ taskId: task.id, data: { scannedTreeId, taskVersion: task.version } });
      setScanMessage(result.matched ? 'Tree QR matches this task. The scan was recorded.' : 'This tree QR does not match the tree assigned to this task. The mismatch was recorded.');
      setRawCode('');
    } catch (cause) { setScanError(errorMessage(cause)); }
  };

  const startCamera = async () => {
    const Detector = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<{ rawValue?: string }[]> } }).BarcodeDetector;
    if (!Detector) { setScanError('Camera QR scanning is not supported in this browser. Paste the tree QR link below instead.'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setScanError('Camera access is unavailable. Paste the tree QR link below instead.'); return; }
    try {
      setScanError(null); setScanMessage(null);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      streamRef.current = stream; setCameraOpen(true);
      if (!videoRef.current) throw new Error('Camera preview is unavailable.');
      videoRef.current.srcObject = stream; await videoRef.current.play();
      const detector = new Detector({ formats: ['qr_code'] });
      const readFrame = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const value = codes.find(code => code.rawValue)?.rawValue;
          if (value) { stopCamera(); setRawCode(value); await verify(value); return; }
        } catch { setScanError('Could not read this QR. Adjust the camera and try again.'); stopCamera(); return; }
        frameRef.current = requestAnimationFrame(() => void readFrame());
      };
      frameRef.current = requestAnimationFrame(() => void readFrame());
    } catch (cause) {
      stopCamera();
      setScanError(errorMessage(cause));
    }
  };

  return <section className="rounded-2xl border border-border bg-card p-4" data-testid="panel-task-tree-qr-scan">
    <div className="flex items-start gap-3">
      <span className="rounded-xl bg-leaf/10 p-2 text-emerald"><QrCode className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-emerald">Verify the assigned tree</p>
        <p className="mt-1 text-xs text-muted-foreground">Scan its Pick My Tree label to record a match or mismatch for this task.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void startCamera()} disabled={!online || cameraOpen || scan.isPending} className="inline-flex items-center gap-2 rounded-full border border-emerald px-3 py-1.5 text-xs font-semibold text-emerald disabled:opacity-50" data-testid="button-start-tree-qr-camera">
            <Camera className="h-3.5 w-3.5" />Scan with camera
          </button>
          {cameraOpen && <button type="button" onClick={stopCamera} className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold" data-testid="button-stop-tree-qr-camera">Stop camera</button>}
        </div>
        {cameraOpen && <video ref={videoRef} autoPlay playsInline muted className="mt-3 aspect-video w-full max-w-sm rounded-xl bg-black object-cover" data-testid="video-tree-qr-camera" />}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={rawCode} onChange={event => setRawCode(event.target.value)} placeholder="Or paste the tree QR link" className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm" aria-label="Tree QR link" data-testid="input-tree-qr-link" />
          <button type="button" onClick={() => void verify(rawCode)} disabled={!online || !rawCode.trim() || scan.isPending} className="rounded-full bg-emerald px-4 py-2 text-xs font-semibold text-ivory disabled:opacity-50" data-testid="button-verify-tree-qr">
            {scan.isPending ? 'Checking…' : 'Verify QR'}
          </button>
        </div>
        {scanMessage && <p role="status" className="mt-2 text-sm text-emerald" data-testid="text-tree-qr-result">{scanMessage}</p>}
        {scanError && <p role="alert" className="mt-2 text-sm text-destructive">{scanError}</p>}
      </div>
    </div>
  </section>;
}

export function TaskEvidencePanel({ task, userId, onRefreshTask }: {
  task: PlatformRecord;
  userId?: string;
  onRefreshTask?: () => Promise<unknown>;
}) {
  const [reason, setReason] = useState('');
  const [draftBaseVersion, setDraftBaseVersion] = useState(task.version);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [reviewReason, setReviewReason] = useState('');
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offlinePhotos, setOfflinePhotos] = useState<FieldTaskOfflinePhoto[]>([]);
  const [offlinePhotoError, setOfflinePhotoError] = useState<string | null>(null);
  const [reviewedTaskVersion, setReviewedTaskVersion] = useState<number | null>(null);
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
  const hasLocalDraft = draftSavedAt !== null || reason.trim().length > 0 || offlinePhotos.length > 0;
  const versionConflict = hasLocalDraft && draftBaseVersion !== task.version;
  const photoVersionConflict = offlinePhotos.some(photo => photo.baseVersion !== task.version);
  const taskVersionConflict = versionConflict || photoVersionConflict;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => { setReviewedTaskVersion(null); }, [task.id, task.version]);

  useEffect(() => {
    setDraftLoaded(false);
    if (!userId) {
      setReason('');
      setDraftBaseVersion(task.version);
      setDraftSavedAt(null);
      setDraftLoaded(true);
      return;
    }
    try {
      const draft = loadFieldTaskNoteDraft(userId, task.id);
      setReason(draft?.reason ?? '');
      setDraftBaseVersion(draft?.baseVersion ?? task.version);
      setDraftSavedAt(draft?.savedAt ?? null);
      setDraftError(null);
    } catch {
      setReason('');
      setDraftBaseVersion(task.version);
      setDraftSavedAt(null);
      setDraftError('This browser could not read the saved task note. Check its storage settings before continuing.');
    }
    setDraftLoaded(true);
  }, [task.id, userId]);

  useEffect(() => {
    if (!userId || !draftLoaded) return;
    const timeout = window.setTimeout(() => {
      try {
        const saved = saveFieldTaskNoteDraft(userId, task.id, draftBaseVersion, reason);
        setDraftSavedAt(saved?.savedAt ?? null);
        setDraftError(null);
      } catch {
        setDraftError('This browser could not save the task note offline. Keep a separate copy before leaving this page.');
      }
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [userId, task.id, draftBaseVersion, reason, draftLoaded]);

  useEffect(() => {
    let current = true;
    setOfflinePhotoError(null);
    if (!userId) { setOfflinePhotos([]); return () => { current = false; }; }
    void listFieldTaskOfflinePhotos(userId, task.id).then(photos => {
      if (current) setOfflinePhotos(photos);
    }).catch(cause => {
      if (current) {
        setOfflinePhotos([]);
        setOfflinePhotoError(errorMessage(cause));
      }
    });
    return () => { current = false; };
  }, [userId, task.id]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: getListTaskEvidenceQueryKey(task.id) });
    invalidateRecords('tasks');
  };
  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null); setMessage(null); setWorking(true);
    try {
      const selected = Array.from(files);
      if (selected.length > MAX_FILES || items.filter(item => item.ownedByMe && ['ready', 'submitted', 'approved'].includes(item.status)).length + offlinePhotos.length + selected.length > MAX_FILES) {
        throw new Error(`A task submission can include up to ${MAX_FILES} photos.`);
      }
      for (const file of selected) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > MAX_FILE_SIZE) {
          throw new Error('Choose a JPEG, PNG or WebP photo up to 10 MB.');
        }
      }
      if (!online) {
        if (!userId || !canUpload) throw new Error('Reconnect before saving photos. This device has no current authorization for this task.');
        const saved: FieldTaskOfflinePhoto[] = [];
        for (const file of selected) {
          const photo = await saveFieldTaskOfflinePhoto(userId, task.id, task.version, file);
          saved.push(photo);
          setOfflinePhotos(current => [...current, photo]);
        }
        setMessage(`${saved.length} photo${saved.length === 1 ? '' : 's'} were sanitized and saved on this device. Reconnect and sync them before submitting.`);
        setOfflinePhotoError(null);
        return;
      }
      for (const file of selected) {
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
  const syncOfflinePhotos = async () => {
    if (!userId || !offlinePhotos.length || !online || photoVersionConflict || !canUpload || reviewedTaskVersion !== task.version) return;
    setError(null); setMessage(null); setWorking(true);
    try {
      for (const photo of offlinePhotos) {
        const upload = await requestUpload.mutateAsync({
          taskId: task.id, data: { name: photo.file.name, size: photo.file.size, contentType: photo.file.type as TaskEvidenceUploadInputContentType },
        });
        const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': photo.file.type }, body: photo.file });
        if (!response.ok) throw new Error('A saved photo did not upload. The remaining photos stay on this device.');
        await completeUpload.mutateAsync({ taskId: task.id, evidenceId: upload.id });
        await removeFieldTaskOfflinePhoto(photo.id, userId, task.id);
        setOfflinePhotos(current => current.filter(item => item.id !== photo.id));
      }
      setMessage('Offline photos are now uploaded privately. Submit them when your task notes are ready.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      try { await refresh(); } catch { /* Keep unsynced local photos available for an explicit retry. */ }
    } finally {
      setWorking(false);
    }
  };
  const refreshTaskBeforeSync = async () => {
    if (!online || !onRefreshTask) return;
    setError(null); setWorking(true); setReviewedTaskVersion(null);
    try {
      await onRefreshTask();
      setReviewedTaskVersion(task.version);
      setMessage('Task refreshed. Review its current instructions, then sync the saved photos.');
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setWorking(false); }
  };
  const discardOfflinePhoto = async (photo: FieldTaskOfflinePhoto) => {
    if (!userId) return;
    try {
      await removeFieldTaskOfflinePhoto(photo.id, userId, task.id);
      setOfflinePhotos(current => current.filter(item => item.id !== photo.id));
      setOfflinePhotoError(null);
    } catch (cause) { setOfflinePhotoError(errorMessage(cause)); }
  };
  const finishPendingUpload = async (evidenceId: string) => {
    setError(null); setMessage(null); setWorking(true);
    try {
      await completeUpload.mutateAsync({ taskId: task.id, evidenceId });
      setMessage('Photo uploaded privately.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      await refresh();
    } finally {
      setWorking(false);
    }
  };
  const submit = async () => {
    if (!online) { setError('Reconnect before submitting. Your task note remains saved on this device.'); return; }
    if (taskVersionConflict) { setError('Refresh the task and review the latest details before syncing this draft.'); return; }
    if (offlinePhotos.length) { setError('Sync saved offline photos before submitting this task.'); return; }
    if (reason.trim().length < 5 || !readyMine.length) return;
    setError(null); setMessage(null); setWorking(true);
    try {
      const result = await submitEvidence.mutateAsync({
        taskId: task.id,
        data: { version: draftBaseVersion, reason: reason.trim(), evidenceIds: readyMine.map(item => item.id) },
      });
      if (userId) removeFieldTaskNoteDraft(userId, task.id);
      setReason('');
      setDraftBaseVersion(result.task.version);
      setDraftSavedAt(null);
      setMessage('Submitted to a farm reviewer. This task is not complete until it is approved.');
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      try { await onRefreshTask?.(); } catch { /* Keep the local note if the network is still unavailable. */ }
    } finally {
      setWorking(false);
    }
  };
  const rebaseDraft = async () => {
    setDraftBaseVersion(task.version);
    setMessage('Your note is now aligned with the task version you reviewed. Upload photos before submitting.');
    setError(null);
    if (userId && offlinePhotos.length) {
      try {
        setOfflinePhotos(await rebaseFieldTaskOfflinePhotos(userId, task.id, task.version));
        setOfflinePhotoError(null);
      } catch (cause) { setOfflinePhotoError(errorMessage(cause)); }
    }
  };
  const discardDraft = () => {
    if (userId) {
      try { removeFieldTaskNoteDraft(userId, task.id); }
      catch { setDraftError('This browser could not clear the saved task note.'); return; }
    }
    setReason('');
    setDraftBaseVersion(task.version);
    setDraftSavedAt(null);
    setDraftError(null);
  };
  const discardOfflinePhotos = async () => {
    if (!userId) return;
    try {
      await Promise.all(offlinePhotos.map(photo => removeFieldTaskOfflinePhoto(photo.id, userId, task.id)));
      setOfflinePhotos([]);
      setOfflinePhotoError(null);
    } catch (cause) { setOfflinePhotoError(errorMessage(cause)); }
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
      {task.treeId && task.status === 'in-progress' && <TaskTreeQrScanner task={task} online={online} />}
      {canUpload && task.status === 'in-progress' && (
        <div className={`rounded-xl px-4 py-3 text-sm ${online ? 'bg-emerald/5 text-emerald' : 'bg-harvest/10 text-foreground'}`} data-testid="status-field-task-connectivity" role="status">
          {online ? 'Online — upload photos or sync saved photos before submitting.' : 'Offline — notes and sanitized photos stay on this device. Submission and task status changes wait for connection.'}
        </div>
      )}
      {hasLocalDraft && draftSavedAt && <p className="text-xs text-muted-foreground" data-testid="text-field-task-draft-saved">
        Draft saved on this device · {new Date(draftSavedAt).toLocaleString()}
      </p>}
      {draftError && <p role="alert" className="text-sm text-destructive" data-testid="error-field-task-draft">{draftError}</p>}
      {taskVersionConflict && (
        <div className="space-y-2 rounded-xl border border-harvest/30 bg-harvest/5 p-4" role="alert" data-testid="alert-field-task-conflict">
          <p className="text-sm">This task changed after local work was saved (version {draftBaseVersion} → {task.version}). Review the latest task details before using the note or photos.</p>
          {online && task.status === 'in-progress' && <button type="button" onClick={() => void rebaseDraft()} className="rounded-full border border-emerald px-4 py-2 text-sm font-semibold text-emerald" data-testid="button-rebase-field-task-draft">Keep note and photos on this version</button>}
          {userId && <button type="button" onClick={discardDraft} className="ml-2 text-sm underline" data-testid="button-discard-field-task-draft">Discard saved note</button>}
          {userId && offlinePhotos.length > 0 && <button type="button" onClick={() => void discardOfflinePhotos()} className="ml-2 text-sm underline" data-testid="button-discard-offline-field-photos">Discard saved photos</button>}
        </div>
      )}
      {offlinePhotoError && <p role="alert" className="text-sm text-destructive" data-testid="error-offline-field-photos">{offlinePhotoError}</p>}
      {offlinePhotos.length > 0 && (
        <div className="space-y-3 rounded-xl border border-leaf/20 bg-leaf/5 p-4" data-testid="panel-offline-field-photos">
          <div>
            <p className="text-sm font-semibold text-emerald">{offlinePhotos.length} photo{offlinePhotos.length === 1 ? '' : 's'} saved on this device</p>
            <p className="mt-1 text-xs text-muted-foreground">Photos are converted to metadata-free WebP before local storage, kept for up to 7 days, and removed after upload or expiry.</p>
          </div>
          <ul className="space-y-2">{offlinePhotos.map(photo => <li key={photo.id} className="flex items-center justify-between gap-3 text-xs">
            <span className="truncate">{photo.file.name} · task version {photo.baseVersion} · {(photo.file.size / 1024).toFixed(0)} KB</span>
            <button type="button" onClick={() => void discardOfflinePhoto(photo)} disabled={busy} className="inline-flex shrink-0 items-center gap-1 text-muted-foreground underline disabled:opacity-50" aria-label={`Remove ${photo.file.name}`}>
              <Trash2 className="h-3.5 w-3.5" />Remove
            </button>
          </li>)}</ul>
          <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void refreshTaskBeforeSync()} disabled={busy || !online || !onRefreshTask} className="rounded-full border border-emerald px-4 py-2 text-sm font-semibold text-emerald disabled:opacity-50" data-testid="button-refresh-task-before-offline-sync">
            Refresh task before sync
          </button>
          <button type="button" onClick={() => void syncOfflinePhotos()} disabled={busy || !online || !canUpload || photoVersionConflict || reviewedTaskVersion !== task.version} className="inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-sync-offline-field-photos">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}Sync saved photos
          </button>
          </div>
          {photoVersionConflict && <p className="text-xs text-muted-foreground">Review the latest task and use the version button above before syncing.</p>}
        </div>
      )}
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
          <label aria-disabled={!online || busy} className={`inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2.5 text-sm font-semibold text-ivory ${online && !busy ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            {busy ? 'Working…' : 'Add field photos'}
            <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple disabled={busy} data-testid="input-task-evidence-photos" onChange={event => {
              const input = event.currentTarget;
              void uploadFiles(input.files).finally(() => { input.value = ''; });
            }} />
          </label>
          <p className="text-xs text-muted-foreground">Take photos with the camera or choose existing photos. Up to 8 per task; JPEG, PNG or WebP, 10 MB each. Offline images are sanitized before local storage.</p>
          <label htmlFor={`task-submit-reason-${task.id}`} className="block text-sm font-medium">Work completed or exception notes</label>
          <Textarea id={`task-submit-reason-${task.id}`} rows={3} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} onBlur={() => {
            if (!userId) return;
            try {
              const saved = saveFieldTaskNoteDraft(userId, task.id, draftBaseVersion, reason);
              setDraftSavedAt(saved?.savedAt ?? null);
              setDraftError(null);
            } catch {
              setDraftError('This browser could not save the task note offline. Keep a separate copy before leaving this page.');
            }
          }} placeholder="Describe what you completed or why the work needs review." data-testid="input-field-task-note" />
          <p className="text-xs text-muted-foreground">The note and unsynced photos are saved on this device for up to 7 days. Status changes and submission require a connection; avoid customer contact or other sensitive details.</p>
          {readyMine.length > 0 && (
            <button type="button" onClick={() => void submit()} disabled={busy || !online || taskVersionConflict || offlinePhotos.length > 0 || reason.trim().length < 5} className="inline-flex items-center gap-2 rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-submit-task-evidence">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}{draftSavedAt ? 'Sync saved note for review' : 'Submit for review'}
            </button>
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
