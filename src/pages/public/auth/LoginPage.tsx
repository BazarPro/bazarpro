import { Notice } from '../../../components/ui/notice';
import { useAuthActions, useAuthState } from '../../../lib/api/react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { Label } from '../../../components/ui/label';
import { Input } from '../../../components/ui/input';
import { Button } from '../../../components/ui/button';
import { useFeatureFlags } from '../../../hooks/useFeatureFlags';
import { useRedirectAfterLogin, OVERVIEW_PATH } from '../../../hooks/useRedirectAfterLogin';
import { useEffect } from 'react';
import { EmailVerificationForm } from './components/EmailVerificationForm';
import { ForgotPasswordForm } from './components/ForgotPasswordForm';
import { OAuthButtons } from './components/OAuthButtons';
import { DemoAccounts } from './components/DemoAccounts';
import { AuthPage } from './components/AuthPage';
import { useResendLimit } from './useResendLimit';
import { apiErrorCode } from '../../../lib/errors';
import { toast } from 'sonner';
import { safeRedirectPath } from '../../../lib/loginRedirect';
import { Trans, useTranslation } from 'react-i18next';
import { ServerSwitch } from '../../../native/ServerSwitch';
import { AuthFormSkeleton } from '../../../components/ui/loading';

export function LoginPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const location = useLocation();
  // Coming from the registration with an address that has an account
  const [email, setEmail] = useState(
    () => (location.state as { email?: string } | null)?.email ?? ''
  );
  const [password, setPassword] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [info, setInfo] = useState('');
  const [error, setError] = useState<string | React.ReactNode>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const { signIn } = useAuthActions();
  const [showReactivation, setShowReactivation] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();

  const { isLoading } = useAuthState();
  const {
    isLoginEnabled,
    isDemoMode,
    isRegistrationEnabled,
    isLoading: isFlagsLoading,
  } = useFeatureFlags();
  const redirectAfterLogin = useRedirectAfterLogin();
  const returnTo = safeRedirectPath(searchParams.get('redirect'));
  const {
    isBlocked: isResendBlocked,
    remainingSeconds: resendRemainingSeconds,
    countSent,
  } = useResendLimit();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const mode = params.get('mode');
    const hasResetCode = Boolean(params.get('resetCode'));
    if (mode === 'reset' || hasResetCode) {
      setShowForgotPassword(true);
    }
  }, [location.search]);

  useEffect(() => {
    if (searchParams.get('error') === '1') {
      setError(
        <Trans
          i18nKey="errors.bannedOrDeleted"
          ns="auth"
          components={{
            support: (
              <a href="mailto:support@bazarpro.de" className="underline hover:text-primary" />
            ),
          }}
        />
      );
      searchParams.delete('error');
      searchParams.delete('oauth');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (showReactivation) {
      setIsSubmitting(true);
      try {
        await signIn('password', { flow: 'reactivate', email, password });
        toast.success(t('errors.reactivated'));
        setShowReactivation(false);
      } catch (err) {
        const code = apiErrorCode(err);
        setError(
          code === 'INVALID_CREDENTIALS'
            ? t('errors.invalidCredentials')
            : code === 'TOO_MANY_FAILED_ATTEMPTS'
              ? t('errors.tooManyAttempts')
              : t('errors.reactivateFailed')
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!isLoginEnabled) return;

    if (!email || !password) {
      setError(t('errors.missingCredentials'));
      return;
    }

    setIsSubmitting(true);
    signIn('password', { email, password, flow: 'signIn', redirectTo: '/register' })
      .then(({ signingIn }) => {
        if (!signingIn) {
          setVerificationEmail(email);
          setInfo(t('verify.pleaseConfirm'));
          toast.success(t('verify.loginStarted'));
        }
      })
      .catch((err) => {
        const code = apiErrorCode(err);
        if (code === 'ACCOUNT_DELETED') {
          setError(t('errors.deleted'));
          setShowReactivation(true);
        } else if (code === 'ACCOUNT_BANNED') {
          setError(
            <Trans
              i18nKey="errors.banned"
              ns="auth"
              components={{
                support: (
                  <a href="mailto:support@bazarpro.de" className="underline hover:text-primary" />
                ),
              }}
            />
          );
        } else {
          setError(
            code === 'INVALID_CREDENTIALS'
              ? t('errors.invalidCredentials')
              : code === 'TOO_MANY_FAILED_ATTEMPTS'
                ? t('errors.tooManyAttempts')
                : t('errors.unexpected')
          );
        }
      })
      .finally(() => {
        setIsSubmitting(false);
      });
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (!verificationEmail || !verificationCode) {
      setError(t('verify.enterCode'));
      return;
    }

    setIsVerifying(true);
    signIn('password', {
      email: verificationEmail,
      code: verificationCode,
      flow: 'email-verification',
    })
      .then(() => {
        // "Erfolgreich angemeldet" follows on its own (useRedirectAfterLogin)
      })
      .catch((err) => {
        const code = apiErrorCode(err);
        if (code === 'ACCOUNT_DELETED') {
          setError(t('errors.deleted'));
          setShowReactivation(true);
          setVerificationEmail(null);
        } else if (code === 'ACCOUNT_BANNED') {
          setError(
            <Trans
              i18nKey="errors.banned"
              ns="auth"
              components={{
                support: (
                  <a href="mailto:support@bazarpro.de" className="underline hover:text-primary" />
                ),
              }}
            />
          );
          setVerificationEmail(null);
        } else {
          setError(code === 'INVALID_CODE' ? t('verify.codeInvalid') : t('errors.unexpected'));
        }
      })
      .finally(() => {
        setIsVerifying(false);
      });
  };

  const resendVerificationCode = async () => {
    if (!verificationEmail) return;
    if (isResendBlocked) {
      setError(t('verify.tooManyWait', { minutes: Math.ceil(resendRemainingSeconds / 60) }));
      return;
    }

    setError('');
    setInfo('');
    setIsResending(true);
    signIn('password', {
      email: verificationEmail,
      flow: 'email-verification',
      redirectTo: '/register',
    })
      .then(() => {
        if (countSent()) setError(t('verify.tooManyBlocked'));
        else setInfo(t('verify.resent'));
      })
      .catch(() => {
        setError(t('verify.resendFailed'));
      })
      .finally(() => {
        setIsResending(false);
      });
  };

  if (isLoading || isFlagsLoading) {
    return <AuthFormSkeleton />;
  }

  if (redirectAfterLogin) {
    return <Navigate to={returnTo ?? OVERVIEW_PATH} replace />;
  }

  const leaveForgotPassword = () => {
    setShowForgotPassword(false);
    setError('');
    setInfo('');
  };

  return (
    <AuthPage
      below={<ServerSwitch />}
      {...(showForgotPassword ? { onBack: leaveForgotPassword } : {})}
    >
      {!verificationEmail && !showForgotPassword && (
        <>
          <h1 className="text-2xl font-semibold tracking-tight sm:mb-1 sm:text-3xl">
            {t('login.title')}
          </h1>
          <p className="mb-4 text-sm text-muted-foreground sm:mb-6 sm:text-base">
            {t('login.subtitle')}
          </p>
        </>
      )}

      {error && (
        <Notice variant="destructive" className="mb-4 sm:mb-6" data-testid="alert-wrong-login">
          {error}
        </Notice>
      )}

      {info && !verificationEmail && !showForgotPassword && (
        <Notice role="status" className="mb-4 sm:mb-6">
          {info}
        </Notice>
      )}

      {!isLoginEnabled && !verificationEmail && !showForgotPassword && (
        <Notice variant="destructive" className="mb-4 sm:mb-6">
          {t('login.disabled')}
        </Notice>
      )}

      {!verificationEmail && !showForgotPassword ? (
        <>
          {isDemoMode && isLoginEnabled && (
            <DemoAccounts
              onPick={(demoEmail, demoPassword) => {
                setEmail(demoEmail);
                setPassword(demoPassword);
              }}
            />
          )}
          <div className="mb-3 sm:mb-6">
            <OAuthButtons returnTo={returnTo} disabled={!isLoginEnabled || isSubmitting} />
          </div>
          <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-6" data-testid="form-login">
            <div className="space-y-2" data-testid="field-login-email">
              <Label htmlFor="email">{t('email')}</Label>
              <Input
                id="email"
                type="email"
                name="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('emailPlaceholder')}
                required
                disabled={!isLoginEnabled}
              />
            </div>

            <div className="space-y-2" data-testid="field-login-password">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">{t('password')}</Label>
                <button
                  type="button"
                  className="text-sm text-primary hover:underline"
                  disabled={!isLoginEnabled}
                  onClick={() => setShowForgotPassword(true)}
                >
                  {t('login.forgotPassword')}
                </button>
              </div>
              <Input
                id="password"
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={!isLoginEnabled}
              />
            </div>

            <Button
              type="submit"
              className={`w-full ${showReactivation ? 'test' : ''}`}
              disabled={!isLoginEnabled}
              loading={isSubmitting}
              data-testid="button-login-submit"
            >
              {showReactivation ? t('login.reactivate') : t('login.submit')}
            </Button>
          </form>

          {isRegistrationEnabled && (
            <div className="mt-4 text-center text-sm sm:mt-6" data-testid="div-login-register">
              <span className="text-muted-foreground">{t('login.noAccount')} </span>
              <button
                onClick={() =>
                  navigate(
                    returnTo ? `/register?redirect=${encodeURIComponent(returnTo)}` : '/register'
                  )
                }
                className="text-sm text-primary hover:underline"
              >
                {t('login.registerNow')}
              </button>
            </div>
          )}
        </>
      ) : verificationEmail ? (
        <EmailVerificationForm
          email={verificationEmail}
          verificationCode={verificationCode}
          setVerificationCode={setVerificationCode}
          handleVerifyEmail={handleVerifyEmail}
          isVerifying={isVerifying}
          resendVerificationCode={resendVerificationCode}
          isResendBlocked={isResendBlocked}
          resendRemainingSeconds={resendRemainingSeconds}
          isResending={isResending}
          info={info}
        />
      ) : (
        <ForgotPasswordForm />
      )}
    </AuthPage>
  );
}
