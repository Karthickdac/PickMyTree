import { lazy, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { Route, Switch, useLocation, Router as WouterRouter, Link, Redirect } from 'wouter';
import { Lock } from 'lucide-react';
import { getGetMeQueryKey, useGetMe } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SiteShell } from '@/components/site/site-shell';
import { PublicLanguageArea, SiteLanguageProvider } from '@/components/site/language';
import { Skeleton } from '@/components/ui/skeleton';
import NotFound from '@/pages/not-found';
import HomePage from '@/pages/home';
import { AdoptPage, TreeDetailPage } from '@/pages/adopt';
import {
  ArticlePage, ContactPage, CorporatePage, FaqPage, FarmDetailPage, FarmsPage, HowItWorksPage, LearnPage, LegalPage, NourishPage, PassportPage, TransparencyPage,
} from '@/pages/info';
import SignInPage from '@/pages/sign-in';
// Staff, portal and checkout surfaces are code-split so public visitors do not
// download the full management application on first load.
const PortalPage = lazy(() => import('@/pages/portal'));
const CarePage = lazy(() => import('@/pages/care'));
const WorkspacePage = lazy(() => import('@/pages/workspace'));
const ManageFarmsPage = lazy(() => import('@/pages/manage').then((m) => ({ default: m.ManageFarmsPage })));
const ManageFarmDetailPage = lazy(() => import('@/pages/manage').then((m) => ({ default: m.ManageFarmDetailPage })));
const SchemesPage = lazy(() => import('@/pages/schemes').then((m) => ({ default: m.SchemesPage })));
const SchemeEditorPage = lazy(() => import('@/pages/schemes').then((m) => ({ default: m.SchemeEditorPage })));
const SchemeCheckoutPreviewPage = lazy(() => import('@/pages/schemes').then((m) => ({ default: m.SchemeCheckoutPreviewPage })));
const AdoptionReadinessPage = lazy(() => import('@/pages/readiness'));
const CheckoutPage = lazy(() => import('@/pages/checkout').then((m) => ({ default: m.CheckoutPage })));
const AdoptionOrderPage = lazy(() => import('@/pages/checkout').then((m) => ({ default: m.AdoptionOrderPage })));
const AccessPage = lazy(() => import('@/pages/access'));
const TeamSalesPage = lazy(() => import('@/pages/team-sales'));
const RefundsPage = lazy(() => import('@/pages/refunds').then((m) => ({ default: m.RefundsPage })));
const PrivatePassportPage = lazy(() => import('@/pages/private-passport'));
const ReportsPage = lazy(() => import('@/pages/reports'));
const OfficeBookingsPage = lazy(() => import('@/pages/office-bookings').then((m) => ({ default: m.OfficeBookingsPage })));
const ClaimOfficeBookingPage = lazy(() => import('@/pages/office-bookings').then((m) => ({ default: m.ClaimOfficeBookingPage })));
const GiftCataloguePage = lazy(() => import('@/pages/gift').then((m) => ({ default: m.GiftCataloguePage })));
const GiftOrdersPage = lazy(() => import('@/pages/gift').then((m) => ({ default: m.GiftOrdersPage })));
const GiftOrderPage = lazy(() => import('@/pages/gift').then((m) => ({ default: m.GiftOrderPage })));
const RedeemPage = lazy(() => import('@/pages/redeem').then((m) => ({ default: m.RedeemPage })));
const VerifyPage = lazy(() => import('@/pages/redeem').then((m) => ({ default: m.VerifyPage })));
const ManageGiftsPage = lazy(() => import('@/pages/manage-gifts'));
import { basePath, errorStatus } from '@/lib/brand';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, err) => errorStatus(err) !== 401 && errorStatus(err) !== 403 && errorStatus(err) !== 404 && n < 2, staleTime: 30_000 } },
});

