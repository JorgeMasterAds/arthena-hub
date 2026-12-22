import { useState } from 'react';
import type { PlataformaConta } from '../../core/tipos';
import { Button } from './ui/button';
import { CampoTexto } from './CampoTexto';

interface PropsConfirmacaoRemocao {
  nome: string;
  ocupado: boolean;
  /** Telegram tem texto próprio: a conta não é número e não tem sessão do WhatsApp. */
  plataforma?: PlataformaConta;
  onCancelar: () => void;
  onConfirmar: () => void;
}

/** Igual sem diferença de maiúsculas e de espaços nas pontas. */
function mesmoNome(digitado: string, nome: string): boolean {
  return digitado.trim().toLocaleLowerCase('pt-BR') === nome.trim().toLocaleLowerCase('pt-BR');
}

/**
 * Remoção de número em duas etapas. 1) aviso do que será apagado; 2) a pessoa digita o nome do número.
 * Só a segunda etapa libera o botão que apaga.
 */
export function ConfirmacaoRemocao({ nome, ocupado, plataforma, onCancelar, onConfirmar }: PropsConfirmacaoRemocao) {
  const ehTelegram = plataforma === 'telegram';
  const [etapa, setEtapa] = useState<1 | 2>(1);
  const [digitado, setDigitado] = useState('');

  if (etapa === 1) {
    return (
      <div className="flex flex-col gap-3" data-testid="remover-conta-etapa-1">
        <p className="text-[13px] leading-snug text-muted-foreground">
          {ehTelegram ? (
            <>
              Remover a conta do Telegram <strong className="text-foreground">{nome}</strong>? Isso desconecta a conta do
              Arthena Hub e apaga aqui a sessão do Telegram dela. A conta no Telegram não é apagada.
            </>
          ) : (
            <>
              Remover o número <strong className="text-foreground">{nome}</strong>? Isso desconecta o número do Arthena Hub
              e apaga as notas, a lista de áudios e a sessão do WhatsApp dele. Os áudios já salvos em Documentos continuam
              no computador.
            </>
          )}
        </p>
        <div className="flex justify-end gap-2">
          <Button variante="secundario" data-testid="cancelar-remover-conta" onClick={onCancelar}>
            Cancelar
          </Button>
          <Button variante="perigo" data-testid="continuar-remover-conta" onClick={() => setEtapa(2)}>
            Continuar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="remover-conta-etapa-2">
      <p className="text-[13px] leading-snug text-muted-foreground">
        Última confirmação. Esta ação não pode ser desfeita. Digite <strong className="text-foreground">{nome}</strong>{' '}
        para remover.
      </p>
      <CampoTexto
        id="campo-confirmar-remocao"
        data-testid="campo-confirmar-remocao"
        rotulo={ehTelegram ? 'Nome da conta' : 'Nome do número'}
        valor={digitado}
        autoFocus
        onChange={setDigitado}
      />
      <div className="flex justify-end gap-2">
        <Button variante="secundario" disabled={ocupado} onClick={onCancelar}>
          Cancelar
        </Button>
        <Button
          variante="perigo"
          data-testid="confirmar-remover-conta"
          carregando={ocupado}
          disabled={!mesmoNome(digitado, nome)}
          onClick={onConfirmar}
        >
          {ehTelegram ? 'Remover conta do Telegram' : 'Remover número'}
        </Button>
      </div>
    </div>
  );
}
