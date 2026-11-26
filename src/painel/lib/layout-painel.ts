import { useEffect, useState } from 'react';
import type { EstadoLayoutPainel } from '../../core/tipos';
import { avisar } from './avisos';
import { pontePronta, resultadoSeguro } from '../ponte';

/**
 * Layout da janela (largo, vertical ou celular) e estado da gaveta do painel. A primeira leitura vem por pedido e as
 * seguintes pelo evento do processo principal. Enquanto não chega nada, devolve null e o painel desenha como no modo largo.
 */
export function useLayoutPainel(): EstadoLayoutPainel | null {
  const [layout, setLayout] = useState<EstadoLayoutPainel | null>(null);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaZap.eventos.aoMudarLayout((novo) => setLayout(novo));
    void resultadoSeguro(window.arthenaZap.painel.layout()).then((r) => {
      if (r.ok) setLayout(r.dados);
    });
    return cancelarEscuta;
  }, []);

  return layout;
}

/** Modo vertical ou celular: o painel é uma gaveta por cima da conta. A faixa de contas continua na lateral esquerda. */
export function ehModoCompacto(layout: EstadoLayoutPainel | null): boolean {
  return layout !== null && layout.modo !== 'largo';
}

/** Fecha a gaveta do painel (toque fora, Esc ou o botão de recolher). Só tem efeito nos modos vertical e celular. */
export function fecharGaveta(): void {
  void resultadoSeguro(window.arthenaZap.painel.gaveta(false)).then((r) => {
    if (!r.ok) avisar('erro', r.erro);
  });
}
