import { useRef } from 'react';
import type { HTMLAttributes, PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '../../lib/utils';
import { reduzirMovimento } from '../../lib/movimento';

/** Raio da luz em pixels. Metade do diâmetro de 240 px usado no CSS abaixo. */
const RAIO_LUZ = 120;

/**
 * Cartão com uma luz suave que segue o ponteiro.
 * Move só com transform e opacity, sem repintar o fundo a cada quadro.
 * Com reduced-motion a luz não aparece.
 */
export function CartaoLuz({ className, children, onPointerMove, onPointerLeave, ...props }: HTMLAttributes<HTMLDivElement>) {
  const raiz = useRef<HTMLDivElement>(null);
  const luz = useRef<HTMLSpanElement>(null);

  function aoMover(evento: ReactPointerEvent<HTMLDivElement>) {
    onPointerMove?.(evento);
    const caixa = raiz.current;
    const luzAtual = luz.current;
    if (!caixa || !luzAtual || reduzirMovimento()) return;
    const area = caixa.getBoundingClientRect();
    const x = evento.clientX - area.left - RAIO_LUZ;
    const y = evento.clientY - area.top - RAIO_LUZ;
    luzAtual.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    luzAtual.style.opacity = '1';
  }

  function aoSair(evento: ReactPointerEvent<HTMLDivElement>) {
    onPointerLeave?.(evento);
    if (luz.current) luz.current.style.opacity = '0';
  }

  return (
    <div
      ref={raiz}
      className={cn('aro-degrade isolate overflow-hidden rounded-[var(--radius-xl)] bg-card text-card-foreground shadow-[0_1px_0_rgba(255,255,255,0.03)_inset,0_22px_40px_-30px_rgba(0,0,0,0.75)]', className)}
      onPointerMove={aoMover}
      onPointerLeave={aoSair}
      {...props}
    >
      <span
        ref={luz}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 -z-[1] size-60 rounded-full opacity-0 transition-opacity duration-300 will-change-[transform,opacity]"
        style={{ background: 'radial-gradient(closest-side, var(--luz), transparent)' }}
      />
      {children}
    </div>
  );
}
