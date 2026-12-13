import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListHarvestFulfilmentEvidenceQueryKey,
  useCompleteHarvestFulfilmentEvidenceUpload,
  useListHarvestFulfilmentEvidence,
  useRequestHarvestFulfilmentEvidenceUpload,
  type HarvestFulfilment,
  type HarvestFulfilmentEvidence,
  type HarvestFulfilmentEvidenceUploadInput,
} from "@workspace/api-client-react";
import { errorMessage, formatDate } from "@/lib/brand";

const ACTION_LABELS: Record<HarvestFulfilmentEvidenceUploadInput["action"], string> = {
  packing: "Packing",
  dispatch: "Dispatch",
  delivery: "Delivery",
  pickup: "Pickup",
  exception: "Exception",
  other: "Other",
};

function EvidenceItem({ item }: { item: HarvestFulfilmentEvidence }) {
  return <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/40 px-3 py-2 text-xs">
    <span>
      <strong>{ACTION_LABELS[item.action]}</strong> · {item.name} · {formatDate(item.createdAt)}
      {item.status !== "ready" && ` · ${item.reviewReason || item.status}`}
    </span>
    {item.fileUrl && <a href={item.fileUrl} target="_blank" rel="noreferrer" className="font-semibold text-emerald underline">View private photo</a>}
  </li>;
}

export function FulfilmentEvidencePanel({ fulfilment }: { fulfilment: HarvestFulfilment }) {
  const queryClient = useQueryClient();
  const queryKey = getListHarvestFulfilmentEvidenceQueryKey(fulfilment.id);
  const evidence = useListHarvestFulfilmentEvidence(fulfilment.id);
  const requestUpload = useRequestHarvestFulfilmentEvidenceUpload();
  const completeUpload = useCompleteHarvestFulfilmentEvidenceUpload();
  const [action, setAction] = useState<HarvestFulfilmentEvidenceUploadInput["action"]>("packing");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const busy = uploading || requestUpload.isPending || completeUpload.isPending;

  async function upload(file?: File) {
    if (!file) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > 10_485_760) {
      setError("Choose a JPEG, PNG or WebP photo up to 10 MB.");
      return;
    }
    setUploading(true);
    try {
      const requested = await requestUpload.mutateAsync({
        id: fulfilment.id,
        data: { name: file.name, size: file.size, contentType: file.type as HarvestFulfilmentEvidenceUploadInput["contentType"], action },
      });
      const response = await fetch(requested.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("The photo upload did not finish. Please choose it again.");
      await completeUpload.mutateAsync({ id: fulfilment.id, evidenceId: requested.id });
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setUploading(false);
    }
  }

  return <div className="mt-3 border-t border-border/70 pt-3" data-testid={`panel-fulfilment-evidence-${fulfilment.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs font-semibold text-emerald">Photo proof</p>
      {evidence.data?.canUpload && <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`fulfilment-evidence-action-${fulfilment.id}`}>Proof photo type</label>
        <select id={`fulfilment-evidence-action-${fulfilment.id}`} className="h-9 rounded-md border border-input bg-background px-2 text-xs"
          value={action} onChange={event => setAction(event.target.value as HarvestFulfilmentEvidenceUploadInput["action"])} disabled={busy}>
          {Object.entries(ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label className={`cursor-pointer rounded-full border border-emerald px-3 py-2 text-xs font-semibold text-emerald ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {busy ? "Uploading…" : "Add photo"}
          <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
            onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
      </div>}
    </div>
    <p className="mt-1 text-[11px] text-muted-foreground">Private to authorized farm staff. Photos are re-encoded to remove embedded location metadata.</p>
    {evidence.isError && <p role="alert" className="mt-2 text-xs text-destructive">{errorMessage(evidence.error)}</p>}
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    {evidence.data?.items.length ? <ul className="mt-2 space-y-1.5">{evidence.data.items.map(item => <EvidenceItem key={item.id} item={item} />)}</ul> : null}
  </div>;
}
