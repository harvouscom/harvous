/** The day a page was started, above its title. */
import { pageDate } from './page-foot';

export default function PageDate({ at }: { at: string | Date | null }) {
  return <p className="h4-page-date">{pageDate(at, new Date())}</p>;
}
