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
import { ThemeProvider } from './components/ui/theme-provider';
import { Toaster } from 'sonner';
import { applyColorTheme } from './lib/colorTheme';
import { useInstanceConfig } from './hooks/useInstanceConfig';
import { UserRoleProvider } from './context/UserRoleProvider';
import { NavigationHistoryProvider } from './context/NavigationHistoryProvider';
import { HomePage } from './pages/dashboard/HomePage';
import { useTheme } from './components/ui/theme-context';
import { ResponsiveSidebar } from './components/layout/ResponsiveSidebar';
import { RouteErrorBoundary } from './components/layout/PageErrorBoundary';
import { OfflineBanner } from './components/layout/OfflineBanner';
import { LanguageHint } from './components/layout/LanguageVersions';
import { OwnCheckInKeySync } from './components/OwnCheckInKeySync';
import { Header } from './components/layout/Header';
import { scrollToHash } from './lib/scrollToHash';
import { SidebarProvider } from './context/SidebarProvider';
import { OnboardingProvider } from './context/OnboardingContext';
import { useOnboarding } from './context/OnboardingContext';
import { api } from './lib/api/functions';
import { loginPath } from './lib/loginRedirect';
import { runtimeConfig } from './lib/runtimeConfig';
import { useLocaleFromRoute, useSyncAccountLocale } from './i18n/useLocale';
import { PREFIXED_LOCALES, localizedPath } from './shared/localizedRoutes';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { WELCOME_PATH } from './native/settings';
import { PageSkeleton } from './components/ui/loading';
import { DemoTools } from './components/demo/DemoTools';
import { AppMarketingProvider } from './components/marketing/AppMarketingProvider';
import { ToMarketingSite } from './pages/public/start/ToMarketingSite';
import { StartRedirect } from './pages/public/start/StartRedirect';
import { lazyPage, lazyPart, preloadPages, visitorPage } from './lib/lazyPage';

