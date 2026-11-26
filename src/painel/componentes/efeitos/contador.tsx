import { useLayoutEffect, useRef } from 'react';
import { cn } from '../../lib/utils';
import { reduzirMovimento } from '../../lib/movimento';

const DURACAO_MS = 480;

/**
 * Número que conta até o valor novo. Um laço de quadros que atualiza só o texto,
 * sem biblioteca de animação. Com reduced-motion o número muda direto.
 */
export function ContadorAnimado({ valor, className }: { valor: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const exibido = useRef<number | null>(null);

  useLayoutEffect(() => {
    const elemento = ref.current;
    if (!elemento) return undefined;
    const inicio = exibido.current;
    if (inicio === null || inicio === valor || reduzirMovimento()) {
      exibido.current = valor;
      elemento.textContent = String(valor);
      return undefined;
    }
    let quadro = 0;
    const comeco = performance.now();
    const passo = (agora: number) => {
      const progresso = Math.min(1, (agora - comeco) / DURACAO_MS);
      const suave = 1 - (1 - progresso) ** 3;
      const atual = Math.round(inicio + (valor - inicio) * suave);
      exibido.current = atual;
      elemento.textContent = String(atual);
      if (progresso < 1) quadro = requestAnimationFrame(passo);
      else exibido.current = valor;
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [valor]);

  return <span ref={ref} className={cn('tabular-nums', className)} />;
}
