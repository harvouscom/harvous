import { isSiteInspiredAuthHost } from '@/lib/prototype-path';
import { useAuth } from '@clerk/clerk-react';
import { LEGAL } from '@/utils/legal-versions';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { OWN_SIGN_IN } from '@/lib/own-sign-in';
import DevModeBadge from '../components/DevModeBadge';
import ClerkPrebuiltAuth from '../components/auth/ClerkPrebuiltAuth';
import ClassicAuthMeshColumn from '../components/auth/ClassicAuthMeshColumn';
import HarvousAuthForm from '../components/auth/HarvousAuthForm';
import { useAuthHeroImage } from '../hooks/useAuthHeroImage';
import { postAuthDestination } from '../lib/notification-return';
import {
  persistSignupAttributionCookie,
  readSignupAttributionFromSearch,
} from '../utils/signup-attribution';

const PaperSignIn = OWN_SIGN_IN ? lazy(() => import('./paper-sign-in/PaperSignIn')) : null;

const signupAgeNotice = 'You must be 13 or older to create your own Harvous account.';

/** Mirror of Astro sign-up.astro: persist ?ref= code as a cookie so
 *  ReferralCreditInit can credit the referrer after the user signs up. */
function useReferralCookie() {
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (!ref?.trim()) return;
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toUTCString();
    document.cookie = `harvous_referrer=${encodeURIComponent(ref.trim())}; path=/; expires=${expires}; SameSite=Lax`;
  }, []);
}

/** Persist marketing audience / use-case query params across email-code signup. */
function useSignupAttributionCookie() {
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    persistSignupAttributionCookie(readSignupAttributionFromSearch());
  }, []);
}

export default function SignUpPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();
  const siteInspired = isSiteInspiredAuthHost();
  const { heroImage, isReady: isHeroReady } = useAuthHeroImage();
  useReferralCookie();
  useSignupAttributionCookie();

  // Redirect if already signed in.
  useEffect(() => {
    if (isLoaded && isSignedIn) {
      const params = new URLSearchParams(window.location.search);
      const path = postAuthDestination(params.get('redirect_url'));
      navigate({ to: path as any });
    }
  }, [isLoaded, isSignedIn, navigate]);

  const params = new URLSearchParams(window.location.search);
  const redirectRaw = params.get('redirect_url');
  const signInHref = redirectRaw
    ? `/sign-in?redirect_url=${encodeURIComponent(redirectRaw)}`
    : '/sign-in';

  if (isLoaded && isSignedIn) {
    return null;
  }

  if (PaperSignIn) {
    return (
      <Suspense fallback={null}>
        <PaperSignIn />
      </Suspense>
    );
  }

  if (siteInspired) {
    return (
      <div id="sign-up-content" className="auth-page auth-page--site">
        <DevModeBadge />
        <div className="auth-page__container">
          <div className="auth-page__video-section">
            <div
              className={`auth-page__hero-bg${isHeroReady ? ' auth-page__hero-bg--ready' : ''}`}
              style={isHeroReady ? { backgroundImage: `url(${heroImage})` } : undefined}
              aria-hidden
            />
            <div className="auth-page__video-overlay">
              <a href="https://harvous.com" className="auth-page__logo-container">
                <img
                  src="/images/icons/icon-192.png"
                  alt="Harvous"
                  className="auth-page__logo"
                  width={64}
                  height={64}
                />
              </a>
            </div>
          </div>

          <div className="auth-page__form-section">
            <div className="auth-letter-stack">
              <div className="auth-letter-stack__leaf auth-letter-stack__leaf--back" aria-hidden />
              <div className="auth-letter-stack__leaf auth-letter-stack__leaf--mid" aria-hidden />
              <div className="auth-letter">
                <h1 className="auth-page__headline">
                  Make <span className="auth-page__headline-mark">your</span> study Bible.
                </h1>
                <div className="auth-page__form-wrapper">
                  <p className="auth-page__legal">{signupAgeNotice}</p>
                  <HarvousAuthForm mode="signUp" />
                </div>
              </div>
            </div>

            <div className="auth-page__footer">
              {/* Said before the account exists, and recorded once it does (HarvousAuthForm). */}
              <p className="auth-page__legal">
                By continuing, you agree to the{' '}
                <a href={LEGAL.terms.url} target="_blank" rel="noreferrer">
                  Terms
                </a>{' '}
                and acknowledge the{' '}
                <a href={LEGAL.privacy.url} target="_blank" rel="noreferrer">
                  Privacy Policy
                </a>
                .
              </p>
              <p className="auth-page__footer-switch">
                Already have an account?<a href={signInHref}>Sign in →</a>
              </p>
              <p className="auth-page__secured-by">Secured by Clerk</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id="sign-up-content" className="auth-page auth-page--classic">
      <div className="auth-page__container">
        <ClassicAuthMeshColumn />
        <div className="auth-page__form-section">
          <div className="auth-page__form-wrapper">
            <p className="auth-page__legal">{signupAgeNotice}</p>
            <ClerkPrebuiltAuth mode="signUp" redirectRaw={redirectRaw} />
          </div>
        </div>
      </div>
    </div>
  );
}
