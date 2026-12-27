import { type ReactNode, useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { getGetMeQueryKey, useGetMe } from '@workspace/api-client-react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, ChevronDown, Gift, Home, Menu, Tractor, TreeDeciduous, UserRound, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { canManageFarms } from '@/lib/manage';
import { LanguageToggle, useSiteLanguage } from '@/components/site/language';
import brandLogo from '@assets/PickMyTree_Eco_Logo_1797436249700.png';
import { PwaInstall, requestInstall } from '@/pwa/install';
import { Download } from 'lucide-react';

const NAV = [
  { href: '/', label: 'Home' },
  { href: '/adopt', label: 'Trees' },
  { href: '/farms', label: 'Farms' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/gift', label: 'Gifts' },
];
const MORE = [
  { href: '/tree-passport', label: 'Tree Passport' },
  { href: '/transparency', label: 'Transparency' },
  { href: '/learn', label: 'Learn' },
  { href: '/nourish', label: 'Nourish' },
  { href: '/corporate-gifting', label: 'Corporate gifting' },
  { href: '/faq', label: 'FAQ' },
  { href: '/contact', label: 'Contact' },
];

export function Wordmark({ light = false }: { light?: boolean }) {
  // The logo asset has a white background; mix-blend-multiply makes that
  // white take on the cream header/sign-in surface exactly, so there is no
  // white sticker box. On dark surfaces (footer, staff sidebar) multiply
  // would darken the artwork, so those keep a deliberate cream pill instead.
  return (
    <span className={cn('inline-flex shrink-0', light && 'rounded-xl bg-[#fdf8ec] px-2.5 py-1.5 shadow-sm ring-1 ring-white/20')}>
      <img
        src={brandLogo}
        alt="Pick My Tree — Adopt a Tree • Enjoy Nature"
        className={cn('h-14 w-auto max-w-[215px] object-contain min-[480px]:h-[84px] min-[480px]:max-w-[320px]', !light && 'mix-blend-multiply')}
        data-testid="img-brand-logo"
      />
    </span>
  );
}

function isActiveFor(location: string, href: string) {
  return href === '/' ? location === '/' : location.startsWith(href);
}

function Header() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => isActiveFor(location, href);
  const { locale } = useSiteLanguage();
  const [scrolled, setScrolled] = useState(false);
  const { data: me } = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={cn('orchard-header sticky top-0 z-40 transition-colors duration-300', 'border-b border-border bg-card', scrolled && 'is-scrolled shadow-md')}>
      <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between gap-3 px-5 min-[480px]:h-[96px] md:px-8">
        <Link href="/" className="-ml-3 md:-ml-5" data-testid="link-home"><Wordmark /></Link>
        <nav className={cn('hidden items-center gap-0.5', locale === 'ta' ? '2xl:flex' : 'xl:flex')} aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} data-testid={`link-nav-${n.href.slice(1) || 'home'}`}
                className={cn('nav-ink-link relative rounded-full px-4 py-2 text-[14.5px] font-semibold transition-colors',
                isActive(n.href) ? 'text-ivory' : 'text-emerald hover:bg-secondary')}>
              {isActive(n.href) && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-emerald" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
              <span className="relative">{n.label}</span>
            </Link>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-[14.5px] font-semibold text-emerald outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring" data-testid="button-nav-more">More <ChevronDown className="h-4 w-4" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-2xl p-1.5">
              {MORE.map((m) => <DropdownMenuItem key={m.href} asChild className="rounded-xl px-3 py-2.5 text-[14px] font-medium text-emerald"><Link href={m.href} data-testid={`link-more-${m.href.slice(1)}`}>{m.label}</Link></DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
        <div className="flex items-center gap-2">
          <LanguageToggle />
          {me && canManageFarms(me.roles) && <Link href="/manage/farms" className={cn('hidden items-center gap-1.5 rounded-full border-2 border-harvest bg-card px-4 py-2 text-sm font-semibold text-emerald shadow-sm', locale === 'ta' ? '2xl:inline-flex' : 'xl:inline-flex')} data-testid="link-manage-farms"><Tractor className="h-4 w-4 text-harvest" />Manage farms</Link>}
          {me ? (
            <Link href="/portal" className={cn('hidden items-center gap-1.5 rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory', locale === 'ta' ? '2xl:inline-flex' : 'xl:inline-flex')} data-testid="link-portal">My portal <ArrowUpRight className="h-4 w-4" /></Link>
          ) : (
            <Link href="/sign-in" className={cn('hidden items-center gap-1.5 rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory transition-transform hover:-translate-y-0.5', locale === 'ta' ? '2xl:inline-flex' : 'xl:inline-flex')} data-testid="link-sign-in">
              Sign in with mobile <ArrowUpRight className="h-4 w-4" />
            </Link>
          )}
          <button type="button" className={cn('inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-semibold text-emerald shadow-sm', locale === 'ta' ? '2xl:hidden' : 'xl:hidden')} onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Menu" data-testid="button-menu">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}<span>Menu</span>
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            className={cn('max-h-[calc(100dvh-80px-var(--sat))] overflow-y-auto border-t border-border bg-background px-5 pb-8 pt-4 shadow-xl', locale === 'ta' ? '2xl:hidden' : 'xl:hidden')} aria-label="Mobile">
            <div className="grid grid-cols-2 gap-2">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} data-testid={`link-mobile-${n.href.slice(1) || 'home'}`} className={cn('rounded-2xl border px-4 py-4 font-display text-xl', isActive(n.href) ? 'border-emerald bg-emerald text-ivory' : 'border-border bg-card text-emerald')}>{n.label}</Link>
              ))}
            </div>
            <p className="eyebrow mt-6 text-muted-foreground">More</p>
            <div className="mt-2 grid grid-cols-2 gap-x-4">
              {MORE.map((n) => <Link key={n.href} href={n.href} className="border-b border-border/60 py-3 text-[15px] font-medium text-emerald">{n.label}</Link>)}
            </div>
            {me && <Link href="/portal" className="mt-5 block rounded-full bg-emerald py-3 text-center font-semibold text-ivory">My portal</Link>}
            {me && canManageFarms(me.roles) && <Link href="/manage/farms" className="mt-5 block rounded-full border border-emerald py-3 text-center font-semibold text-emerald" data-testid="link-mobile-manage">Manage farms</Link>}
            {!me && <Link href="/sign-in" className="mt-5 block rounded-full bg-emerald py-3 text-center font-semibold text-ivory">Sign in with mobile</Link>}
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

