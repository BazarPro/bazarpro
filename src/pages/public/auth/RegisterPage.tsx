import { Notice } from '../../../components/ui/notice';
import { CREATE_DRAFT_PATH } from '../../../lib/eventDraft';
import { PasswordInput } from '../../../components/auth/PasswordInput';
import { MIN_PASSWORD_LENGTH } from '../../../shared/constants';
import { Navigate, useNavigate } from 'react-router-dom';
import { Input } from '../../../components/ui/input';
import { Button } from '../../../components/ui/button';
import { useAuthState, useAuthActions } from '../../../lib/api/react';
import { Label } from '../../../components/ui/label';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useFeatureFlags } from '../../../hooks/useFeatureFlags';
import { useRedirectAfterLogin, BROWSE_EVENTS_PATH } from '../../../hooks/useRedirectAfterLogin';
import { AuthFormSkeleton } from '../../../components/ui/loading';
import { useEffect, useMemo, useState } from 'react';
import { EmailVerificationForm } from './components/EmailVerificationForm';
import { OAuthButtons } from './components/OAuthButtons';
import { AuthPage } from './components/AuthPage';
import { useResendLimit } from './useResendLimit';
import { usePendingVerification } from './usePendingVerification';
import { toast } from 'sonner';
import { useLocation } from 'react-router-dom';
import { apiErrorCode, appErrorData, getUserFacingErrorMessage } from '../../../lib/errors';
import { setFlowSelectionOnboardingPending } from '../../../lib/onboardingTrigger';
import { loginPath, safeRedirectPath } from '../../../lib/loginRedirect';
import { wantsAlert } from '../../../lib/bazaarAlertPath';
import { DEMO_URL } from '../../../lib/links';
import { Trans, useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import i18n, { currentLocale } from '../../../i18n';

function buildRegisterSchema(t: TFunction<'auth'>) {
  return z.object({
    email: z.string().email(t('validation.email')),
    password: z.string().min(MIN_PASSWORD_LENGTH, t('validation.minLength')),
    role: z.enum(['organizer', 'participant']),
  });
}

type RegisterFormData = z.infer<ReturnType<typeof buildRegisterSchema>>;

export function RegisterPage() {
  const { t } = useTranslation('auth');
  const registerSchema = useMemo(() => buildRegisterSchema(t), [t]);
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoading } = useAuthState();
  const { signIn } = useAuthActions();
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationEmail, setVerificationEmail] = usePendingVerification();
  /** Registering again with an address that has an account: the way to the login */
  const [existingEmail, setExistingEmail] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [verificationSucceeded, setVerificationSucceeded] = useState(false);
  const { isRegistrationEnabled, isLoading: isFlagsLoading } = useFeatureFlags();
  const redirectAfterLogin = useRedirectAfterLogin();
  const joinEventId = useMemo(
    () => new URLSearchParams(location.search).get('joinEventId'),
    [location.search]
  );
  const returnTo = safeRedirectPath(new URLSearchParams(location.search).get('redirect'));
  // The verification link comes back here; keep where the user wanted to go
  const registerRedirectTo = joinEventId
    ? `/register?joinEventId=${encodeURIComponent(joinEventId)}`
    : returnTo
      ? `/register?redirect=${encodeURIComponent(returnTo)}`
      : '/register';
  const postAuthRedirectPath = joinEventId
    ? `/public-events/${joinEventId}?openJoinDialog=1`
    : (returnTo ?? BROWSE_EVENTS_PATH);

  useEffect(() => {
    // Coming from the wizard the choice is made: the user is creating a bazaar. Whoever
    // signs up for mails about new bazaars gets their form first, not a second dialog on it
    const decided = returnTo === CREATE_DRAFT_PATH || wantsAlert(returnTo);
    if (!redirectAfterLogin || isVerifying || joinEventId || decided) return;
    setFlowSelectionOnboardingPending();
  }, [redirectAfterLogin, isVerifying, joinEventId, returnTo]);

  useEffect(() => {
    if (redirectAfterLogin && !isVerifying) setVerificationEmail(null);
  }, [redirectAfterLogin, isVerifying, setVerificationEmail]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      // From an invitation: the address it went to
      email: new URLSearchParams(location.search).get('email') ?? '',
      password: '',
      role: 'participant',
    },
    mode: 'onTouched',
  });

  const {
    isBlocked: isResendBlocked,
    remainingSeconds: resendRemainingSeconds,
    countSent,
  } = useResendLimit();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const mode = params.get('mode');
    const verifyCode = params.get('verifyCode');
    const emailFromLink = params.get('email');
    if (mode !== 'verify' || !verifyCode || !emailFromLink) {
      return;
    }

    setVerificationEmail(emailFromLink);
    setVerificationCode(verifyCode);
    setIsVerifying(true);
    signIn('password', {
      email: emailFromLink,
      code: verifyCode,
      flow: 'email-verification',
    })
      .then(() => {
        setVerificationEmail(null);
        setVerificationCode('');
        setVerificationSucceeded(true);
        // "Erfolgreich angemeldet" follows on its own (useRedirectAfterLogin)
      })
      .catch(() => {
        setError(i18n.t('register.linkInvalid', { ns: 'auth' }));
      })
      .finally(() => {
        setIsVerifying(false);
      });
  }, [location.search, setVerificationEmail, signIn]);

  const onSubmit = async (data: RegisterFormData) => {
    if (!isRegistrationEnabled) return;

    setError('');
    setInfo('');
    setExistingEmail(null);

    try {
      const result = await signIn('password', {
        email: data.email,
        password: data.password,
        role: data.role,
        // The verification email goes out in the language of the app
        locale: currentLocale(),
        flow: 'signUp',
        redirectTo: registerRedirectTo,
      });
      if (!result.signingIn) {
        setVerificationEmail(data.email);
        setInfo(t('verify.pleaseConfirm'));
        toast.success(t('register.started'));
      }
    } catch (err) {
      console.error(err);
      const code = apiErrorCode(err);
      if (code === 'ACCOUNT_ALREADY_EXISTS') {
        setExistingEmail(data.email);
      } else if (code === 'ACCOUNT_DELETED' || code === 'ACCOUNT_BANNED') {
        setError(t('register.deletedOrBanned'));
      } else {
        setError(appErrorData(err) ? getUserFacingErrorMessage(err) : t('register.failed'));
      }
    }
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
        setVerificationEmail(null);
        setVerificationCode('');
        setVerificationSucceeded(true);
      })
      .catch((err) => {
        setError(
          apiErrorCode(err) === 'INVALID_CODE' ? t('verify.codeInvalid') : t('errors.unexpected')
        );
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
    setIsResending(true);
    signIn('password', {
      email: verificationEmail,
      flow: 'email-verification',
      redirectTo: registerRedirectTo,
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

  if (isLoading || isFlagsLoading || (verificationSucceeded && !redirectAfterLogin)) {
    return <AuthFormSkeleton />;
  }

  // Signed in elsewhere meanwhile, e.g. by the link in the mail: no code needed anymore
  if (redirectAfterLogin && !isVerifying) {
    return <Navigate to={postAuthRedirectPath} replace />;
  }

  // Switched off: no locked form, but where to go instead (#334)
  if (!isRegistrationEnabled && !verificationEmail) {
    return (
      <AuthPage testId="register-closed">
        <div className="space-y-4 sm:space-y-6">
          <div className="sm:space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {t('register.closedTitle')}
            </h1>
            <p className="text-sm text-muted-foreground sm:text-base">{t('register.closedText')}</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button size="lg" onClick={() => navigate(loginPath(postAuthRedirectPath))}>
              {t('register.toLogin')}
            </Button>
            <Button size="lg" variant="outline" asChild>
              <a href={DEMO_URL} target="_blank" rel="noopener">
                {t('register.demo')}
              </a>
            </Button>
          </div>
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      testId="register-form"
      // The code entry comes back after a reload, so it needs a way out
      {...(verificationEmail
        ? {
            onBack: () => {
              setVerificationEmail(null);
              setVerificationCode('');
              setError('');
              setInfo('');
            },
          }
        : {})}
    >
      {!verificationEmail ? (
        <div className="space-y-4 sm:space-y-6">
          <div className="sm:space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {t('register.title')}
            </h1>
            <p className="text-sm text-muted-foreground sm:text-base">{t('register.subtitle')}</p>
          </div>

          {error && <Notice variant="destructive">{error}</Notice>}
          {existingEmail && (
            <Notice
              variant="warning"
              role="alert"
              title={t('register.exists')}
              action={
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    navigate(
                      loginPath(joinEventId ? postAuthRedirectPath : (returnTo ?? undefined)),
                      { state: { email: existingEmail } }
                    )
                  }
                >
                  {t('register.toLoginShort')}
                </Button>
              }
            >
              {t('register.existsHint')}
            </Notice>
          )}

          {info && <Notice role="status">{info}</Notice>}

          <OAuthButtons returnTo={postAuthRedirectPath} disabled={!isRegistrationEnabled} />

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-3 sm:space-y-5" noValidate>
            <div className="space-y-2">
              <Label htmlFor="email">{t('email')}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                {...register('email')}
                placeholder={t('emailPlaceholder')}
                disabled={!isRegistrationEnabled}
                aria-invalid={!!errors.email}
                data-testid="register-emailfield"
              />
              {errors.email && (
                <p className="text-destructive  text-xs font-medium">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">{t('password')}</Label>
              <PasswordInput
                id="password"
                autoComplete="new-password"
                {...register('password')}
                disabled={!isRegistrationEnabled}
                aria-invalid={!!errors.password}
                aria-describedby="password-hint"
                data-testid="register-password"
              />
              <p
                id="password-hint"
                className={`text-xs ${errors.password ? 'text-destructive  font-medium' : 'text-muted-foreground'}`}
              >
                {errors.password?.message ?? t('register.passwordHint')}
              </p>
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={!isRegistrationEnabled || isSubmitting}
              loading={isSubmitting}
              data-testid="register-button-submit"
            >
              {t('register.submit')}
            </Button>

            <p className="text-xs text-muted-foreground" data-testid="register-terms">
              <Trans
                i18nKey="register.terms"
                ns="auth"
                components={{
                  terms: (
                    <a
                      href="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    />
                  ),
                  privacy: (
                    <a
                      href="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    />
                  ),
                }}
              />
            </p>
          </form>

          <div className="text-center text-sm">
            <span className="text-muted-foreground">{t('register.haveAccount')} </span>
            <button
              type="button"
              onClick={() => navigate(loginPath(returnTo ?? undefined))}
              className="text-sm text-primary hover:underline"
            >
              {t('register.loginNow')}
            </button>
          </div>
        </div>
      ) : (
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
          error={error}
          info={info}
        />
      )}
    </AuthPage>
  );
}
