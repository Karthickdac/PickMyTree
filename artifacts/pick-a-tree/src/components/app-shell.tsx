import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useGetMe } from '@workspace/api-client-react';
import { BadgeIndianRupee, ChevronDown, CircleDollarSign, Menu, Sparkles, X, TreeDeciduous, type LucideIcon } from 'lucide-react';
import { Wordmark } from '@/components/site/site-shell';
import { useSiteLanguage } from '@/components/site/language';
import { cn } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import { clearFieldTaskListCache } from '@/lib/field-task-list-cache';

export type NavItem = { href: string; label: string; icon: LucideIcon };

type NavGroup = { id: string; label: string; items: NavItem[] };

function groupForItem(item: NavItem): string {
  const path = item.href;
  if (path === '/workspace') return 'Workspace';
  if (path === '/manage/access') return 'Access & governance';
  if (path === '/workspace/notification-templates') return 'Access & governance';
  if (path === '/workspace/support-policies') return 'People & support';
  if (path === '/manage/refunds' || path === '/manage/reports' || path === '/manage/sales' || path === '/manage/office-bookings') return 'Finance & sales';
  if (path === '/workspace/support' || path === '/workspace/tickets') return 'People & support';
  if (path === '/manage/gifts' || path === '/manage/schemes' || path === '/manage/adoption-readiness') return 'Programs & readiness';
  if (path === '/manage/farms') return 'Farm operations';
  if (path.startsWith('/workspace/')) {
    const key = path.slice('/workspace/'.length);
    if (['farms', 'trees', 'tasks', 'harvest', 'batches'].includes(key)) return 'Farm operations';
    if (key === 'tickets') return 'People & support';
    if (['schemes', 'gifts'].includes(key)) return 'Programs & readiness';
    return 'Content & records';
  }
  return 'Other tools';
}

function groupNavigation(items: NavItem[]): NavGroup[] {
  const groups = new Map<string, NavItem[]>();
  items.forEach((item) => {
    const label = groupForItem(item);
    groups.set(label, [...(groups.get(label) ?? []), item]);
  });
  const order = ['Workspace', 'Farm operations', 'Programs & readiness', 'Content & records', 'People & support', 'Finance & sales', 'Access & governance', 'Other tools'];
  return [...groups.entries()]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([label, groupItems]) => ({
      id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      label,
      items: groupItems,
    }));
}

