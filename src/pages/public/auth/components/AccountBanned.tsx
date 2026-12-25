import { Trans } from 'react-i18next';

/** Why signing in or resetting the password does not work for a banned account. */
export function AccountBanned() {
  return (
    <Trans
      i18nKey="errors.banned"
      ns="auth"
      components={{
        support: <a href="mailto:support@bazarpro.de" className="underline hover:text-primary" />,
      }}
    />
  );
}
