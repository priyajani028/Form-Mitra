import Link from 'next/link';
import { t } from '@/lib/i18n';
import type { Lang } from '@/lib/types';

const LANGS: Lang[] = ['gu', 'hi', 'en'];

/** Every address the app has no page for (the counter desk's too, unless it is on): one plain page in the three languages. */
export default function NotFound() {
  return (
    <main style={{ maxWidth: '32rem', margin: '0 auto', padding: '3rem 1.5rem', textAlign: 'center' }}>
      {LANGS.map((l) => (
        <p key={l} lang={l}>
          {t(l, 'notfound.text')}
        </p>
      ))}
      <p>
        {LANGS.map((l, i) => (
          <span key={l} lang={l}>
            {i > 0 && ' · '}
            <Link href="/start">{t(l, 'notfound.home')}</Link>
          </span>
        ))}
      </p>
    </main>
  );
}