export function AppShell({ nav, children, zone, footerLink }: { nav: NavItem[]; children: ReactNode; zone: string; footerLink?: ReactNode }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuPanelRef = useRef<HTMLDivElement>(null);
  const wasMobileMenuOpen = useRef(false);
  const queryClient = useQueryClient();
  const { t } = useSiteLanguage();
  const { data: me } = useGetMe();
  const name = me?.profile.displayName || me?.displayName || 'Your account';
  const initials = name.split(/\s|@/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join('');
  const salesAccess = me?.roles?.some((role) => ['super-administrator', 'team-head', 'sales-agent', 'finance'].includes(role));
  const refundAccess = me?.roles?.some((role) => ['super-administrator', 'administrator', 'finance'].includes(role));
  const officeAccess = me?.roles?.some((role) => ['super-administrator', 'administrator', 'office-staff'].includes(role));
  const withSales = salesAccess && !nav.some((item) => item.href === '/manage/sales')
    ? [...nav, { href: '/manage/sales', label: 'Sales & commissions', icon: BadgeIndianRupee }]
    : nav;
  const navItems = refundAccess && !withSales.some((item) => item.href === '/manage/refunds')
    ? [...withSales, { href: '/manage/refunds', label: 'Refund review', icon: CircleDollarSign }]
    : withSales;
  const visibleNavItems = officeAccess && !navItems.some((item) => item.href === '/manage/office-bookings')
    ? [...navItems, { href: '/manage/office-bookings', label: 'Office bookings', icon: TreeDeciduous }]
    : navItems;
  const simpleNavigation = zone === 'Customer portal' || zone === 'Your Tree Passport';
  const navGroups = simpleNavigation ? [] : groupNavigation(visibleNavItems);
  const activeGroup = navGroups.find((group) => group.items.some((item) => (
    location === item.href || (item.href !== visibleNavItems[0]?.href && location.startsWith(item.href))
  )));

  useEffect(() => {
    if (simpleNavigation) return;
    if (activeGroup?.id) {
      setExpandedGroups((current) => current[activeGroup.id] === false ? current : { ...current, [activeGroup.id]: true });
    }
  }, [activeGroup?.id, location, simpleNavigation]);
  useEffect(() => {
    if (!open) {
      if (wasMobileMenuOpen.current) mobileMenuButtonRef.current?.focus();
      wasMobileMenuOpen.current = false;
      return;
    }
    wasMobileMenuOpen.current = true;
    const panel = mobileMenuPanelRef.current;
    const getFocusable = () => Array.from(panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((element) => element.getAttribute('aria-hidden') !== 'true');
    getFocusable()[0]?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  const side = (instance: 'desktop' | 'mobile', mobile = false) => (
    <div ref={mobile ? mobileMenuPanelRef : undefined} className="app-sidebar flex h-full flex-col text-sidebar-foreground">
      <div className="app-sidebar-head px-5 pb-4 pt-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" data-testid="link-app-home" onClick={() => setOpen(false)} className="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"><Wordmark light /></Link>
          {mobile && <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-white/10 p-2 text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-ivory focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring" aria-label="Close navigation" data-testid="button-close-app-menu"><X aria-hidden="true" className="h-5 w-5" /></button>}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
          <div className="min-w-0"><p className="eyebrow text-harvest">{simpleNavigation ? t(zone) : t('Staff workspace')}</p>
            {!simpleNavigation && <p className="mt-1 truncate text-[11px] font-medium tracking-wide text-sidebar-foreground/55">{t(zone)}</p>}
          </div>
          {!simpleNavigation && <span className="rounded-md border border-white/10 bg-white/[0.035] px-2 py-1 font-mono text-[9px] uppercase tracking-[0.16em] text-sidebar-foreground/65">{t('Staff')}</span>}
        </div>
      </div>
      <nav id={`${instance}-staff-navigation`} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3" aria-label={simpleNavigation ? `${t(zone)} navigation` : t('Staff workspace navigation')}>
        {simpleNavigation ? visibleNavItems.map((n) => {
          const active = location === n.href || (n.href !== visibleNavItems[0]?.href && location.startsWith(n.href));
          return (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} data-testid={`link-app-${n.label.toLowerCase().replace(/\s+/g, '-')}`}
              aria-current={active ? 'page' : undefined}
              className={cn('group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring', active ? 'bg-sidebar-accent text-ivory shadow-sm' : 'text-sidebar-foreground/70 hover:bg-white/[0.045] hover:text-ivory')}>
              <n.icon aria-hidden="true" className={cn('h-4 w-4', active ? 'text-harvest' : 'text-sidebar-foreground/45 group-hover:text-harvest')} />{t(n.label)}
            </Link>
          );
        }) : navGroups.map((group) => {
          const expanded = expandedGroups[group.id] ?? activeGroup?.id === group.id;
          const panelId = `${instance}-nav-group-${group.id}`;
          return (
            <section key={group.id} className="nav-group">
              <button type="button" aria-expanded={expanded} aria-controls={panelId}
                onClick={() => setExpandedGroups((current) => ({ ...current, [group.id]: !expanded }))}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.13em] text-sidebar-foreground/55 transition-colors hover:bg-white/[0.035] hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                data-testid={`button-nav-group-${group.id}`}>
                <span>{t(group.label)}</span>
                <ChevronDown aria-hidden="true" className={cn('h-3 w-3 transition-transform duration-150 motion-reduce:transition-none', expanded && 'rotate-180')} />
              </button>
              <div id={panelId} hidden={!expanded} className="space-y-0.5 px-1 pb-1.5 pt-0.5">
                {group.items.map((n) => {
                  const active = location === n.href || (n.href !== visibleNavItems[0]?.href && location.startsWith(n.href));
                  return (
                    <Link key={n.href} href={n.href} onClick={() => setOpen(false)} data-testid={`link-app-${n.label.toLowerCase().replace(/\s+/g, '-')}`}
                      aria-current={active ? 'page' : undefined}
                      className={cn('group relative flex items-center gap-2.5 rounded-md px-2.5 py-[9px] text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring', active ? 'bg-[#254c3d] text-ivory shadow-[inset_0_0_0_1px_rgba(232,177,105,0.14)]' : 'text-sidebar-foreground/72 hover:bg-white/[0.055] hover:text-ivory')}>
                      {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[2px] rounded-full bg-harvest" />}
                      <n.icon aria-hidden="true" className={cn('ml-0.5 h-[15px] w-[15px] shrink-0', active ? 'text-harvest' : 'text-sidebar-foreground/45 group-hover:text-harvest')} />
                      <span className="min-w-0 truncate">{t(n.label)}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </nav>
      <div className="app-sidebar-footer mx-3 mb-3 rounded-xl border border-white/10 bg-black/10 p-3">
        {footerLink}
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#d79a55] font-semibold text-[#17372d] shadow-sm">{initials || 'P'}</span>
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold tracking-[0.01em]" data-testid="text-user-name">{name}</span>
        </div>
        <form action="/api/auth/logout" method="post" target="_top" onSubmit={() => { clearFieldTaskListCache(); queryClient.clear(); }} className="mt-2.5 border-t border-white/10 pt-2">
          <button type="submit" className="inline-flex w-full items-center rounded-md px-2 py-1.5 text-left text-[11px] font-medium text-sidebar-foreground/60 transition-colors hover:bg-white/[0.05] hover:text-ivory focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring" data-testid="button-sign-out">Sign out</button>
        </form>
      </div>
    </div>
  );

  useEffect(() => { setOpen(false); }, [location]);

  return (
    <div className="operations-shell flex min-h-[100dvh] bg-background">
      <aside className="sticky top-0 hidden h-[100dvh] w-[17rem] shrink-0 lg:block">{side('desktop')}</aside>
      {open && <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label={`${zone} navigation`}><div className="w-[17rem] max-w-[88vw] shadow-2xl">{side('mobile', true)}</div><button type="button" aria-label="Close navigation" data-testid="button-dismiss-app-menu" className="flex-1 bg-[#10291f]/70 backdrop-blur-[2px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-harvest" onClick={() => setOpen(false)} /></div>}
      <div className="min-w-0 flex-1">
        <div className="flex h-[calc(4rem+var(--sat))] items-center justify-between border-b border-border px-5 pt-[var(--sat)] lg:hidden">
          <Wordmark />
          <button ref={mobileMenuButtonRef} type="button" onClick={() => setOpen((value) => !value)} className="rounded-lg p-2 text-emerald transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={open} aria-label={open ? 'Close navigation menu' : 'Open navigation menu'} data-testid="button-app-menu">{open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}</button>
        </div>
         <main className="app-content mx-auto max-w-6xl px-5 py-8 md:px-10 md:py-12">{children}</main>
      </div>
    </div>
  );
}

export function AppHeading({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="app-heading manga-heading mb-10 flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div className="relative min-w-0">
        <p className="eyebrow heading-kicker text-leaf"><span className="heading-kicker-mark" aria-hidden="true"><Sparkles className="h-3.5 w-3.5" /></span>{eyebrow}</p>
        <h1 className="mt-3 text-4xl font-light text-emerald md:text-5xl" data-testid="text-app-title">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
