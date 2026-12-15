import { InvitePage } from './pages/public/invite/InvitePage';
import { useAuthState, useQuery, useAuthActions } from './lib/api/react';
import { Suspense, useEffect, useState } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  Outlet,
  useParams,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import { isOfflineAvailable, useDisconnected } from './lib/offlineMode';
import { ReconnectButton } from './components/layout/ReconnectButton';
import { LoginPage } from './pages/public/auth/LoginPage';
import { ThemeProvider } from './components/ui/theme-provider';
import { Toaster } from 'sonner';
import { applyColorTheme } from './lib/colorTheme';
import { useInstanceConfig } from './hooks/useInstanceConfig';
import { RegisterPage } from './pages/public/auth/RegisterPage';
import { PublicProduct } from './pages/public/products/PublicProduct';
import { ShortProductLink } from './pages/public/products/ShortProductLink';
import { UserRoleProvider } from './context/UserRoleProvider';
import { NavigationHistoryProvider } from './context/NavigationHistoryProvider';
import { LandingPage } from './pages/public/landing/LandingPage';
import { HomePage } from './pages/dashboard/HomePage';
import { CurrentBazaarRedirect, InstanceHomePage } from './pages/public/instance/InstanceHomePage';
import { PublicEventLanding } from './pages/public/events/PublicEventPage';
import { PublicEventProductsPage } from './pages/public/events/PublicEventProductsPage';
import { FeaturesPage } from './pages/public/company/FeaturesPage';
import { BazaarTypePage } from './pages/public/company/BazaarTypePage';
import { ComparisonPage } from './pages/public/company/ComparisonPage';
import { PricingPage } from './pages/public/company/PricingPage';
import { AboutPage } from './pages/public/company/AboutPage';
import { ContactPage } from './pages/public/company/ContactPage';
import { LegalPage } from './pages/public/legal/LegalPage';
import { UnsubscribePage } from './pages/public/notifications/UnsubscribePage';
import { useTheme } from './components/ui/theme-context';
import { ResponsiveSidebar } from './components/layout/ResponsiveSidebar';
import { RouteErrorBoundary } from './components/layout/PageErrorBoundary';
import { OfflineBanner } from './components/layout/OfflineBanner';
import { LanguageHint } from './components/layout/LanguageVersions';
import { OwnCheckInKeySync } from './components/OwnCheckInKeySync';
import { Header } from './components/layout/Header';
import { scrollToHash } from './components/marketing/scrollToSection';
import { SidebarProvider } from './context/SidebarProvider';
import { OnboardingProvider } from './context/OnboardingContext';
import { OnboardingOverlay } from './components/onboarding/OnboardingOverlay';
import { api } from './lib/api/functions';
import { loginPath } from './lib/loginRedirect';
import { runtimeConfig } from './lib/runtimeConfig';
import { useLocaleFromRoute, useSyncAccountLocale } from './i18n/useLocale';
import type { Locale } from './shared/constants';
import {
  LOCALIZED_ROUTES,
  PREFIXED_LOCALES,
  splitLocalePrefix,
  localizedPath,
} from './shared/localizedRoutes';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { WELCOME_PATH } from './native/settings';
import { PageSkeleton } from './components/ui/loading';
import { AppMarketingProvider } from './components/marketing/AppMarketingProvider';
import { StartRedirect } from './pages/public/start/StartRedirect';
import { lazyPage, preloadPages } from './lib/lazyPage';
import { AdminGuard } from './pages/administrator/components/AdminShared';

