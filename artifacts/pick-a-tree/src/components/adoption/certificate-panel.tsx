import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Award, Download, Loader2, RefreshCw } from 'lucide-react';
import {
  downloadAdoptionCertificate, downloadRazorpayTestCertificate,
  getGetAdoptionCertificatePreviewUrl, getGetAdoptionCertificateQueryKey,
  getGetRazorpayTestCertificatePreviewUrl, getGetRazorpayTestCertificateQueryKey,
  useGetAdoptionCertificate, useGetRazorpayTestCertificate,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage, formatDate } from '@/lib/brand';
import { cn } from '@/lib/utils';

function Fact({ k, v, id }: { k: string; v: string; id: string }) {
  return <div className="min-w-0"><dt className="eyebrow text-[10px] text-muted-foreground">{k}</dt><dd className="mt-1 break-words font-medium text-emerald" data-testid={`text-certificate-${id}`}>{v}</dd></div>;
}

export function CertificatePanel({ orderId, testOnly }: { orderId: string; testOnly: boolean }) {
  const real = useGetAdoptionCertificate(orderId, { query: { enabled: !testOnly, queryKey: getGetAdoptionCertificateQueryKey(orderId) } });
  const test = useGetRazorpayTestCertificate(orderId, { query: { enabled: testOnly, queryKey: getGetRazorpayTestCertificateQueryKey(orderId) } });
  const q = testOnly ? test : real;
  const cert = q.data;
  const isTest = cert?.testOnly ?? testOnly;
  const previewBase = testOnly ? getGetRazorpayTestCertificatePreviewUrl(orderId) : getGetAdoptionCertificatePreviewUrl(orderId);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewState, setPreviewState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const downloadLock = useRef(false);

  useEffect(() => { setPreviewState('loading'); }, [previewKey, cert?.id]);

  async function download() {
    if (downloadLock.current || !cert) return;
    downloadLock.current = true;
    setDownloading(true); setDownloadError('');
    let url = '';
    try {
      const blob = testOnly
        ? await downloadRazorpayTestCertificate(orderId, { responseType: 'blob' })
        : await downloadAdoptionCertificate(orderId, { responseType: 'blob' });
      if (!(blob instanceof Blob) || blob.type.split(';', 1)[0] !== 'application/pdf') throw new Error('The certificate download was not a PDF. Please try again.');
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${cert.id}.pdf`; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      setDownloadError(`${errorMessage(e)} Your payment is unaffected; try the download again.`);
    } finally {
      if (url) { const u = url; setTimeout(() => URL.revokeObjectURL(u), 4000); }
      downloadLock.current = false;
      setDownloading(false);
    }
  }

  return (
    <section aria-labelledby="certificate-heading" className="relative mt-8 overflow-hidden rounded-[1.6rem] border border-harvest/30 bg-[hsl(42_55%_93%)] print:hidden" data-testid="panel-certificate">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-60" style={{ backgroundImage: 'repeating-radial-gradient(circle, transparent 0 14px, hsl(var(--harvest) / 0.14) 14px 15px)' }} />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0">
        {[6, 18, 32, 47, 61, 74, 86, 94].map((left, i) => (
          <span key={left} className="leaf-fall" style={{ left: `${left}%`, width: 12 + (i % 3) * 5, height: 12 + (i % 3) * 5, background: i % 2 ? 'hsl(38 80% 55% / .85)' : 'hsl(140 45% 38% / .8)', animationDelay: `${i * 0.28}s` }} />
        ))}
      </div>
      <div className="relative grid gap-8 p-6 md:p-8 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-center">
        <div className="order-2 lg:order-1">
          <div className="relative rounded-md bg-emerald/90 p-2 shadow-[0_30px_60px_-30px_hsl(160_50%_12%/0.55)] md:p-3">
            <div className="relative aspect-[1400/990] overflow-hidden rounded-[2px] bg-[hsl(42_55%_92%)]">
              {q.isLoading || !cert ? (
                q.isError ? null : <Skeleton className="absolute inset-0 rounded-none" />
              ) : (
                <>
                  {previewState !== 'ready' && previewState !== 'error' && <Skeleton className="absolute inset-0 rounded-none" />}
                  {previewState === 'error' ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-soil" role="alert">
                      <AlertTriangle className="h-5 w-5" />The preview could not be drawn. Your certificate details are listed alongside.
                      <button type="button" onClick={() => setPreviewKey((k) => k + 1)} className="inline-flex items-center gap-1.5 rounded-full border border-emerald px-4 py-1.5 text-xs font-semibold text-emerald" data-testid="button-retry-preview"><RefreshCw className="h-3.5 w-3.5" />Retry preview</button>
                    </div>
                  ) : (
                    <img key={previewKey} src={`${previewBase}${previewKey ? `${previewBase.includes('?') ? '&' : '?'}r=${previewKey}` : ''}`}
                      alt={isTest ? `Test certificate preview ${cert.id}. No adoption was created.` : `Tree adoption certificate ${cert.id} for ${cert.treeName}, tree ${cert.treeCode}`}
                      onLoad={() => setPreviewState('ready')} onError={() => setPreviewState('error')}
                      className={cn('absolute inset-0 h-full w-full object-contain transition-opacity duration-700', previewState === 'ready' ? 'opacity-100' : 'opacity-0')}
                      data-testid="img-certificate-preview" />
                  )}
                </>
              )}
              {q.isError && <div className="absolute inset-0 flex items-center justify-center p-6 text-center font-display text-lg italic text-emerald/60">Certificate preview unavailable</div>}
            </div>
          </div>
        </div>

        <div className="order-1 lg:order-2">
          <p className={cn('eyebrow flex items-center gap-2', isTest ? 'text-destructive' : 'text-harvest')}><Award className="h-4 w-4" />{isTest ? 'Test certificate' : 'Your keepsake'}</p>
          <h2 id="certificate-heading" className="mt-2 text-3xl font-light leading-tight text-emerald md:text-[2.4rem]">
            {isTest ? <>A preview, <em>not</em> an adoption.</> : <>A certificate <em className="text-soil">worth framing.</em></>}
          </h2>
          {isTest && <p className="mt-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm font-semibold text-destructive" data-testid="text-certificate-test">TEST CERTIFICATE / NO ADOPTION CREATED. No real money was collected and no tree was allocated.</p>}
          {q.isLoading ? <div className="mt-6 space-y-3"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-11 w-48 rounded-full" /></div>
            : q.isError || !cert ? (
              <div className="mt-5 rounded-xl border border-border bg-card p-4 text-sm" role="alert" data-testid="status-certificate-error">
                <p className="font-semibold text-emerald">The certificate is not ready yet.</p>
                <p className="mt-1 text-muted-foreground">{errorMessage(q.error)} Your payment confirmation above still stands.</p>
                <button type="button" onClick={() => q.refetch()} disabled={q.isFetching} className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald px-4 py-2 text-xs font-semibold text-emerald disabled:opacity-50" data-testid="button-retry-certificate"><RefreshCw className={cn('h-3.5 w-3.5', q.isFetching && 'animate-spin')} />Try again</button>
              </div>
            ) : (
              <>
                <p className="mt-3 text-sm leading-relaxed text-foreground/75">
                  {isTest ? 'This shows how the certificate will look. Only a verified live adoption creates actual harvest entitlements.' : `Issued to the name on your order for ${cert.treeName}. Harvest entitlements follow ${cert.schemeName}; the certificate does not convey land ownership.`}
                </p>
                <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-emerald/15 pt-4 text-sm">
                  <Fact id="id" k="Certificate" v={cert.id} />
                  <Fact id="tree" k="Tree" v={`${cert.treeName} · ${cert.treeCode}`} />
                  <Fact id="issued" k="Issued" v={formatDate(cert.issuedAt)} />
                  <Fact id="term" k={cert.endsAt ? 'Runs until' : 'Plan term'} v={cert.endsAt ? formatDate(cert.endsAt) : `${cert.durationMonths} months`} />
                </dl>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={download} disabled={downloading} aria-busy={downloading} className="inline-flex items-center gap-2 rounded-full bg-emerald px-6 py-3 text-sm font-semibold text-ivory transition-transform hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-60" data-testid="button-download-certificate">
                    {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    {downloading ? 'Preparing PDF' : isTest ? 'Download test PDF' : 'Download PDF'}
                  </button>
                  <span className="text-xs text-muted-foreground">A4 landscape, print-ready</span>
                </div>
                {downloadError && <p role="alert" className="mt-3 text-sm text-destructive" data-testid="status-download-error">{downloadError}</p>}
                <p className="mt-4 text-xs text-muted-foreground">Contains your name. Share it only with people you choose.</p>
              </>
            )}
        </div>
      </div>
    </section>
  );
}
