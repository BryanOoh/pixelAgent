import type { ReactNode } from 'react';
import { PixelAgentDev } from './pixelagent-dev';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <PixelAgentDev />
      </body>
    </html>
  );
}
