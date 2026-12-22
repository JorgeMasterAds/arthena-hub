import { useState } from 'react';
import { PanelRightOpen } from 'lucide-react';
import type { EstadoPainel } from '../../core/tipos';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';
import { Button } from './ui/button';

export interface FaixaRecolhidaProps {
  onEstado: (estado: EstadoPainel) => void;
}

/** Painel recolhido (52 px): só o botão de expandir. As contas ficam na faixa de contas, à esquerda. */
export function FaixaRecolhida({ onEstado }: FaixaRecolhidaProps) {
  const [expandindo, setExpandindo] = useState(false);

  async function expandir() {
    setExpandindo(true);
    const r = await resultadoSeguro(window.arthenaZap.painel.recolher(false));
    setExpandindo(false);
    if (r.ok) onEstado(r.dados);
    else avisar('erro', r.erro);
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col items-center py-3">
      <Button
        variante="fantasma"
        tamanho="icone"
        data-testid="botao-recolher"
        aria-label="Expandir painel"
        title="Expandir painel"
        carregando={expandindo}
        onClick={() => void expandir()}
      >
        {expandindo ? null : <PanelRightOpen />}
      </Button>
    </div>
  );
}
