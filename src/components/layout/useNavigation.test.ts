import { Home } from 'lucide-react';
import { expect, it } from 'vitest';
import i18n from '../../i18n';
import { isActivePage } from './useNavigation';

it('marks the overview under both of its addresses in the admin role', () => {
  const overview = { icon: Home, label: 'Übersicht', page: '/', alsoActiveOn: ['/admin'] };
  const reports = { icon: Home, label: 'Meldungen', page: '/admin/reports' };
  const all = [overview, reports];
  const active = (page: string) => all.filter((item) => isActivePage(item, page, all));
  expect(active('/')).toEqual([overview]);
  expect(active('/admin')).toEqual([overview]);
  expect(active('/admin/reports')).toEqual([reports]);
});

it('counts one thing in the singular', () => {
  const text = (count: number) => i18n.t('menu.badge.approvals', { ns: 'common', count });
  expect(text(1)).toBe('1 Basar wartet auf Freigabe');
  expect(text(2)).toBe('2 Basare warten auf Freigabe');
});
