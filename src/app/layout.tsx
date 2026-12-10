import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Stocky Replay', template: '%s · Stocky Replay' },
  description: 'Phát lại nến ngày của cổ phiếu để luyện giao dịch trên dữ liệu lịch sử. Chạy hoàn toàn trong trình duyệt.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0f' },
    { media: '(prefers-color-scheme: light)', color: '#f7f7fa' },
  ],
};

/** Light unless the visitor chose dark: applied before first paint, so the theme does not flash. */
const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('stocky-theme');if(s==='dark')document.documentElement.setAttribute('data-theme','dark');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-bg text-text">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
