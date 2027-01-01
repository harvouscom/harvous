/**
 * The painting, the fanned sheets, and the sheet in front that holds the step you are on.
 * Each step is the next sheet: a new `step` brings a new one up, and the pages behind stay put.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import '../../styles/paper-sign-in.css';
import type { PageSet } from './pages';

interface Props {
  step: string;
  pages: PageSet;
  /** Steps with more on them start higher up. */
  tall?: boolean;
  /** Stands where the app icon is. On a phone, a cover also takes the place of the pages. */
  cover?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}

export default function PaperStage({ step, pages, tall, cover, foot, children }: Props) {
  const front = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    // On arrival a phone would open its keyboard over the page, so only a mouse gets a ready field.
    const arriving = first.current;
    first.current = false;
    if (arriving && !window.matchMedia?.('(pointer: fine)').matches) return;
    const target =
      front.current?.querySelector<HTMLElement>('input:not([type="radio"])') ?? front.current?.querySelector('h1');
    target?.focus({ preventScroll: arriving });
  }, [step]);

  return (
    <div
      className={['paper-stage', tall ? 'paper-stage--tall' : '', cover ? 'paper-stage--cover' : '']
        .filter(Boolean)
        .join(' ')}
    >
      <div className="paper-stage__sky" aria-hidden />
      {cover ? null : (
        <img className="paper-stage__icon" src="/images/icons/icon-192.png" alt="Harvous" width={84} height={84} />
      )}
      <div className={`paper-stage__stack${pages.own ? ' paper-stage__stack--own' : ''}`}>
        {pages.pages.map((page, i) => {
          const phone = pages.phone[0] === i ? 'near' : pages.phone[1] === i ? 'far' : 'none';
          return (
            <div key={i} className={`paper-page paper-page--${i + 1} paper-page--phone-${phone}`} aria-hidden>
              {page ? (
                <div className="paper-page__words">
                  {page.when ? <p className="paper-page__when">{page.when}</p> : null}
                  {page.title ? <p className="paper-page__title">{page.title}</p> : null}
                  {page.by ? <p className="paper-page__by">{page.by}</p> : null}
                  <div className="paper-page__body">{page.body}</div>
                </div>
              ) : null}
            </div>
          );
        })}
        {cover ? <div className="paper-stage__cover">{cover}</div> : null}
        <div key={step} ref={front} className="paper-front harvous-auth-form">
          {children}
        </div>
      </div>
      {foot ? <div className="paper-stage__foot">{foot}</div> : null}
    </div>
  );
}