// Pages behind the sign-in: own chunks, so the public pages load faster
const MyProductsPage = lazyPage(
  () => import('./pages/seller/products/MyProductsPage'),
  'MyProductsPage'
);
const AllBazaarsPage = lazyPage(() => import('./pages/dashboard/DashboardPage'), 'AllBazaarsPage');
const MySalesPage = lazyPage(() => import('./pages/seller/sales/MySalesPage'), 'MySalesPage');
const ProductForm = lazyPage(() => import('./pages/seller/products/ProductForm'), 'ProductForm');
const EventManagementDashboard = lazyPage(
  () => import('./pages/organizer/events/EventManagementDashboard'),
  'EventManagementDashboard'
);
const SettingsPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/SettingsPage'),
  'SettingsPage'
);
const PromoPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/PromoPage'),
  'PromoPage'
);
const EditEventForm = lazyPage(
  () => import('./pages/organizer/events/EditEventForm'),
  'EditEventForm'
);
const NotFoundPage = lazyPage(() => import('./pages/public/notFound/NotFoundPage'), 'NotFoundPage');
const BazaarSearchPage = lazyPage(
  () => import('./pages/public/events/BazaarSearchPage'),
  'BazaarSearchPage'
);
const SearchEventsPage = lazyPage(
  () => import('./pages/seller/events/SearchEventsPage'),
  'SearchEventsPage'
);
const AccountPage = lazyPage(() => import('./pages/account/AccountPage'), 'AccountPage');
const AdminPage = lazyPage(() => import('./pages/administrator/AdminPage'), 'AdminPage');
const AdminUsersPage = lazyPage(
  () => import('./pages/administrator/AdminUsersPage'),
  'AdminUsersPage'
);
const AdminEventsPage = lazyPage(
  () => import('./pages/administrator/AdminEventsPage'),
  'AdminEventsPage'
);
const AdminOverviewPage = lazyPage(
  () => import('./pages/administrator/AdminOverviewPage'),
  'AdminOverviewPage'
);
const AdminReportsPage = lazyPage(
  () => import('./pages/administrator/AdminReportsPage'),
  'AdminReportsPage'
);
const AdminContentPage = lazyPage(
  () => import('./pages/administrator/AdminContentPage'),
  'AdminContentPage'
);
const AdminMessagesPage = lazyPage(
  () => import('./pages/administrator/AdminMessagesPage'),
  'AdminMessagesPage'
);
const AdminCategoriesPage = lazyPage(
  () => import('./pages/administrator/AdminCategoriesPage'),
  'AdminCategoriesPage'
);
const AdminFeaturesPage = lazyPage(
  () => import('./pages/administrator/AdminFeaturesPage'),
  'AdminFeaturesPage'
);
const AdminLogPage = lazyPage(() => import('./pages/administrator/AdminLogPage'), 'AdminLogPage');
const AdminSettingsPage = lazyPage(
  () => import('./pages/administrator/AdminSettingsPage'),
  'AdminSettingsPage'
);
const AdminLegalPagesPage = lazyPage(
  () => import('./pages/administrator/AdminLegalPagesPage'),
  'AdminLegalPagesPage'
);
const SellerManagementPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/SellerManagementPage'),
  'SellerManagementPage'
);
const ProductManagementPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/ProductManagementPage'),
  'ProductManagementPage'
);
const CashReconciliationPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CashReconciliationPage'),
  'CashReconciliationPage'
);
const CheckoutPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CheckoutPage'),
  'CheckoutPage'
);
const FullscreenCheckoutPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CheckoutPage'),
  'FullscreenCheckoutPage'
);

function PublicEventWrapper() {
  const { eventId } = useParams();
  const navigate = useNavigate();

  return (
    <PublicEventLanding
      eventId={eventId || null}
      onNavigate={(page, state) => navigate(page === 'login' ? '/login' : `/${page}`, { state })}
    />
  );
}

function EditEventRedirect() {
  const { eventId } = useParams();
  return <Navigate to={`/events/view/${eventId}/settings`} replace />;
}

/** The colour scheme an admin chose, on every page (src/lib/colorTheme.ts) */
function ColorThemeSync() {
  const { colorTheme } = useInstanceConfig();
  useEffect(() => {
    if (colorTheme) applyColorTheme(colorTheme);
  }, [colorTheme]);
  return null;
}

function AppToaster() {
  const { resolvedTheme } = useTheme();
  // Phones: at the top, over the header; at the bottom they hid the content, the tab
  // bar and the save buttons
  const phone = useIsPhone();
  return (
    <Toaster
      richColors
      position={phone ? 'top-center' : 'bottom-right'}
      theme={resolvedTheme}
      mobileOffset={{ top: 'calc(0.5rem + env(safe-area-inset-top))' }}
    />
  );
}

const PHONE_QUERY = '(max-width: 639px)';

