import { MarketingTitle } from './components/MarketingHero';
import { CheckCircle2, Mail, MapPin, Phone } from 'lucide-react';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { MarketingLink } from '../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../components/marketing/marketingEnv';
import { Button } from '../../../components/ui/button';
import { Checkbox } from '../../../components/ui/checkbox';
import { Input } from '../../../components/ui/input';
import { Textarea } from '../../../components/ui/text-area';
import { getUserFacingErrorMessage } from '../../../lib/errors';

/** Wrapper of the page, also on the marketing site (apps/site) */
export const CONTACT_CLASS = 'min-h-screen flex flex-col';

export interface ContactMessage {
  name: string;
  email: string;
  message: string;
  acceptedPrivacyPolicy: boolean;
}

interface ContactContentProps {
  send: (message: ContactMessage) => Promise<unknown>;
  /** A self-hosted instance: its name and its own address from the admin settings */
  instance?: { brand: string; contactEmail?: string };
}

/**
 * The page without head and footer. The marketing site (apps/site) shows it as an island
 * that sends the message to the app's backend.
 */
export function ContactContent({ send, instance }: ContactContentProps) {
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    message: '',
  });
  const [acceptedPrivacyPolicy, setAcceptedPrivacyPolicy] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>();

  const { t } = useTranslation('company');
  const { app } = useMarketing();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptedPrivacyPolicy) return;

    setIsLoading(true);
    setError(undefined);
    try {
      await send({
        ...formData,
        acceptedPrivacyPolicy,
      });
      setIsSubmitted(true);
      setFormData({ name: '', email: '', message: '' });
      setAcceptedPrivacyPolicy(false);
    } catch (failure) {
      console.error('Error sending message:', failure);
      // Next to the button, so it stays until the next try
      setError(getUserFacingErrorMessage(failure));
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { id, value } = e.target;
    setFormData((prev) => ({ ...prev, [id]: value }));
  };

  return (
    <main className="flex-grow">
      <section className="marketing-intro relative overflow-hidden py-11 sm:py-16">
        <div className="container mx-auto px-4">
          <div className="max-w-5xl mx-auto">
            <div className="mb-9 text-center">
              <MarketingTitle
                eyebrow={t('contact.subtitle')}
                title={<span className="marketing-highlight">{t('contact.title')}</span>}
              />
            </div>

            <div className="grid md:grid-cols-2 bg-card border rounded-[2rem] overflow-hidden shadow-lg shadow-primary/5">
              <div className="p-6 sm:p-10 bg-primary text-primary-foreground dark:bg-brand-panel dark:text-white">
                <Mail
                  aria-hidden="true"
                  className="mb-6 size-12 -rotate-6 rounded-2xl bg-white/15 p-3"
                />
                <p className="mb-8 text-xl font-semibold leading-relaxed">
                  {instance
                    ? t('contact.introSingle', { brand: instance.brand })
                    : t('contact.intro')}
                </p>

                {/* A self-hosted instance shows its own address from the admin settings */}
                {instance ? (
                  instance.contactEmail && (
                    <div className="flex items-center gap-4">
                      <Mail className="h-6 w-6" />
                      <a href={`mailto:${instance.contactEmail}`} className="underline">
                        {instance.contactEmail}
                      </a>
                    </div>
                  )
                ) : (
                  <div className="space-y-6">
                    <div className="flex items-center gap-4">
                      <Mail className="h-6 w-6" />
                      <span>kontakt@bazarpro.de</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <Phone className="h-6 w-6" />
                      <span>+49 (0) 7141 9132745</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <MapPin className="h-6 w-6" />
                      <span>
                        Ivo Zeitz
                        <br />
                        Syrlinstraße 8
                        <br />
                        89073 Ulm
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-6 sm:p-10 flex flex-col justify-center">
                {isSubmitted ? (
                  <div className="text-center space-y-4 animate-in fade-in zoom-in duration-300">
                    <div className="flex justify-center">
                      <CheckCircle2 className="h-16 w-16 text-success-soft-foreground" />
                    </div>
                    <h2 className="text-2xl font-bold">{t('contact.thanks')}</h2>
                    <p className="text-muted-foreground">{t('contact.sent')}</p>
                    <Button variant="outline" onClick={() => setIsSubmitted(false)}>
                      {t('contact.another')}
                    </Button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-6">
                    <div>
                      <label htmlFor="name" className="block text-sm font-medium mb-2">
                        {t('contact.name')}
                      </label>
                      <Input
                        id="name"
                        placeholder={t('contact.namePlaceholder')}
                        required
                        maxLength={200}
                        value={formData.name}
                        onChange={handleInputChange}
                      />
                    </div>
                    <div>
                      <label htmlFor="email" className="block text-sm font-medium mb-2">
                        {t('contact.email')}
                      </label>
                      <Input
                        id="email"
                        type="email"
                        placeholder={t('contact.emailPlaceholder')}
                        required
                        maxLength={254}
                        value={formData.email}
                        onChange={handleInputChange}
                      />
                    </div>
                    <div>
                      <label htmlFor="message" className="block text-sm font-medium mb-2">
                        {t('contact.message')}
                      </label>
                      <Textarea
                        id="message"
                        placeholder={t('contact.messagePlaceholder')}
                        className="min-h-[150px]"
                        required
                        maxLength={5000}
                        value={formData.message}
                        onChange={handleInputChange}
                      />
                    </div>
                    <div className="flex items-start space-x-2">
                      <Checkbox
                        id="privacy"
                        checked={acceptedPrivacyPolicy}
                        onCheckedChange={(checked) => setAcceptedPrivacyPolicy(!!checked)}
                        required
                      />
                      <label
                        htmlFor="privacy"
                        className="text-sm leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                      >
                        <Trans
                          i18nKey="contact.privacy"
                          ns="company"
                          components={{
                            privacy: (
                              <MarketingLink
                                to={app('/privacy')}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline"
                              />
                            ),
                          }}
                        />
                      </label>
                    </div>
                    {error && (
                      <p role="alert" className="text-sm font-medium text-destructive">
                        {error}
                      </p>
                    )}
                    <Button
                      loading={isLoading}
                      type="submit"
                      className="w-full"
                      disabled={!acceptedPrivacyPolicy || isLoading}
                    >
                      {isLoading ? t('contact.sending') : t('contact.send')}
                    </Button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
