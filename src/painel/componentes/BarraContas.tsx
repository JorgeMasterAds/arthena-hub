import { Plus } from 'lucide-react';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';
import { Button } from './ui/button';

export interface BotaoConectarNumeroProps {
  testid?: string;
  variante?: 'primario' | 'secundario' | 'contorno';
  /** Versão só com o sinal de mais, para a faixa de contas. */
  compacto?: boolean;
  tamanho?: 'padrao' | 'pequeno' | 'grande';
}

/**
 * Pede ao painel o diálogo de número novo (nome, cor e foto antes de conectar). Não cria nada aqui: a faixa de contas é
 * uma janela estreita, então o diálogo sempre abre no painel.
 */
export function BotaoConectarNumero({
  testid = 'botao-conectar-numero',
  variante = 'contorno',
  compacto = false,
  tamanho = 'pequeno',
}: BotaoConectarNumeroProps) {
  async function abrirDialogo() {
    const r = await resultadoSeguro(window.arthenaZap.painel.abrirNovaConta());
    if (!r.ok) avisar('erro', r.erro);
  }

  if (compacto) {
    return (
      <Button
        data-testid={testid}
        variante="primario"
        tamanho="icone"
        aria-label="Conectar número"
        title="Conectar número"
        onClick={() => void abrirDialogo()}
      >
        <Plus />
      </Button>
    );
  }

  return (
    <Button data-testid={testid} variante={variante} tamanho={tamanho} onClick={() => void abrirDialogo()}>
      <Plus className="size-3.5" aria-hidden="true" />
      Conectar número
    </Button>
  );
}