function useIsPhone() {
  const [phone, setPhone] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_QUERY).matches
  );
  useEffect(() => {
    const query = window.matchMedia?.(PHONE_QUERY);
    if (!query) return;
    const update = () => setPhone(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return phone;
}

function ScrollToTop() {
  const location = useLocation();

  useEffect(() => {
    // A link to a section (`/features#card-payment`) lands on it, not at the top.
    if (location.hash) return scrollToHash(location.hash);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, location.search, location.hash]);

  return null;
}

const isSingleInstance = runtimeConfig.mode === 'single';

/**
 * In the mobile app the welcome replaces the landing page. It runs outside the app
 * (src/native/start.tsx), so this reloads to it.
 */
function AppWelcome() {
  useEffect(() => window.location.replace(WELCOME_PATH), []);
  return null;
}

function LabelsRedirect() {
  const { pathname, search, hash } = useLocation();
  const locale = splitLocalePrefix(pathname).locale ?? 'de';
  return (
    <Navigate
      replace
      to={{
        pathname: localizedPath('/features', locale),
        search,
        hash: hash === '#sortieren' ? hash : '#universal-labels',
      }}
    />
  );
}

function landingPage() {
  if (Capacitor.isNativePlatform()) return <AppWelcome />;
  if (runtimeConfig.marketingUrl) return <Navigate to="/login" replace />;
  return isSingleInstance ? <InstanceHomePage /> : <LandingPage />;
}

/** A page of LOCALIZED_ROUTES in another language than German: like its German route. */
function localizedPage(route: string, locale: Locale) {
  const start = <Navigate to={localizedPath('/', locale)} replace />;
  switch (route) {
    case '/':
      return <HomePage landing={landingPage()} />;
    case '/features':
      return isSingleInstance ? start : <FeaturesPage />;
    case '/labels':
      return isSingleInstance ? start : <LabelsRedirect />;
    case '/pricing':
      return isSingleInstance ? start : <PricingPage />;
    case '/about':
      return isSingleInstance ? start : <AboutPage />;
    case '/contact':
      return <ContactPage />;
    case '/kinderbasar':
      return isSingleInstance ? start : <BazaarTypePage type="kidsBazaar" />;
    case '/kleiderbasar':
      return isSingleInstance ? start : <BazaarTypePage type="clothingBazaar" />;
    case '/skibasar':
      return isSingleInstance ? start : <BazaarTypePage type="skiBazaar" />;
    case '/fahrradboerse':
      return isSingleInstance ? start : <BazaarTypePage type="bikeExchange" />;
    case '/vergleich':
      return isSingleInstance ? start : <ComparisonPage />;
    default:
      return start;
  }
}

/** Signed in: loads the remaining pages while idle, they then also open without connection. */
function PreloadSignedInPages() {
  const { isAuthenticated } = useAuthState();
  useEffect(() => {
    if (!isAuthenticated) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preloadPages, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(preloadPages, 2000);
    return () => clearTimeout(timer);
  }, [isAuthenticated]);
  return null;
}

/** Takes over the language saved at the account after login. */
function AccountLocaleSync() {
  useSyncAccountLocale();
  return null;
}

/** Shows the language of the address, e.g. English on /en/features. */
function RouteLocaleSync() {
  useLocaleFromRoute();
  return null;
}

/** Offline sign-out clears the account and flags, so login cannot wait for those queries. */
function LoginRoute() {
  const { t } = useTranslation();
  const { isLoading, isAuthenticated } = useAuthState();
  const disconnected = useDisconnected();
  if (isLoading || isAuthenticated || !disconnected || !isOfflineAvailable()) return <LoginPage />;
  return (
    <section className="mx-auto mt-10 max-w-md rounded-2xl border bg-card p-6 text-center shadow-sm">
      <h1 className="text-xl font-semibold">{t('offlineSignedOut')}</h1>
      <p className="my-3 text-sm text-muted-foreground">{t('offlineSignInHint')}</p>
      <ReconnectButton className="h-10 bg-primary px-4 text-primary-foreground hover:bg-primary/90 [&>span]:not-sr-only" />
    </section>
  );
}

function App() {
  // Re-renders the whole app when the language changes, also parts without own t()
  useTranslation();
  return (
    <ThemeProvider>
      <AppToaster />
      <ColorThemeSync />
      <AccountLocaleSync />
      <PreloadSignedInPages />
      <OwnCheckInKeySync />
      <Router>
        <ScrollToTop />
        <RouteLocaleSync />
        <UserRoleProvider>
          <NavigationHistoryProvider>
            <OnboardingProvider>
              <SidebarProvider>
                <Header />
                <OfflineBanner />
                <LanguageHint />
                <ResponsiveSidebar>
                  <RouteErrorBoundary>
                    <AppMarketingProvider>
                      <Routes>
                        <Route path="/login" element={<LoginRoute />} />
                        <Route path="/" element={<HomePage landing={landingPage()} />} />
                        {Capacitor.isNativePlatform() && (
                          <Route path={WELCOME_PATH} element={<AppWelcome />} />
                        )}
                        <Route path="/register" element={<RegisterPage />} />
                        {/* The start buttons of the marketing pages; lib/startTargets.ts */}
                        <Route
                          path="/start/organizer"
                          element={<StartRedirect role="organizer" />}
                        />
                        <Route path="/start/seller" element={<StartRedirect role="seller" />} />
                        {/* Old address: the login opens its "forgot password" form */}
                        <Route
                          path="/password-reset-request"
                          element={<Navigate to="/login?mode=reset" replace />}
                        />
                        {/* Advertising for BazarPro; a self-hosted instance has its own start page */}
                        <Route
                          path="/features"
                          element={
                            isSingleInstance ? <Navigate to="/" replace /> : <FeaturesPage />
                          }
                        />
                        <Route
                          path="/labels"
                          element={
                            isSingleInstance ? <Navigate to="/" replace /> : <LabelsRedirect />
                          }
                        />
                        <Route
                          path="/pricing"
                          element={isSingleInstance ? <Navigate to="/" replace /> : <PricingPage />}
                        />
                        <Route
                          path="/about"
                          element={isSingleInstance ? <Navigate to="/" replace /> : <AboutPage />}
                        />
                        {/* Pages for searches: kind of bazaar, comparison with other software */}
                        <Route
                          path="/kinderbasar"
                          element={
                            isSingleInstance ? (
                              <Navigate to="/" replace />
                            ) : (
                              <BazaarTypePage type="kidsBazaar" />
                            )
                          }
                        />
                        <Route
                          path="/kleiderbasar"
                          element={
                            isSingleInstance ? (
                              <Navigate to="/" replace />
                            ) : (
                              <BazaarTypePage type="clothingBazaar" />
                            )
                          }
                        />
                        <Route
                          path="/skibasar"
                          element={
                            isSingleInstance ? (
                              <Navigate to="/" replace />
                            ) : (
                              <BazaarTypePage type="skiBazaar" />
                            )
                          }
                        />
                        <Route
                          path="/fahrradboerse"
                          element={
                            isSingleInstance ? (
                              <Navigate to="/" replace />
                            ) : (
                              <BazaarTypePage type="bikeExchange" />
                            )
                          }
                        />
                        <Route
                          path="/vergleich"
                          element={
                            isSingleInstance ? <Navigate to="/" replace /> : <ComparisonPage />
                          }
                        />
                        <Route path="/invite/:token" element={<InvitePage />} />
                        <Route path="/contact" element={<ContactPage />} />
                        <Route path="/privacy" element={<LegalPage slug="privacy" />} />
                        <Route path="/terms" element={<LegalPage slug="terms" />} />
                        <Route path="/imprint" element={<LegalPage slug="imprint" />} />
                        <Route
                          path="/benachrichtigungen/abbestellen"
                          element={<UnsubscribePage />}
                        />
                        {/* The pages above with an address per language: /en, /en/features, ... */}
                        {PREFIXED_LOCALES.flatMap((locale) =>
                          LOCALIZED_ROUTES.map((route) => (
                            <Route
                              key={`${locale}${route}`}
                              path={localizedPath(route, locale)}
                              element={localizedPage(route, locale)}
                            />
                          ))
                        )}

                        {/* Öffentliche Route für Produktansicht */}
                        <Route path="/products/view/:productId" element={<PublicProduct />} />
                        <Route path="/p/:productId" element={<ShortProductLink />} />
                        <Route path="/public-events/:eventId" element={<PublicEventWrapper />} />
                        <Route
                          path="/public-events/:eventId/products"
                          element={<PublicEventProductsPage />}
                        />

                        {/* Visitors try the creation wizard before signing up (platform only) */}
                        <Route
                          path="/events/new"
                          element={
                            isSingleInstance ? (
                              <RequireSignIn>
                                <EditEventForm />
                              </RequireSignIn>
                            ) : (
                              <Suspense fallback={<PageSkeleton />}>
                                <EditEventForm />
                              </Suspense>
                            )
                          }
                        />

                        {/* One search, signed in with joining: each goes to their own */}
                        <Route
                          path="/bazaars"
                          element={
                            isSingleInstance ? (
                              <Navigate to="/" replace />
                            ) : (
                              <SignedInToBrowseEvents>
                                <BazaarSearchPage />
                              </SignedInToBrowseEvents>
                            )
                          }
                        />
                        {/* Visitors find the bazaars on the public search instead of a login */}
                        <Route
                          path="/browse-events"
                          element={
                            <VisitorsToLandingEvents>
                              {isSingleInstance ? <CurrentBazaarRedirect /> : <SearchEventsPage />}
                            </VisitorsToLandingEvents>
                          }
                        />
                        <Route element={<PrivateMainAppContent />}>
                          <Route path="/my-products" element={<MyProductsPage />} />
                          <Route path="/my-sales" element={<MySalesPage />} />
                          <Route path="/products/new" element={<ProductForm />} />
                          <Route path="/products/edit/:productId" element={<ProductForm />} />
                          <Route path="/account" element={<AccountPage />} />

                          {/* All bazaars of an organizer; `/` opens the chosen one directly */}
                          <Route path="/my-events" element={<AllBazaarsPage />} />
                          {/* Old address: editing is part of the settings now */}
                          <Route path="/events/edit/:eventId" element={<EditEventRedirect />} />
                          <Route
                            path="/events/view/:eventId"
                            element={<EventManagementDashboard />}
                          />
                          <Route
                            path="/events/view/:eventId/sellers"
                            element={<SellerManagementPage />}
                          />
                          <Route
                            path="/events/view/:eventId/products"
                            element={<ProductManagementPage />}
                          />
                          <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
                          <Route
                            path="/events/view/:eventId/checkout/fullscreen"
                            element={<FullscreenCheckoutPage />}
                          />
                          <Route
                            path="/events/view/:eventId/cash"
                            element={<CashReconciliationPage />}
                          />
                          <Route path="/events/view/:eventId/promo" element={<PromoPage />} />
                          <Route path="/events/view/:eventId/settings" element={<SettingsPage />} />

                          <Route element={<AdminGuard />}>
                            <Route path="/admin-panel" element={<AdminPage />} />
                            <Route path="/admin/users" element={<AdminUsersPage />} />
                            <Route path="/admin/events" element={<AdminEventsPage />} />
                            <Route path="/admin" element={<AdminOverviewPage />} />
                            <Route path="/admin/reports" element={<AdminReportsPage />} />
                            <Route path="/admin/content" element={<AdminContentPage />} />
                            <Route path="/admin/categories" element={<AdminCategoriesPage />} />
                            <Route path="/admin/messages" element={<AdminMessagesPage />} />
                            <Route path="/admin/log" element={<AdminLogPage />} />
                            <Route path="/admin/settings" element={<AdminSettingsPage />} />
                            <Route path="/admin/features" element={<AdminFeaturesPage />} />
                            <Route path="/admin/pages" element={<AdminLegalPagesPage />} />
                          </Route>
                        </Route>
                        {/* An address that leads nowhere says so (not silently the start page) */}
                        <Route path="*" element={<NotFoundPage />} />
                      </Routes>
                    </AppMarketingProvider>
                  </RouteErrorBoundary>
                </ResponsiveSidebar>
                <OnboardingOverlay />
              </SidebarProvider>
            </OnboardingProvider>
          </NavigationHistoryProvider>
        </UserRoleProvider>
      </Router>
    </ThemeProvider>
  );
}

/** Signed-in users see the page; visitors the list of bazaars on the landing page. */
function VisitorsToLandingEvents({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuthState();
  const { search } = useLocation();
  if (isLoading) return null;
  if (!isAuthenticated) {
    return <Navigate to={isSingleInstance ? '/#events-section' : `/bazaars${search}`} replace />;
  }
  return <RequireSignIn>{children}</RequireSignIn>;
}

/** Signed in, the search with joining; the search in the address comes along. */
function SignedInToBrowseEvents({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuthState();
  const { search } = useLocation();
  if (isLoading) return null;
  if (isAuthenticated) return <Navigate to={`/browse-events${search}`} replace />;
  return <>{children}</>;
}

function PrivateMainAppContent() {
  return (
    <RequireSignIn>
      <Outlet />
    </RequireSignIn>
  );
}

/** Pages behind the sign-in: visitors go to the login and come back afterwards. */
function RequireSignIn({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { isAuthenticated, isLoading } = useAuthState();
  const { signOut } = useAuthActions();
  const user = useQuery(api.users.viewer);
  const isBlocked = user?.status === 'banned' || user?.status === 'deleted';

  useEffect(() => {
    if (isBlocked) {
      void signOut();
    }
  }, [isBlocked, signOut]);

  if (isLoading) {
    return <PageSkeleton />;
  }

  if (!isAuthenticated) {
    return <Navigate to={loginPath(location.pathname + location.search)} />;
  }

  if (isBlocked) {
    return <Navigate to="/login?error=1" replace />;
  }

  return <Suspense fallback={<PageSkeleton />}>{children}</Suspense>;
}

export default App;
