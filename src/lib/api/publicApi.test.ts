import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './apiError';
import { api } from './functions';
import { publicMutation, publicQuery } from './publicApi';

afterEach(() => vi.unstubAllGlobals());

function answer(status: number, body: unknown) {
  const fetch = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('publicApi', () => {
  it('asks a query by its name, without cookies, and returns the value', async () => {
    const fetch = answer(200, { value: [{ _id: 'e1' }] });
    const events = await publicQuery('https://app.test/', api.events.get, { includePast: true });
    expect(events).toEqual([{ _id: 'e1' }]);
    expect(fetch).toHaveBeenCalledWith(
      'https://app.test/api/query/events.get',
      expect.objectContaining({
        method: 'POST',
        credentials: 'omit',
        body: JSON.stringify({ includePast: true }),
      })
    );
  });

  it('sends a mutation and names a refusal as the app does', async () => {
    const fetch = answer(400, { code: 'contact.invalidEmail', message: 'Ungültig', params: {} });
    const sending = publicMutation('https://app.test', api.messages.sendMessage, {
      name: 'Erika',
      email: 'a@b',
      message: 'Hallo',
      acceptedPrivacyPolicy: true,
    });
    await expect(sending).rejects.toBeInstanceOf(ApiError);
    await expect(sending).rejects.toMatchObject({ status: 400 });
    expect(fetch.mock.calls[0][0]).toBe('https://app.test/api/mutation/messages.sendMessage');
  });
});
