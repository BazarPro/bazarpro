import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id } from '../../lib/api/types';
import { EventRegistrationDialog } from './EventRegistrationDialog';

/** Answers of the queries by function name */
const answers = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('../../lib/api/react', async () => {
  const { getFunctionName } = await import('../../lib/api/functions');
  return {
    useQuery: (fn: unknown, args: unknown) =>
      args === 'skip' ? undefined : answers.current[getFunctionName(fn)],
    useQueryResult: (fn: unknown) => ({
      value: answers.current[getFunctionName(fn)],
      loading: false,
    }),
    useMutation: () => vi.fn(),
  };
});

const eventId = '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e' as Id<'events'>;

function renderDialog(
  features: Record<string, unknown>,
  invitation?: string,
  places: { vendorLimit?: number; sellerCount?: number; regionMapImage?: Id<'_storage'> } = {},
  invitedAsHelper?: boolean
) {
  render(
    <EventRegistrationDialog
      open
      onOpenChange={() => {}}
      eventId={eventId}
      eventTitle="Kinderbasar"
      hasAccessCode={false}
      invitation={invitation}
      invitedAsHelper={invitedAsHelper}
      conditions={{
        commission: 10,
        features,
        startDate: Date.now() + 86_400_000,
        endDate: Date.now() + 2 * 86_400_000,
        ...places,
      }}
      onSuccess={() => {}}
    />
  );
}