// Each page its own chunk: visitors of a public page load only that one, and not
// the texts of the team's pages (lib/visitorTexts.test.ts)
const InvitePage = visitorPage(() => import('./pages/public/invite/InvitePage'), 'InvitePage');
const EntryPage = visitorPage(() => import('./pages/public/slots/EntryPage'), 'EntryPage');
const SlotBookingPage = visitorPage(
  () => import('./pages/public/slots/SlotBookingPage'),
  'SlotBookingPage'
);
const VolunteerLinkPage = visitorPage(
  () => import('./pages/public/volunteer/VolunteerLinkPage'),
  'VolunteerLinkPage'
);
const VolunteerConfirmPage = visitorPage(
  () => import('./pages/public/volunteer/VolunteerConfirmPage'),
  'VolunteerConfirmPage'
);
const LoginPage = visitorPage(
  () => import('./pages/public/auth/LoginPage'),
  'LoginPage',
  /^\/login$/
);
const RegisterPage = visitorPage(
  () => import('./pages/public/auth/RegisterPage'),
  'RegisterPage',
  /^\/register$/
);
const PublicProduct = visitorPage(
  () => import('./pages/public/products/PublicProduct'),
  'PublicProduct',
  /^\/products\/view\//
);
const ShortProductLink = visitorPage(
  () => import('./pages/public/products/ShortProductLink'),
  'ShortProductLink'
);
const InstanceHomePage = visitorPage(
  () => import('./pages/public/instance/InstanceHomePage'),
  'InstanceHomePage'
);
const CurrentBazaarRedirect = visitorPage(
  () => import('./pages/public/instance/InstanceHomePage'),
  'CurrentBazaarRedirect'
);
const PublicEventLanding = visitorPage(
  () => import('./pages/public/events/PublicEventPage'),
  'PublicEventLanding',
  /^\/public-events\/[^/]+$/
);
const PublicEventProductsPage = visitorPage(
  () => import('./pages/public/events/PublicEventProductsPage'),
  'PublicEventProductsPage',
  /^\/public-events\/[^/]+\/products$/
);
const ContactPage = visitorPage(() => import('./pages/public/contact/ContactPage'), 'ContactPage');
const LegalPage = visitorPage(() => import('./pages/public/legal/LegalPage'), 'LegalPage');
const UnsubscribePage = visitorPage(
  () => import('./pages/public/notifications/UnsubscribePage'),
  'UnsubscribePage'
);
const AdminGuard = lazyPage(
  () => import('./pages/administrator/components/AdminShared'),
  'AdminGuard'
);
// Pages behind the sign-in: own chunks, so the public pages load faster
const MyProductsPage = lazyPage(
  () => import('./pages/seller/products/MyProductsPage'),
  'MyProductsPage'
);
const TakeAlongPage = lazyPage(
  () => import('./pages/seller/products/TakeAlongPage'),
  'TakeAlongPage'
);
const MyBazaarsPage = lazyPage(
  () => import('./pages/seller/bazaars/MyBazaarsPage'),
  'MyBazaarsPage'
);
const LeftoversPage = lazyPage(
  () => import('./pages/seller/leftovers/LeftoversPage'),
  'LeftoversPage'
);
// Its texts load with those of the signed-in pages, to keep the bazaar page small
const PickupPassPage = lazyPage(
  () => import('./pages/public/pickup/PickupPassPage'),
  'PickupPassPage'
);
const AllBazaarsPage = lazyPage(() => import('./pages/dashboard/DashboardPage'), 'AllBazaarsPage');
const MyReservationsPage = lazyPage(
  () => import('./pages/account/MyReservationsPage'),
  'MyReservationsPage'
);
const MyReservationPage = lazyPage(
  () => import('./pages/account/MyReservationsPage'),
  'MyReservationPage'
);
const ReservationPage = lazyPage(() => import('./pages/ReservationPage'), 'ReservationPage');
const PurchaseProofPage = lazyPage(() => import('./pages/PurchaseProofPage'), 'PurchaseProofPage');
const MessagePage = lazyPage(() => import('./pages/messages/MessagePage'), 'MessagePage');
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
const NotFoundPage = visitorPage(
  () => import('./pages/public/notFound/NotFoundPage'),
  'NotFoundPage'
);
const BazaarSearchPage = visitorPage(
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
const SlotsPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/SlotsPage'),
  'SlotsPage'
);
const ReservationsPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/ReservationsPage'),
  'ReservationsPage'
);
const VolunteerPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/VolunteerPage'),
  'VolunteerPage'
);
const ApplicationsPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/ApplicationsPage'),
  'ApplicationsPage'
);
const RegularSellersPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/RegularSellersPage'),
  'RegularSellersPage'
);
const SellerIntakePage = lazyPage(
  () => import('./pages/organizer/events/dashboard/seller/SellerIntakePage'),
  'SellerIntakePage'
);
const SellerSettlePage = lazyPage(
  () => import('./pages/organizer/events/dashboard/seller/SellerSettlePage'),
  'SellerSettlePage'
);
const IntakePage = lazyPage(
  () => import('./pages/organizer/events/dashboard/IntakePage'),
  'IntakePage'
);
const SettlePage = lazyPage(
  () => import('./pages/organizer/events/dashboard/SettlePage'),
  'SettlePage'
);
const LivePage = lazyPage(() => import('./pages/organizer/events/dashboard/LivePage'), 'LivePage');
const SellerPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/seller/SellerPage'),
  'SellerPage'
);
const TransfersPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/TransfersPage'),
  'TransfersPage'
);
const SellerManagementPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/SellerManagementPage'),
  'SellerManagementPage'
);
const SetupPlanPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/SetupPlanPage'),
  'SetupPlanPage'
);
const ProductManagementPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/ProductManagementPage'),
  'ProductManagementPage'
);
const ReceiptsPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/ReceiptsPage'),
  'ReceiptsPage'
);
const CashReconciliationPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CashReconciliationPage'),
  'CashReconciliationPage'
);
const CheckoutPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CheckoutPage'),
  'CheckoutPage'
);
const CheckoutTrainingPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CheckoutTrainingPage'),
  'CheckoutTrainingPage'
);
const FullscreenCheckoutPage = lazyPage(
  () => import('./pages/organizer/events/dashboard/CheckoutPage'),
  'FullscreenCheckoutPage'
);

