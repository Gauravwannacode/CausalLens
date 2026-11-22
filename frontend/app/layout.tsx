import type { Metadata } from 'next';
import './style.css';

export const metadata: Metadata = {
  title: 'CausalLens | Causal Inference Workbench',
  description: 'A research workspace for causal inference.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