describe('EventRegistrationDialog', () => {
  beforeEach(() => {
    answers.current = {
      'users.viewer': { _id: 'u1' },
      'users.getMissinfProfileData': [],
      'eventExclusions.getMine': null,
    };
  });

  it('says that the registration is closed instead of offering to join', () => {
    renderDialog({ registrationOpen: false });
    expect(screen.getByText('Anmeldung geschlossen')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
  });

  it('offers to confirm only once it is known that the profile is complete', () => {
    answers.current['users.getMissinfProfileData'] = undefined;
    renderDialog({});
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('names the time the registration opens', () => {
    // Before the bazaar starts: from then on nobody registers items, so it would never open
    const opensAt = Date.now() + 3_600_000;
    renderDialog({ registrationStartsAt: opensAt });
    expect(screen.getByText(/^Anmeldung ab /)).toBeVisible();
  });

  it('lets invited people join although the registration is closed', () => {
    renderDialog({ registrationOpen: false }, 'token');
    expect(screen.queryByText('Anmeldung geschlossen')).toBeNull();
    expect(screen.getByRole('button', { name: 'Anmelden bestätigen' })).toBeEnabled();
  });

  it('keeps sellers from elsewhere out of a bazaar for its region (#304)', () => {
    answers.current['users.viewer'] = { _id: 'u1', zipCode: '10115', country: 'DE' };
    renderDialog({ allowedPostalCodes: { DE: ['89', '7322'] } });
    expect(
      screen.getByText(
        'Dieser Basar ist nur für Verkäufer aus seiner Region: Postleitzahl 89…, 7322… (Deutschland).'
      )
    ).toBeVisible();
    expect(screen.getByText('Laut deinem Profil kommst du aus 10115 (Deutschland).')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
  });

  it('shows sellers from elsewhere the map of the region instead of its codes (#304)', () => {
    answers.current['users.viewer'] = { _id: 'u1', zipCode: '10115', country: 'DE' };
    answers.current['products.getImageUrls'] = ['/api/files/map'];
    renderDialog({ allowedPostalCodes: { DE: ['89', '7322'] } }, undefined, {
      regionMapImage: 'map' as Id<'_storage'>,
    });
    expect(
      screen.getByText('Dieser Basar ist nur für Verkäufer aus seiner Region, siehe Karte.')
    ).toBeVisible();
    expect(screen.getByRole('img', { name: 'Karte der Region des Basars' })).toHaveAttribute(
      'src',
      '/api/files/map'
    );
    expect(screen.queryByText(/7322/)).toBeNull();
  });

  it('lets sellers from the region and invited people in (#304)', () => {
    answers.current['users.viewer'] = { _id: 'u1', zipCode: '89073', country: 'DE' };
    renderDialog({ allowedPostalCodes: { DE: ['89'] } });
    // Once, among the conditions, and a warning that the code stays and is checked
    expect(screen.getAllByText(/PLZ 89…/)).toHaveLength(1);
    expect(screen.getByText('Deine Postleitzahl 89073 gilt')).toBeVisible();
    expect(screen.getByText(/bis zum Ende des Basars nicht mehr ändern/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Anmelden bestätigen' })).toBeEnabled();
  });

  it('tells excluded sellers why they cannot join, also with an invitation', () => {
    answers.current['eventExclusions.getMine'] = { excludedAt: 1, reason: 'Nicht abgeholt' };
    renderDialog({}, 'token');
    expect(
      screen.getByText('Der Veranstalter hat dich von diesem Basar ausgeschlossen.')
    ).toBeVisible();
    expect(screen.getByText('Begründung: Nicht abgeholt')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
  });

  it('shows until when and how many places are left before joining', () => {
    renderDialog({ registrationEndsAt: Date.now() + 86_400_000 }, undefined, {
      vendorLimit: 50,
      sellerCount: 38,
    });
    expect(screen.getByText(/^Anmeldung bis /)).toBeVisible();
    expect(screen.getByText('Noch 12 von 50 Plätzen frei')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Anmelden bestätigen' })).toBeEnabled();
  });

  it('says when all places are taken also to people invited as sellers', () => {
    renderDialog({ registrationOpen: false }, 'token', { vendorLimit: 50, sellerCount: 50 });
    expect(screen.getByText('Alle Plätze belegt')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
  });

  it('lets invited helpers join although all places are taken', () => {
    renderDialog({}, 'token', { vendorLimit: 50, sellerCount: 50 }, true);
    expect(screen.queryByText('Alle Plätze belegt')).toBeNull();
    expect(screen.getByRole('button', { name: 'Anmelden bestätigen' })).toBeEnabled();
  });

  it('lets the team join while the registration is closed and full', () => {
    answers.current['eventRoles.getMyRolesForEvent'] = ['coorganizer'];
    renderDialog({ registrationOpen: false }, undefined, { vendorLimit: 50, sellerCount: 50 });
    expect(screen.queryByText('Anmeldung geschlossen')).toBeNull();
    expect(screen.getByRole('button', { name: 'Anmelden bestätigen' })).toBeEnabled();
  });

  it('says when all places are taken instead of offering to join', () => {
    renderDialog({}, undefined, { vendorLimit: 50, sellerCount: 50 });
    expect(screen.getByText('Alle Plätze belegt')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
  });

  it('says before applying that this is no place yet (#419)', () => {
    answers.current['eventApplications.getMine'] = { invited: false };
    renderDialog({ applications: true });
    expect(screen.getByText('Damit hast du noch keinen Platz')).toBeVisible();
    expect(screen.getByLabelText('Nachricht an das Team (freiwillig)')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Bewerbung senden' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Anmelden bestätigen' })).toBeNull();
  });

  it('counts the characters of the message once it gets long (#486)', () => {
    answers.current['eventApplications.getMine'] = { invited: false };
    renderDialog({ applications: true });
    const field = screen.getByLabelText('Nachricht an das Team (freiwillig)');
    fireEvent.change(field, { target: { value: 'a'.repeat(700) } });
    expect(screen.queryByText(/von 1000 Zeichen/)).toBeNull();
    fireEvent.change(field, { target: { value: 'a'.repeat(1000) } });
    expect(screen.getByText('1000 von 1000 Zeichen')).toBeVisible();
  });

  it('lets people the organizer invited join without applying', () => {
    answers.current['eventApplications.getMine'] = { invited: true };
    renderDialog({ applications: true });
    expect(screen.queryByText('Damit hast du noch keinen Platz')).toBeNull();
    expect(screen.getByRole('button', { name: 'Anmelden bestätigen' })).toBeEnabled();
  });

  it('does not offer to apply twice', () => {
    answers.current['eventApplications.getMine'] = { status: 'waiting', invited: false };
    renderDialog({ applications: true });
    expect(screen.getByText('Du stehst auf der Warteliste')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Bewerbung senden' })).toBeNull();
  });
});
