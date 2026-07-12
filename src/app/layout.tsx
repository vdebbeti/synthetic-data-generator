import type { Metadata } from 'next';
import './globals.css';
import SynthHeader from './SynthHeader';

export const metadata: Metadata = {
  title: 'Synthetic Data Generator',
  description: 'Standalone synthetic clinical data generation workbench.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><SynthHeader />{children}</body></html>;
}
