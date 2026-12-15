import { api } from '@app/lib/api/functions';
import { publicMutation } from '@app/lib/api/publicApi';
import { ContactContent, type ContactMessage } from '@app/pages/public/company/ContactContent';
import type { Locale } from '@app/shared/constants';
import { API_URL } from '../lib/config';
import { IslandRoot } from './IslandRoot';

/** Error texts of the backend's answers ("errors") besides the form's own */
export const NAMESPACES = ['common', 'company', 'errors'] as const;

const send = (message: ContactMessage) =>
  publicMutation(API_URL, api.messages.sendMessage, message);

/** The contact form of the app, sending to the app's backend. */
export default function Contact({ locale }: { locale: Locale }) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <ContactContent send={send} />
    </IslandRoot>
  );
}
