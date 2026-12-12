import { useState } from 'react';
import { ExternalLink, QrCode } from 'lucide-react';
import type { PlatformRecord } from '@workspace/api-client-react';

const printableStates = new Set(['approved', 'available', 'listed', 'temporarily-unavailable', 'suspended', 'retired']);

export function TreeIdentityQrPanel({ record }: { record: PlatformRecord }) {
  const [failed, setFailed] = useState(false);
  const treeCode = String(record.data.treeCode ?? '').trim();
  const labelUrl = `/api/v1/workspace/trees/records/${encodeURIComponent(record.id)}/qr.svg`;
  const ready = printableStates.has(record.status) && treeCode.length > 0;

  return <section className="mt-6 rounded-2xl border border-border bg-card p-5" data-testid="panel-tree-identity-qr">
    <div className="flex items-start gap-3">
      <span className="rounded-xl bg-emerald/5 p-2.5 text-emerald"><QrCode className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold text-emerald">Permanent tree label</h3>
        <p className="mt-1 text-sm text-muted-foreground">This QR opens the public tree page. It does not expose farm coordinates or staff records.</p>
      </div>
    </div>
    {ready ? <div className="mt-4 flex flex-col items-center gap-4 rounded-xl bg-white p-4 sm:flex-row">
      {!failed ? <img src={labelUrl} alt={`Permanent QR label for tree ${treeCode}`} onError={() => setFailed(true)} className="h-36 w-36 shrink-0" /> :
        <p role="status" className="grid h-36 w-36 shrink-0 place-items-center rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">QR label unavailable. Check tree scope, approval, MFA and the public website address.</p>}
      <div className="text-center sm:text-left">
        <p className="eyebrow text-leaf">Permanent tree ID</p>
        <p className="mt-1 font-mono text-lg font-semibold text-emerald">{treeCode}</p>
        {failed ? <p className="mt-3 text-xs text-muted-foreground">The server permits label generation only for the authorized farm team.</p> :
          <a href={labelUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2 text-sm font-semibold text-ivory hover:bg-leaf" data-testid="link-print-tree-qr">
            <ExternalLink className="h-4 w-4" />Open print-ready label
          </a>}
        <p className="mt-2 max-w-sm text-xs text-muted-foreground">Preview labels may point to the development site. Print field labels only from the deployed public website, then confirm the ID is readable before attaching it.</p>
      </div>
    </div> : <p className="mt-4 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Approve the tree identity and assign its permanent ID before creating a field label.</p>}
  </section>;
}
