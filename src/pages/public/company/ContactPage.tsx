import { Footer } from '../../../components/layout/Footer';
import { useMutation } from '../../../lib/api/react';
import { api } from '../../../lib/api/functions';
import { Seo } from '../../../components/seo/Seo';
import { useInstanceConfig } from '../../../hooks/useInstanceConfig';
import { useTranslation } from 'react-i18next';
import { CONTACT_CLASS, ContactContent } from './ContactContent';

export function ContactPage() {
  const sendMessage = useMutation(api.messages.sendMessage);
  const { t } = useTranslation('company');
  const { isSingle, brand, contactEmail } = useInstanceConfig();

  return (
    <div className={CONTACT_CLASS}>
      <Seo
        title={t('contact.seoTitle', { brand })}
        description={t('contact.seoDescription', { brand })}
        canonical="/contact"
      />
      <ContactContent
        send={sendMessage}
        instance={isSingle ? { brand, contactEmail } : undefined}
      />
      <Footer />
    </div>
  );
}
