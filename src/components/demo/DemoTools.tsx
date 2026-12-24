import { FlaskConical } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useFeatureFlags } from '../../hooks/useFeatureFlags';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import { lazyPart } from '../../lib/lazyPage';
import { Button } from '../ui/button';
import { toggleDemoTools, useDemoToolsOpen } from './demoToolsState';

const DemoToolsPanel = lazyPart(() => import('./DemoToolsPanel'), 'DemoToolsPanel');

/**
 * Only on demo and review instances whose server allows them (backend
 * modules::demo_tools); everywhere else not even the question is asked.
 */
function useDemoToolsAvailable(): boolean {
  const { isDemoMode } = useFeatureFlags();
  return useOptionalQuery(api.demoTools.isAvailable, isDemoMode ? {} : 'skip') === true;
}

/** The panel, and Ctrl+K or ⌘K for it on every page, also the full-screen cash desk. */
export function DemoTools() {
  const available = useDemoToolsAvailable();
  const open = useDemoToolsOpen();

  useEffect(() => {
    if (!available) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      if (!event.repeat) toggleDemoTools();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [available]);

  return available && open ? <DemoToolsPanel /> : null;
}

export function DemoToolsButton() {
  const { t } = useTranslation();
  const available = useDemoToolsAvailable();
  const open = useDemoToolsOpen();
  if (!available) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleDemoTools}
      aria-expanded={open}
      aria-label={t('header.demoTools')}
      title={t('header.demoToolsShortcut')}
      data-testid="demo-tools-button"
    >
      <FlaskConical className="h-5 w-5" />
    </Button>
  );
}
