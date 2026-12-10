import { Suspense } from 'react';
import { SessionPage } from '@/components/session-page';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SessionPage />
    </Suspense>
  );
}
