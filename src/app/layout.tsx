import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Stocky Replay', template: '%s · Stocky Replay' },
  description: 'Bar replay for stocks: practise trading on historical daily bars. Runs entirely in your browser.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0f' },
    { media: '(prefers-color-scheme: light)', color: '#f7f7fa' },
  ],
};

/** Applies the saved theme before first paint, so a light theme does not flash dark. */
const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('stocky-theme');if(s==='light'||s==='dark')document.documentElement.setAttribute('data-theme',s);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-bg text-text">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
