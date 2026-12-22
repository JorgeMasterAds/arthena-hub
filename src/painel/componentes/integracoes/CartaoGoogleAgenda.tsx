import { Copy, ExternalLink } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EstadoIntegracao } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { Button } from '../ui/button';
import { CartaoIntegracao, type AcaoCartao } from './CartaoIntegracao';

/** Evento de exemplo sem dado pessoal. O link abre o formulário de evento já preenchido no Google Agenda. */
const LINK_EXEMPLO = `https://calendar.google.com/calendar/render?${new URLSearchParams({
  action: 'TEMPLATE',
  text: 'Exemplo Arthena Hub',
  details: 'Evento de exemplo gerado pelo Arthena Hub.',
}).toString()}`;

export interface CartaoGoogleAgendaProps {
  icone: LucideIcon;
  descricao: string;
  estado: EstadoIntegracao;
  bloqueado: boolean;
  ocupado: AcaoCartao | null;
  onConectar(): void;
  onDesconectar(): void;
}

/**
 * Google Agenda é só link: o app não acessa a conta do Google, então não há teste de conexão.
 * O "Testar" é um link de exemplo que abre no navegador padrão.
 */
export function CartaoGoogleAgenda({
  icone,
  descricao,
  estado,
  bloqueado,
  ocupado,
  onConectar,
  onDesconectar,
}: CartaoGoogleAgendaProps) {
  async function copiarLink() {
    try {
      await navigator.clipboard.writeText(LINK_EXEMPLO);
      avisar('sucesso', 'Link de exemplo copiado.');
    } catch {
      avisar('erro', 'Não consegui copiar o link. Tente de novo.');
    }
  }

  return (
    <CartaoIntegracao
      id="google-agenda"
      icone={icone}
      descricao={descricao}
      estado={estado}
      bloqueado={bloqueado}
      ocupado={ocupado}
      onConectar={onConectar}
      onDesconectar={onDesconectar}
    >
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={LINK_EXEMPLO}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="integracoes-testar-google-agenda"
          className="inline-flex items-center gap-1.5 rounded-[6px] text-[12.5px] font-medium text-primary-texto underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          Abrir exemplo no Google Agenda
        </a>
        <Button
          variante="fantasma"
          tamanho="pequeno"
          data-testid="integracoes-copiar-google-agenda"
          onClick={() => void copiarLink()}
        >
          <Copy className="size-3.5" aria-hidden="true" />
          Copiar link
        </Button>
      </div>
    </CartaoIntegracao>
  );
}
