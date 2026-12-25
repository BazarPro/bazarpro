import { Notice } from '../../../../components/ui/notice';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuthActions } from '../../../../lib/api/react';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { toast } from 'sonner';
import { Mail, ShieldCheck, ArrowRight } from 'lucide-react';
import { PasswordInput } from '../../../../components/auth/PasswordInput';
import { MIN_PASSWORD_LENGTH } from '../../../../shared/constants';
import { apiErrorCode } from '../../../../lib/errors';
import { useTranslation } from 'react-i18next';
import { AccountBanned } from './AccountBanned';
import { CodeInput } from './CodeInput';

export function ForgotPasswordForm() {
  const { t } = useTranslation('auth');
  const { signIn } = useAuthActions();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<ReactNode>('');
  const [info, setInfo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRequested, setIsRequested] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resetCode = params.get('resetCode');
    const emailFromLink = params.get('email');
    if (emailFromLink) {
      setEmail(emailFromLink);
    }
    if (resetCode) {
      setCode(resetCode);
      setIsRequested(true);
      setInfo(t('reset.linkDetected'));
    }
  }, [t]);

  const isPasswordValid = newPassword.length >= MIN_PASSWORD_LENGTH;

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email) {
      setError(t('reset.enterEmail'));
      return;
    }

    setIsSubmitting(true);
    signIn('password', {
      email,
      flow: 'reset',
      redirectTo: '/login?mode=reset',
    })
      .then(() => {
        setIsRequested(true);
        setInfo(t('reset.requested'));
        toast.success(t('reset.requestedToast'));
      })
      // Whether the account is banned or deleted only shows once the code was right
      .catch(() => setError(t('reset.requestFailed')))
      .finally(() => setIsSubmitting(false));
  };

  const submitNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email || !code || !newPassword) {
      setError(t('reset.fillAll'));
      return;
    }
    if (!isPasswordValid) {
      setError(t('reset.notValid'));
      return;
    }

    setIsSubmitting(true);
    signIn('password', {
      email,
      code,
      newPassword,
      flow: 'reset-verification',
    })
      .then(() => {
        toast.success(t('reset.done'));
      })
      .catch((err) => {
        const code = apiErrorCode(err);
        if (code === 'INVALID_CODE' || code === 'INVALID_PASSWORD') {
          setError(t('reset.codeInvalid'));
          return;
        }
        if (code === 'ACCOUNT_DELETED') {
          setError(t('register.deletedOrBanned'));
          return;
        }
        setError(code === 'ACCOUNT_BANNED' ? <AccountBanned /> : t('reset.failed'));
      })
      .finally(() => setIsSubmitting(false));
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Set like the login form: heading on the left, no icon above it */}
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {isRequested ? t('reset.titleSet') : t('reset.titleRequest')}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isRequested ? t('reset.subtitleSet', { email }) : t('reset.subtitleRequest')}
        </p>
      </div>

      {error && (
        <Notice variant="destructive" className="animate-in zoom-in-95 duration-300">
          {error}
        </Notice>
      )}

      {info && (
        <Notice role="status" className="animate-in zoom-in-95 duration-300">
          {info}
        </Notice>
      )}

      {!isRequested ? (
        <form onSubmit={requestReset} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="resetEmail">{t('email')}</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                id="resetEmail"
                type="email"
                className="pl-10"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('emailPlaceholder')}
                required
                autoFocus
              />
            </div>
          </div>
          <Button
            loading={isSubmitting}
            type="submit"
            className="w-full group"
            disabled={isSubmitting || !email}
          >
            <Mail className="mr-2 h-4 w-4" />
            {t('reset.requestCode')}
            {!isSubmitting && (
              <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
            )}
          </Button>
        </form>
      ) : (
        <form onSubmit={submitNewPassword} className="space-y-6">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="resetCode">{t('verify.code')}</Label>
              <CodeInput
                id="resetCode"
                value={code}
                onChange={setCode}
                placeholder={t('verify.codePlaceholder')}
                aria-describedby="reset-code-hint"
                autoFocus
              />
              <p id="reset-code-hint" className="text-xs text-muted-foreground">
                {t('verify.codeHint')}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="newPassword">{t('reset.newPassword')}</Label>
              <PasswordInput
                id="newPassword"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                aria-describedby="new-password-hint"
                required
              />
              <p
                id="new-password-hint"
                className={`text-xs ${newPassword && !isPasswordValid ? 'text-destructive  font-medium' : 'text-muted-foreground'}`}
              >
                {t('register.passwordHint')}
              </p>
            </div>
          </div>

          <Button
            loading={isSubmitting}
            type="submit"
            className="w-full group"
            disabled={isSubmitting || !isPasswordValid}
          >
            <ShieldCheck className="mr-2 h-4 w-4" />
            {t('reset.save')}
          </Button>
        </form>
      )}
    </div>
  );
}
