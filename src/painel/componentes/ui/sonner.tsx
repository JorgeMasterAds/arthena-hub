import type { CSSProperties } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useTema } from '../../lib/tema';

/** Avisos curtos no rodapé do painel (Sonner, o toast do shadcn), com a cor do tema escolhido. */
export function Toaster(props: ToasterProps) {
  const { tema } = useTema();
  return (
    <Sonner
      theme={tema === 'claro' ? 'light' : 'dark'}
      position="bottom-center"
      visibleToasts={3}
      duration={4000}
      gap={8}
      offset="58px"
      closeButton
      style={
        {
          '--width': '336px',
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius-lg)',
        } as CSSProperties
      }
      toastOptions={{
        closeButtonAriaLabel: 'Fechar aviso',
        classNames: {
          toast: 'shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)] font-sans',
          description: 'text-muted-foreground',
        },
      }}
      {...props}
    />
  );
}
