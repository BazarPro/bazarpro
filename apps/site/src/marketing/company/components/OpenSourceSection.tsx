import { leadText, sectionTitle } from '@app/components/marketing/headings';
import { BookOpen, Github, Server } from 'lucide-react';
import { Button } from '@app/components/ui/button';
import { blueButton } from '../../../lib/siteButton';
import { docsUrl, GITHUB_URL, selfHostUrl } from '@app/lib/links';
import { useTranslation } from 'react-i18next';

/** Open-source band shared by the features, pricing and about pages. */
export function OpenSourceSection() {
  const { t, i18n } = useTranslation('company');
  return (
    <section className="py-14 sm:py-20">
      <div className="container mx-auto px-4">
        <div className="mx-auto grid max-w-5xl items-center gap-6 lg:gap-10 lg:grid-cols-[1.2fr_1fr]">
          <div className="space-y-4">
            <p className="text-sm font-semibold uppercase tracking-wider text-primary">
              {t('openSource.eyebrow')}
            </p>
            <h2 className={sectionTitle}>{t('openSource.title')}</h2>
            <p className={leadText}>{t('openSource.text')}</p>
          </div>
          <div className="flex flex-col gap-3">
            <Button asChild size="lg" className={`h-12 justify-start text-base ${blueButton}`}>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
                <Github className="mr-3 h-5 w-5" />
                {t('githubCode')}
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 justify-start text-base">
              <a
                href={selfHostUrl(i18n.resolvedLanguage)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Server className="mr-3 h-5 w-5" />
                {t('openSource.selfHostGuide')}
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 justify-start text-base">
              <a href={docsUrl(i18n.resolvedLanguage)} target="_blank" rel="noopener noreferrer">
                <BookOpen className="mr-3 h-5 w-5" />
                {t('openSource.docs')}
              </a>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