function RequireSession({ children }: { children: ReactNode }) {
  const { data, isLoading, error } = useGetMe({ query: { retry: false, queryKey: getGetMeQueryKey() } });
  if (isLoading) return <div className="mx-auto max-w-4xl space-y-4 p-10"><Skeleton className="h-12 w-1/2" /><Skeleton className="h-64" /></div>;
  if (!data) {
    return (
      <div className="topo-bg flex min-h-[100dvh] items-center justify-center px-5">
        <div className="max-w-md text-center">
          <Lock className="mx-auto h-10 w-10 text-leaf" strokeWidth={1.25} />
          <h1 className="mt-5 text-4xl font-light text-emerald">Verified sign-in required.</h1>
          <p className="mt-3 text-muted-foreground">{errorStatus(error) === 401 || !error ? 'Sign in with your mobile number and the one-time code sent by SMS to open your private portal.' : 'We could not confirm your session right now.'}</p>
          <div className="mt-7 flex justify-center gap-3">
            <Link href={`/sign-in?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`} className="rounded-full bg-emerald px-6 py-3 font-semibold text-ivory" data-testid="link-gate-signin">Sign in with mobile</Link>
            <Link href="/" className="rounded-full border border-emerald px-6 py-3 font-semibold text-emerald" data-testid="link-gate-home">Home</Link>
          </div>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

function Public({ children }: { children: ReactNode }) {
  return <PublicLanguageArea><SiteShell>{children}</SiteShell></PublicLanguageArea>;
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <Suspense fallback={<div className="mx-auto max-w-4xl space-y-4 p-10" aria-busy="true"><Skeleton className="h-12 w-1/2" /><Skeleton className="h-64" /></div>}>
      <Switch>
        <Route path="/"><Public><HomePage /></Public></Route>
        <Route path="/adopt"><Public><AdoptPage /></Public></Route>
        <Route path="/adopt/:id"><Public><TreeDetailPage /></Public></Route>
        <Route path="/how-it-works"><Public><HowItWorksPage /></Public></Route>
        <Route path="/farms"><Public><FarmsPage /></Public></Route>
        <Route path="/farms/:id"><Public><FarmDetailPage /></Public></Route>
        <Route path="/tree-passport"><Public><PassportPage /></Public></Route>
        <Route path="/transparency"><Public><TransparencyPage /></Public></Route>
        <Route path="/learn"><Public><LearnPage /></Public></Route>
        <Route path="/learn/:id"><Public><ArticlePage /></Public></Route>
        <Route path="/nourish"><Public><NourishPage /></Public></Route>
        <Route path="/gift"><Public><GiftCataloguePage /></Public></Route>
        <Route path="/gift-orders"><Public><RequireSession><GiftOrdersPage /></RequireSession></Public></Route>
        <Route path="/gift-orders/:id"><Public><RequireSession><GiftOrderPage /></RequireSession></Public></Route>
        <Route path="/redeem"><Public><RedeemPage /></Public></Route>
        <Route path="/verify"><Public><VerifyPage /></Public></Route>
        <Route path="/corporate-gifting"><Public><CorporatePage /></Public></Route>
        <Route path="/faq"><Public><FaqPage /></Public></Route>
        <Route path="/contact"><Public><ContactPage /></Public></Route>
        <Route path="/privacy"><Public><LegalPage kind="privacy" /></Public></Route>
        <Route path="/terms"><Public><LegalPage kind="terms" /></Public></Route>
        <Route path="/sign-in/*?"><PublicLanguageArea><div className="orchard-auth-surface"><SignInPage /></div></PublicLanguageArea></Route>
        <Route path="/sign-up/*?"><PublicLanguageArea><div className="orchard-auth-surface"><SignInPage /></div></PublicLanguageArea></Route>
        <Route path="/portal"><RequireSession><PortalPage /></RequireSession></Route>
        <Route path="/portal/trees/:id"><RequireSession><PrivatePassportPage /></RequireSession></Route>
        <Route path="/portal/care"><RequireSession><CarePage /></RequireSession></Route>
        <Route path="/portal/:section"><RequireSession><PortalPage /></RequireSession></Route>
        <Route path="/workspace"><RequireSession><WorkspacePage /></RequireSession></Route>
        <Route path="/workspace/tickets"><RequireSession><Redirect to="/workspace/support" /></RequireSession></Route>
        <Route path="/workspace/schemes"><RequireSession><Redirect to="/manage/schemes" /></RequireSession></Route>
        <Route path="/workspace/:module"><RequireSession><WorkspacePage /></RequireSession></Route>
        <Route path="/manage"><RequireSession><ManageFarmsPage /></RequireSession></Route>
        <Route path="/manage/farms"><RequireSession><ManageFarmsPage /></RequireSession></Route>
        <Route path="/manage/farms/:id"><RequireSession><ManageFarmDetailPage /></RequireSession></Route>
        <Route path="/manage/adoption-readiness"><RequireSession><AdoptionReadinessPage /></RequireSession></Route>
        <Route path="/manage/access"><RequireSession><AccessPage /></RequireSession></Route>
        <Route path="/manage/sales/claim"><RequireSession><TeamSalesPage /></RequireSession></Route>
        <Route path="/manage/sales"><RequireSession><TeamSalesPage /></RequireSession></Route>
        <Route path="/manage/office-bookings"><RequireSession><OfficeBookingsPage /></RequireSession></Route>
        <Route path="/claim-office-booking"><ClaimOfficeBookingPage /></Route>
        <Route path="/manage/refunds"><RequireSession><RefundsPage /></RequireSession></Route>
        <Route path="/manage/gifts"><RequireSession><ManageGiftsPage /></RequireSession></Route>
        <Route path="/manage/reports"><RequireSession><ReportsPage /></RequireSession></Route>
        <Route path="/checkout/:treeId"><Public><CheckoutPage /></Public></Route>
        <Route path="/adoption-orders/:id"><Public><RequireSession><AdoptionOrderPage /></RequireSession></Public></Route>
        <Route path="/payment-tests/:id"><Public><RequireSession><AdoptionOrderPage testOnly /></RequireSession></Public></Route>
        <Route path="/manage/schemes"><RequireSession><SchemesPage /></RequireSession></Route>
        <Route path="/manage/schemes/:id/checkout-preview"><RequireSession><SchemeCheckoutPreviewPage /></RequireSession></Route>
        <Route path="/manage/schemes/:id"><RequireSession><SchemeEditorPage /></RequireSession></Route>
        <Route><Public><NotFound /></Public></Route>
      </Switch>
      </Suspense>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={basePath}>
          <MotionConfig reducedMotion="user"><SiteLanguageProvider><Router /></SiteLanguageProvider></MotionConfig>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