function Footer() {
  const { t } = useSiteLanguage();
  const cols = [
    { title: 'Adopt', links: [['/adopt', 'Catalogue'], ['/how-it-works', 'How it works'], ['/tree-passport', 'Tree Passport'], ['/nourish', 'Nourish (optional)']] },
    { title: 'Trust', links: [['/farms', 'Farms'], ['/transparency', 'Transparency Centre'], ['/learn', 'Learn agriculture'], ['/faq', 'Questions'], ['/manage/farms', 'Farm owner sign-in']] },
    { title: 'Gifting', links: [['/gift', 'Harvest gifts'], ['/gift-orders', 'My gift orders'], ['/redeem', 'Redeem a gift'], ['/verify', 'Verify a certificate'], ['/corporate-gifting', 'Corporate gifting']] },
    { title: 'Policies', links: [['/privacy', 'Privacy notice'], ['/terms', 'Terms']] },
  ];
  return (
    <footer className="ring-lines relative overflow-hidden bg-emerald text-ivory">
      <div className="mx-auto max-w-7xl px-5 py-10 md:px-8 md:py-12">
        <div className="grid grid-cols-2 gap-x-7 gap-y-8 md:grid-cols-5 md:gap-8">
          <div className="col-span-2 md:col-span-1"><Wordmark light /><p className="mt-4 max-w-[220px] text-sm leading-relaxed text-ivory/70">{t('Adopt a tree in Tamil Nadu, follow its seasons, and share in its harvest.')}</p></div>
          {cols.map((c) => (
            <div key={c.title}>
              <p className="eyebrow text-ivory/50">{t(c.title)}</p>
              <ul className="mt-4 space-y-2.5">
                {c.links.map(([href, label]) => (
                  <li key={href}><Link href={href} className="text-sm text-ivory/85 transition-colors hover:text-harvest">{t(label)}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-col justify-between gap-4 border-t border-ivory/15 pt-5 text-xs text-ivory/65 md:flex-row md:items-end">
          <div className="flex flex-col gap-2">
            <span>© {new Date().getFullYear()} Kavora Agro Ventures Private Limited · Pick My Tree</span>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <Link href="/contact" className="underline underline-offset-4 hover:text-harvest">{t('Talk to our team')}</Link>
              <span aria-hidden="true">·</span>
              <Link href="/manage/farms" className="underline underline-offset-4 hover:text-harvest" data-testid="link-footer-manage">{t('Farm management')}</Link>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={requestInstall} className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-harvest" data-testid="button-footer-install"><Download className="h-3.5 w-3.5" />{t('Get the app')}</button>
            </div>
          </div>
          <span className="max-w-md md:text-right">{t('Your selected plan sets harvest options and costs. Actual yields vary by season.')}</span>
        </div>
      </div>
    </footer>
  );
}

function BottomNav() {
  const [location] = useLocation();
  const { data: me } = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  const items = [
    { href: '/', label: 'Home', icon: Home },
    { href: '/adopt', label: 'Trees', icon: TreeDeciduous },
    { href: '/farms', label: 'Farms', icon: Tractor },
    { href: '/gift', label: 'Gifts', icon: Gift },
    me ? { href: '/portal', label: 'My portal', icon: UserRound } : { href: '/sign-in', label: 'Sign in', icon: UserRound },
  ];
  return (
    <nav aria-label="Quick" className="bottom-nav fixed inset-x-0 bottom-0 z-40 lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5 px-2 pt-1.5">
        {items.map((it) => {
          const active = isActiveFor(location, it.href);
          return (
            <Link key={it.href} href={it.href} data-testid={`link-bottom-${it.href.slice(1) || 'home'}`} aria-current={active ? 'page' : undefined}
              className={cn('flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-semibold transition-colors', active ? 'text-emerald' : 'text-muted-foreground')}>
              <span className={cn('flex h-8 w-14 items-center justify-center rounded-full transition-all', active && 'bg-emerald text-ivory shadow-md')}><it.icon className="h-5 w-5" /></span>
              {it.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function SiteShell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [location]);
  return (
    <div className="orchard-public-shell flex min-h-[100dvh] flex-col">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-[calc(1rem+var(--sat))] focus:z-50 focus:rounded-full focus:bg-emerald focus:px-5 focus:py-2.5 focus:font-semibold focus:text-ivory">Skip to content</a>
      <Header />
      <main id="main-content" className="public-main flex-1">{children}</main>
      <Footer />
      <BottomNav />
      <PwaInstall />
    </div>
  );
}