const LazyOnboardingOverlay = lazyPart(
  () => import('./components/onboarding/OnboardingOverlay'),
  'OnboardingOverlay'
);

/** The tour's code loads when someone starts it. */
function OnboardingOverlay() {
  const { isActive } = useOnboarding();
  return isActive ? <LazyOnboardingOverlay /> : null;
}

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
    // A link to a section lands on it, not at the top.
    if (location.hash) return scrollToHash(location.hash);
    // Only what a part of the page shows was noted in the address, e.g. the map moved
    if ((location.state as { keepScroll?: boolean } | null)?.keepScroll) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the state comes with the address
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

/**
 * `/` for visitors. The landing page is the marketing site's (apps/site); an instance without
 * one (self-hosted, demo, review app) shows its own start page.
 */
function visitorStart() {
  if (Capacitor.isNativePlatform()) return <AppWelcome />;
  return runtimeConfig.marketingUrl ? <ToMarketingSite /> : <InstanceHomePage />;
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

/** Shows the language of the address, e.g. English on /en/contact. */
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
                      <Suspense fallback={<PageSkeleton />}>
                        <Routes>
                          <Route path="/proof" element={<PurchaseProofPage />} />
                          <Route path="/reservation" element={<ReservationPage />} />
                          <Route path="/login" element={<LoginRoute />} />
                          <Route path="/" element={<HomePage landing={visitorStart()} />} />
                          {Capacitor.isNativePlatform() && (
                            <Route path={WELCOME_PATH} element={<AppWelcome />} />
                          )}
                          <Route path="/register" element={<RegisterPage />} />
                          {/* The start buttons of the marketing pages; lib/startTargets.ts */}
                          <Route
                            path="/start/organizer"
                            element={<StartRedirect role="organizer" />}
                          />
                          <Route path="/start/app" element={<StartRedirect role="app" />} />
                          <Route path="/start/seller" element={<StartRedirect role="seller" />} />
                          {/* Old address: the login opens its "forgot password" form */}
                          <Route
                            path="/password-reset-request"
                            element={<Navigate to="/login?mode=reset" replace />}
                          />
                          <Route path="/invite/:token" element={<InvitePage />} />
                          <Route path="/slot" element={<SlotBookingPage />} />
                          <Route path="/public-events/:eventId/entry" element={<EntryPage />} />
                          <Route path="/volunteer/:token" element={<VolunteerLinkPage />} />
                          <Route path="/volunteer/confirm" element={<VolunteerConfirmPage />} />
                          <Route path="/pickup" element={<PickupPassPage />} />
                          <Route path="/contact" element={<ContactPage />} />
                          <Route path="/privacy" element={<LegalPage slug="privacy" />} />
                          <Route path="/terms" element={<LegalPage slug="terms" />} />
                          <Route path="/imprint" element={<LegalPage slug="imprint" />} />
                          <Route
                            path="/benachrichtigungen/abbestellen"
                            element={<UnsubscribePage />}
                          />
                          {/* The start and the contact page in the other languages: /en, /en/contact */}
                          {PREFIXED_LOCALES.flatMap((locale) => [
                            <Route
                              key={locale}
                              path={localizedPath('/', locale)}
                              element={<HomePage landing={visitorStart()} />}
                            />,
                            <Route
                              key={`${locale}/contact`}
                              path={localizedPath('/contact', locale)}
                              element={<ContactPage />}
                            />,
                          ])}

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
                                {isSingleInstance ? (
                                  <CurrentBazaarRedirect />
                                ) : (
                                  <SearchEventsPage />
                                )}
                              </VisitorsToLandingEvents>
                            }
                          />
                          <Route element={<PrivateMainAppContent />}>
                            <Route path="/my-products" element={<MyProductsPage />} />
                            <Route path="/my-products/take-along" element={<TakeAlongPage />} />
                            <Route path="/my-products/leftovers" element={<LeftoversPage />} />
                            <Route path="/my-bazaars" element={<MyBazaarsPage />} />
                            <Route path="/my-bazaars/:eventId" element={<MyBazaarsPage />} />
                            <Route path="/my-sales" element={<MySalesPage />} />
                            <Route path="/my-reservations" element={<MyReservationsPage />} />
                            <Route
                              path="/my-reservations/:reservationId"
                              element={<MyReservationPage />}
                            />
                            <Route path="/messages/:messageId" element={<MessagePage />} />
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
                              path="/events/view/:eventId/volunteers"
                              element={<VolunteerPage />}
                            />
                            <Route path="/events/view/:eventId/slots" element={<SlotsPage />} />
                            <Route
                              path="/events/view/:eventId/applications"
                              element={<ApplicationsPage />}
                            />
                            <Route
                              path="/events/view/:eventId/reservations"
                              element={<ReservationsPage />}
                            />
                            <Route
                              path="/events/view/:eventId/regulars"
                              element={<RegularSellersPage />}
                            />
                            <Route
                              path="/events/view/:eventId/sellers"
                              element={<SellerManagementPage />}
                            />
                            <Route
                              path="/events/view/:eventId/sellers/:sellerId"
                              element={<SellerPage />}
                            />
                            <Route path="/events/view/:eventId/intake" element={<IntakePage />} />
                            <Route
                              path="/events/view/:eventId/intake/:sellerId"
                              element={<SellerIntakePage />}
                            />
                            <Route path="/events/view/:eventId/settle" element={<SettlePage />} />
                            <Route
                              path="/events/view/:eventId/settle/:sellerId"
                              element={<SellerSettlePage />}
                            />
                            <Route path="/events/view/:eventId/live" element={<LivePage />} />
                            <Route
                              path="/events/view/:eventId/products"
                              element={<ProductManagementPage />}
                            />
                            <Route
                              path="/events/view/:eventId/products/setup"
                              element={<SetupPlanPage />}
                            />
                            <Route
                              path="/events/view/:eventId/checkout"
                              element={<CheckoutPage />}
                            />
                            <Route
                              path="/events/view/:eventId/checkout/fullscreen"
                              element={<FullscreenCheckoutPage />}
                            />
                            <Route
                              path="/events/view/:eventId/checkout/training"
                              element={<CheckoutTrainingPage />}
                            />
                            <Route
                              path="/events/view/:eventId/cash"
                              element={<CashReconciliationPage />}
                            />
                            <Route
                              path="/events/view/:eventId/receipts"
                              element={<ReceiptsPage />}
                            />
                            <Route
                              path="/events/view/:eventId/transfers"
                              element={<TransfersPage />}
                            />
                            <Route path="/events/view/:eventId/promo" element={<PromoPage />} />
                            <Route
                              path="/events/view/:eventId/settings"
                              element={<SettingsPage />}
                            />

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
                      </Suspense>
                    </AppMarketingProvider>
                  </RouteErrorBoundary>
                </ResponsiveSidebar>
                <OnboardingOverlay />
                <DemoTools />
              </SidebarProvider>
            </OnboardingProvider>
          </NavigationHistoryProvider>
        </UserRoleProvider>
      </Router>
    </ThemeProvider>
  );
}

/** Signed-in users see the page; visitors the public search or the list on the start page. */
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
    // Replaced: the browser's "back" would otherwise lead into this redirect again and again
    return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  }

  if (isBlocked) {
    return <Navigate to="/login?error=1" replace />;
  }

  return <Suspense fallback={<PageSkeleton />}>{children}</Suspense>;
}

export default App;
