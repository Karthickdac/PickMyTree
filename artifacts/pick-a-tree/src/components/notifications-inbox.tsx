import { useState } from 'react';
import { useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, ChevronRight, Loader2 } from 'lucide-react';
import { getGetCustomerDashboardQueryKey, getListNotificationsQueryKey, useListNotifications, useReadNotifications, type Notification } from '@workspace/api-client-react';
import { AppHeading } from '@/components/app-shell';
import { EmptyState, ErrorState } from '@/components/site/bits';
import { Pager } from '@/components/support/support-desk';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { errorMessage, formatDate } from '@/lib/brand';

/** Only same-app relative paths; rejects protocol-relative, absolute and script URLs. */
function safeHref(href: string) {
  return /^\/(?!\/)[A-Za-z0-9\-._~/?=&%#]*$/.test(href) ? href : null;
}

export function NotificationsInbox() {
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const params = { page };
  const { data, isLoading, isError, error, refetch } = useListNotifications(params, { query: { queryKey: getListNotificationsQueryKey(params), refetchInterval: 30_000 } });
  const read = useReadNotifications();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const markRead = (ids: string[], then?: () => void) => {
    if (!ids.length) { then?.(); return; }
    read.mutate({ data: { ids: ids.slice(0, 100) } }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListNotificationsQueryKey() });
        qc.invalidateQueries({ queryKey: getGetCustomerDashboardQueryKey() });
        setSel(new Set()); then?.();
      },
      onError: (e) => toast({ title: 'Could not mark as read', description: errorMessage(e), variant: 'destructive' }),
    });
  };
  const open = (n: Notification) => {
    const href = safeHref(n.href);
    const go = () => { if (href) navigate(href); };
    if (n.readAt) go(); else markRead([n.id], go);
  };
  const toggle = (id: string) => setSel((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const unreadOnPage = data?.items.filter((n) => !n.readAt).map((n) => n.id) ?? [];

  return (
    <>
      <AppHeading eyebrow="Inbox" title={<>Notifications{data && data.unread > 0 && <span className="ml-3 align-middle font-mono text-base text-harvest" data-testid="text-unread-count">{data.unread} unread</span>}</>}>
        <div className="flex flex-wrap gap-2">
          {sel.size > 0 && <button type="button" disabled={read.isPending} onClick={() => markRead([...sel])} className="inline-flex items-center gap-2 rounded-full bg-emerald px-4 py-2 text-sm font-semibold text-ivory disabled:opacity-50" data-testid="button-mark-selected">{read.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}Mark {sel.size} read</button>}
          {unreadOnPage.length > 0 && <button type="button" disabled={read.isPending} onClick={() => markRead(unreadOnPage)} className="rounded-full border border-emerald px-4 py-2 text-sm font-semibold text-emerald disabled:opacity-50" data-testid="button-mark-page">Mark page read</button>}
        </div>
      </AppHeading>
      <p className="-mt-6 mb-6 text-sm text-muted-foreground">Shown in the language set on your profile.</p>
      {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
        : data && data.items.length > 0 ? (
          <>
            <ul className="divide-y divide-border overflow-hidden rounded-[1.5rem] border border-border bg-card">
              {data.items.map((n) => {
                const unread = !n.readAt;
                return (
                  <li key={n.id} className={`flex items-start gap-3 px-4 py-4 transition-colors sm:px-5 ${unread ? 'bg-sage/30' : ''}`} data-testid={`row-notification-${n.id}`}>
                    <Checkbox checked={sel.has(n.id)} onCheckedChange={() => toggle(n.id)} disabled={!unread} className="mt-1" aria-label="Select" data-testid={`checkbox-notification-${n.id}`} />
                    <button type="button" onClick={() => open(n)} className="group flex min-w-0 flex-1 items-start gap-3 text-left" data-testid={`button-open-notification-${n.id}`}>
                      <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${unread ? 'bg-harvest' : 'bg-transparent'}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block ${unread ? 'font-semibold text-emerald' : 'text-foreground/80'}`}>{n.title}</span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">{n.body}</span>
                        <span className="mt-1 block font-mono text-[11px] text-muted-foreground">{formatDate(n.createdAt)}{n.readAt && ` · read ${formatDate(n.readAt)}`}</span>
                      </span>
                      {safeHref(n.href) && <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={(p) => { setPage(p); setSel(new Set()); }} label="notifications" />
          </>
        ) : <EmptyState icon={<Bell className="h-6 w-6" />} title="All quiet." body="Updates about your tree, harvest and support cases will appear here first." />}
    </>
  );
}
