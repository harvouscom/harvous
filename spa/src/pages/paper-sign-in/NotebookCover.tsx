import Icon from '@/components/react/Icon';
import type { NotebookCover as Cover } from '@/utils/onboarding-state';

/** A standing notebook in one color, with its symbol printed in white. */
export default function NotebookCover({ color }: { color: Cover }) {
  return (
    <span className={`paper-book paper-book--${color}`} aria-hidden>
      <Icon name="seedling" size={54} />
    </span>
  );
}
