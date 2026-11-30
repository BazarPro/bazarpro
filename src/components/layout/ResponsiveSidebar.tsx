import { Sheet, SheetContent } from '../ui/sheet';
import { Sidebar as AppSidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { isFullscreenDesk } from '../../lib/fullscreenDesk';
import { useSidebar } from '../../context/SidebarContext';
import { useOnboarding } from '../../context/OnboardingContext';
import { useQuery } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import { useUserRole } from '../../context/UserRoleContext';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useCurrentEventId } from '../../hooks/useCurrentEvent';
import { selectEvent } from '../../lib/selectedEvent';
import { cn } from '../../lib/utils';
import { SEARCH_PAGE_ROUTES, splitLocalePrefix } from '../../shared/localizedRoutes';

interface ResponsiveSidebarProps {
  children: React.ReactNode;
}

/** The way a page comes in: a short fade from slightly below, none with reduced motion */
const PAGE_FADE =
  'animate-in fade-in-0 slide-in-from-bottom-2 duration-300 motion-reduce:animate-none';

const FULL_BLEED_PAGES = new Set([
  '/features',
  '/labels',
  '/bazaars',
  '/pricing',
  '/about',
  ...SEARCH_PAGE_ROUTES,
]);
const FOCUS_PAGES = new Set(['/events/new']);
const MARKETING_PAGES = [
  '/features',
  '/labels',
  '/bazaars',
  '/pricing',
  '/about',
  ...SEARCH_PAGE_ROUTES,
  '/contact',
  '/privacy',
  '/terms',
  '/imprint',
];

export function ResponsiveSidebar({ children }: ResponsiveSidebarProps) {
  const user = useQuery(api.users.viewer);
  const { role } = useUserRole();
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );

  const { mobileSidebarOpen, fixedSidebarOpen, setMobileSidebarOpen, setFixedSidebarOpen } =
    useSidebar();
  const { isActive, currentStep } = useOnboarding();
  const isOnboardingStepActive = isActive && !!currentStep;
  const isOnboardingSidebarStep = isActive && currentStep?.targetId?.startsWith('sidebar-');
  const shouldShowMobileSidebar = !isActive || currentStep?.showMobileSidebar !== false;

  // `/en/features` is the same page as `/features`
  const currentPage = splitLocalePrefix(useLocation().pathname).path;
  const { eventId, pageEventId } = useCurrentEventId();
  // Opening an event's page chooses it; organizers otherwise see their chosen or most
  // current event in the menu (src/lib/selectedEvent.ts)
  useEffect(() => {
    if (pageEventId) selectEvent(pageEventId);
  }, [pageEventId]);
  const eventTitle = useQuery(api.events.getEvent, eventId ? { id: eventId } : 'skip')?.title;

  // `/` is the landing page for visitors and the overview for signed-in users
  const isLandingPage = currentPage === '/' && !user;
  // Marketing and legal pages are full width, but the menu can still be opened from the header
  const isMarketingPage =
    isLandingPage || MARKETING_PAGES.some((path) => currentPage.startsWith(path));
  // Creating a bazaar is one task from start to end: nothing else on the screen
  const isFocusPage = FOCUS_PAGES.has(currentPage.replace(/\/+$/, ''));
  // The full-screen cash desk: nothing but the desk
  const isDesk = isFullscreenDesk(currentPage);
  // Item form: on phones its save bar is the only way on, no tab bar below it
  const isItemForm = /^\/products\/(new|edit\/[^/]+)\/?$/.test(currentPage);
  const showFixedSidebar = !isMarketingPage && !isFocusPage && !isDesk;
  const canOpenMobileSidebar = isDesktop ? true : shouldShowMobileSidebar;

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setFixedSidebarOpen(showFixedSidebar);
  }, [setFixedSidebarOpen, showFixedSidebar]);

  useEffect(() => {
    // Desktop sidebar must stay stable during onboarding.
    if (isDesktop) {
      return;
    }

    if (!isOnboardingStepActive) {
      if ((!canOpenMobileSidebar || !shouldShowMobileSidebar) && mobileSidebarOpen) {
        setMobileSidebarOpen(false);
      }
      return;
    }

    const shouldOpenMobileSidebar = canOpenMobileSidebar && shouldShowMobileSidebar;
    if (mobileSidebarOpen !== shouldOpenMobileSidebar) {
      setMobileSidebarOpen(shouldOpenMobileSidebar);
    }
  }, [
    canOpenMobileSidebar,
    isOnboardingStepActive,
    isDesktop,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    shouldShowMobileSidebar,
  ]);

  // Marketing pages bring their own full-width sections and backgrounds
  const isFullBleed = isLandingPage || FULL_BLEED_PAGES.has(currentPage.replace(/\/+$/, '') || '/');
  const mainClassName = cn(
    isFullBleed
      ? 'flex-1 min-w-0'
      : isDesk
        ? 'flex-1 min-w-0 bg-background'
        : 'flex-1 min-w-0 min-h-[calc(100svh-69px)] p-4 pb-12 md:p-6 md:pb-24 lg:p-8 bg-muted/30',
    // Room for the phone's tab bar, also for sticky buttons (StickyActionBar)
    user &&
      fixedSidebarOpen &&
      !isItemForm &&
      'max-lg:pb-24 max-lg:[--bottom-inset:calc(3.5rem+env(safe-area-inset-bottom))] max-lg:[--tab-bar-bulge:1.25rem]'
  );

  return user ? (
    <div className={isLandingPage ? '' : 'flex'}>
      {fixedSidebarOpen && (
        <aside className="hidden lg:block w-64 border-r h-[calc(100vh-69px)] sticky top-[69px] bg-background">
          <AppSidebar
            currentRole={role}
            currentPage={currentPage}
            eventId={eventId}
            eventTitle={eventTitle}
            isAdmin={user.systemRole === 'admin'}
          />
        </aside>
      )}
      <Sheet
        open={canOpenMobileSidebar ? mobileSidebarOpen : false}
        onOpenChange={(open) => {
          if (!canOpenMobileSidebar) return;
          setMobileSidebarOpen(open);
        }}
      >
        <SheetContent
          side="left"
          className="p-0 w-64"
          onInteractOutside={isOnboardingSidebarStep ? (e) => e.preventDefault() : undefined}
        >
          <AppSidebar
            currentRole={role}
            currentPage={currentPage}
            eventId={eventId}
            eventTitle={eventTitle}
            isMobile={true}
            onClose={() => setMobileSidebarOpen(false)}
            isAdmin={user.systemRole === 'admin'}
          />
        </SheetContent>
      </Sheet>

      {/* Main Content */}

      <main className={mainClassName}>
        {/* Every page and every role fades in the same way; the key restarts it */}
        {/* Not at the full-screen desk: a sale must not wait for an animation */}
        <div key={`${currentPage}|${role}`} className={isDesk ? undefined : PAGE_FADE}>
          {children}
        </div>
      </main>
      {fixedSidebarOpen && !isItemForm && (
        <BottomNav
          role={role}
          isAdmin={user.systemRole === 'admin'}
          currentPage={currentPage}
          eventId={eventId}
        />
      )}
    </div>
  ) : (
    <main className={mainClassName}>
      <div key={currentPage} className={PAGE_FADE}>
        {children}
      </div>
    </main>
  );
}
