import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { getFunctionName } from '../../lib/api/functions';
import type { FunctionReference } from '../../lib/api/types';
import { AdminUsersPage } from './AdminUsersPage';

const state = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock('../../lib/api/react', () => ({
  useQuery: (ref: FunctionReference<'query'>, args: unknown) =>
    args === 'skip' ? undefined : state.answers[getFunctionName(ref)],
  useMutation: () => vi.fn(),
}));

const CREATED = new Date('2026-12-01T10:00:00').getTime();
const user = (name: string, rest: object = {}) => ({
  _id: name,
  _creationTime: CREATED,
  name,
  status: 'active',
  isWalkIn: false,
  ...rest,
});
const summaryOf = (rest: object) => ({
  _id: 'Erika',
  name: 'Erika',
  status: 'active',
  createdAt: CREATED,
  isWalkIn: false,
  productCount: 2,
  hiddenProductCount: 0,
  questionCount: 0,
  sellerEventCount: 1,
  reportCount: 0,
  banHidProducts: 0,
  banHidQuestions: 0,
  events: [],
  history: [],
  ...rest,
});

const show = (url = '/admin/users') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <AdminUsersPage />
    </MemoryRouter>
  );
const names = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).queryByRole('button')?.textContent);
const search = (text: string) =>
  fireEvent.change(screen.getByLabelText('Nutzer suchen'), { target: { value: text } });

beforeEach(() => {
  state.answers = {
    'users.listUsersForAdmin': [
      user('Anna', { systemRole: 'admin' }),
      user('Bernd', { status: 'banned' }),
      user('Erika', { isWalkIn: true, eventTitle: 'Kinderbasar Ulm' }),
    ],
    'users.viewer': { _id: 'Anna' },
  };
});

describe('sellers without an account', () => {
  it('are no users: only their own filter has them, with the bazaar', () => {
    show();
    expect(names()).toEqual(['Anna', 'Bernd']);
    for (const [tab, shown] of [
      ['Aktiv', ['Anna']],
      ['Gesperrt', ['Bernd']],
      ['Admins', ['Anna']],
      ['Ohne Konto', ['Erika']],
    ] as const) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      expect(names()).toEqual(shown);
    }
    expect(screen.getByRole('cell', { name: 'Kinderbasar Ulm' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Letzter Login' })).toBeNull();
  });

  it('are still found by a search, for requests to be deleted', () => {
    show();
    search('erika');
    expect(screen.getByText('Dazu passt 1 Verkäufer ohne Konto.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ansehen' }));
    expect(names()).toEqual(['Erika']);
    expect(screen.queryByText('Dazu passt 1 Verkäufer ohne Konto.')).toBeNull();
  });

  it('can be deleted, but not banned', () => {
    state.answers['moderation.getUserSummary'] = summaryOf({
      isWalkIn: true,
      managedByEvent: { _id: 'e1', title: 'Kinderbasar Ulm', hidden: false },
    });
    show('/admin/users?user=Erika');
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Verkäufer ohne Konto')).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'Kinderbasar Ulm' })).toHaveAttribute(
      'href',
      '/events/view/e1'
    );
    expect(dialog.queryByText('Letzter Login')).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Konto sperren' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Endgültig löschen' })).toBeEnabled();
  });
});

it('still bans accounts', () => {
  state.answers['moderation.getUserSummary'] = summaryOf({});
  show('/admin/users?user=Erika');
  expect(screen.getByRole('button', { name: 'Konto sperren' })).toBeEnabled();
  expect(screen.getByText('Letzter Login', { selector: 'dt' })).toBeInTheDocument();
});
