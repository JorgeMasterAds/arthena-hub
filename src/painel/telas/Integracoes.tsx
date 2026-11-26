import { useCallback, useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, CalendarDays, Kanban } from 'lucide-react';
import { NOMES_INTEGRACAO } from '../../core/integracoes';
import type { EstadoIntegracao, IdIntegracao } from '../../core/tipos';
import { ConfirmarAcao } from '../componentes/ConfirmarAcao';
import { CarregandoLista, EstadoErro } from '../componentes/Estados';
import { TituloSecao } from '../componentes/integracoes/Blocos';
import { CartaoGoogleAgenda } from '../componentes/integracoes/CartaoGoogleAgenda';
import { CartaoIntegracao, type AcaoCartao } from '../componentes/integracoes/CartaoIntegracao';
import { DialogoConectar } from '../componentes/integracoes/DialogoConectar';
import { FormularioCrm } from '../componentes/integracoes/FormularioCrm';
import { Button } from '../componentes/ui/button';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';

/** Integrações que abrem o formulário num diálogo ao clicar em Conectar. */
export type IdFormulario = 'crm';

interface CartaoDefinido {
  id: IdIntegracao;
  icone: LucideIcon;
  descricao: string;
  formulario?: IdFormulario;
}

const CARTOES: CartaoDefinido[] = [
  {
    id: 'crm',
    icone: Kanban,
    descricao: 'Conecta um servidor MCP de CRM por endereço e token. Serve para mover leads, etiquetar e anotar.',
    formulario: 'crm',
  },
  {
    id: 'google-agenda',
    icone: CalendarDays,
    descricao: 'Abre um evento de exemplo já preenchido no Google Agenda. Não pede acesso à sua conta.',
  },
];

const TITULO_FORMULARIO: Record<IdFormulario, { titulo: string; descricao: string }> = {
  crm: { titulo: 'Conectar CRM via MCP', descricao: 'Servidor MCP do CRM, token e o projeto de cada conta.' },
};

const TEXTO_DESCONEXAO: Record<IdIntegracao, string> = {
  crm: 'Apaga o endereço, o token, o mapeamento de ferramentas e o projeto escolhido em cada número, guardados neste computador. Os leads no CRM não são alterados.',
  'google-agenda':
    'Desliga o link com o Google Agenda. O app não tem acesso à sua conta do Google, então nada é apagado lá.',
};

export interface PropsTelaIntegracoes {
  onVoltar?(): void;
  /** Formulário que já abre ao entrar na tela (botão de CRM da conversa). */
  formularioInicial?: IdFormulario | null;
  /** Chamado ao abrir a tela, depois que o formulário inicial foi aplicado, para quem chamou limpar o pedido. */
  onFormularioInicialTratado?(): void;
}

/** Usado só se a lista não trouxer uma integração. A tela continua funcionando e mostra "Não configurado". */
function estadoPadrao(id: IdIntegracao): EstadoIntegracao {
  return {
    id,
    nome: NOMES_INTEGRACAO[id],
    status: 'nao-configurado',
    detalhe: 'Não configurado.',
    testadaEm: null,
  };
}

/** Integrações em cards: status, Conectar (formulário em diálogo), Testar e Desconectar (com confirmação). */
export function TelaIntegracoes({ onVoltar, formularioInicial = null, onFormularioInicialTratado }: PropsTelaIntegracoes) {
  const [estados, setEstados] = useState<EstadoIntegracao[] | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<IdFormulario | null>(formularioInicial);
  const [pendenteDesconexao, setPendenteDesconexao] = useState<IdIntegracao | null>(null);
  const [ocupado, setOcupado] = useState<{ id: IdIntegracao; acao: AcaoCartao } | null>(null);
  useEffect(() => {
    if (formularioInicial === 'crm') setFormulario('crm');
  }, [formularioInicial]);
  const emAndamento = useRef(false);

  const carregar = useCallback(async () => {
    setErroCarga(null);
    const r = await resultadoSeguro(window.arthenaZap.integracoes.listar());
    if (r.ok) setEstados(r.dados);
    else setErroCarga(r.erro);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Só na montagem: o formulário inicial já foi aplicado no estado acima, então o pedido de quem abriu a tela pode ser limpo.
  useEffect(() => {
    onFormularioInicialTratado?.();
  }, []);

  /** Uma ação por vez nos cards: enquanto uma roda, os demais botões ficam travados. */
  async function executar(id: IdIntegracao, acao: AcaoCartao, tarefa: () => Promise<void>) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setOcupado({ id, acao });
    try {
      await tarefa();
    } finally {
      emAndamento.current = false;
      setOcupado(null);
    }
  }

  async function testar(id: IdIntegracao) {
    const r = await resultadoSeguro(window.arthenaZap.integracoes.testar(id));
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    const mensagem = r.dados.mensagem.trim();
    if (r.dados.ok) avisar('sucesso', mensagem || `${NOMES_INTEGRACAO[id]} funcionando.`);
    else avisar('erro', mensagem || `${NOMES_INTEGRACAO[id]} não respondeu.`);
    await carregar();
  }

  /** Liga ou desliga o link do Google Agenda. Não há conta para conectar. */
  async function mudarGoogle(ativo: boolean) {
    const r = await resultadoSeguro(window.arthenaZap.integracoes.ativar('google-agenda', ativo));
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    setEstados(r.dados);
    avisar('sucesso', ativo ? 'Google Agenda ligado.' : 'Google Agenda desligado.');
  }

  async function confirmarDesconexao(id: IdIntegracao) {
    await executar(id, 'desconectar', async () => {
      if (id === 'google-agenda') {
        await mudarGoogle(false);
        return;
      }
      const r = await resultadoSeguro(window.arthenaZap.integracoes.desconectar(id));
      if (!r.ok) {
        avisar('erro', r.erro);
        return;
      }
      setEstados(r.dados);
      avisar('sucesso', `${NOMES_INTEGRACAO[id]} desconectado.`);
    });
    setPendenteDesconexao(null);
  }

  /** Fecha o diálogo e recarrega a lista, para o status do card refletir o que foi salvo ou detectado. */
  function fecharFormulario() {
    setFormulario(null);
    void carregar();
  }

  function estadoDe(id: IdIntegracao): EstadoIntegracao {
    return estados?.find((item) => item.id === id) ?? estadoPadrao(id);
  }

  const bloqueado = ocupado !== null;
  const infoFormulario = formulario ? TITULO_FORMULARIO[formulario] : null;
  const alvoDesconexao = pendenteDesconexao;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="titulo-integracoes" data-testid="tela-integracoes">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <TituloSecao id="titulo-integracoes">Integrações</TituloSecao>
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Ligue cada ferramenta ao Arthena Hub. Tudo pode ser preenchido à mão.
          </p>
        </div>
        {onVoltar ? (
          <Button variante="fantasma" tamanho="pequeno" onClick={onVoltar}>
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Voltar
          </Button>
        ) : null}
      </div>

      {erroCarga ? (
        <EstadoErro
          mensagem={erroCarga}
          onTentar={() => void carregar()}
          testid="integracoes-erro"
          testidTentar="integracoes-tentar"
        />
      ) : null}
      {estados === null && erroCarga === null ? <CarregandoLista linhas={3} /> : null}

      {estados !== null
        ? CARTOES.map((cartao) => {
            const estado = estadoDe(cartao.id);
            const ocupadoAqui = ocupado?.id === cartao.id ? ocupado.acao : null;
            if (cartao.id === 'google-agenda') {
              return (
                <CartaoGoogleAgenda
                  key={cartao.id}
                  icone={cartao.icone}
                  descricao={cartao.descricao}
                  estado={estado}
                  bloqueado={bloqueado}
                  ocupado={ocupadoAqui}
                  onConectar={() => void executar('google-agenda', 'conectar', () => mudarGoogle(true))}
                  onDesconectar={() => setPendenteDesconexao('google-agenda')}
                />
              );
            }
            const formularioDoCard = cartao.formulario;
            return (
              <CartaoIntegracao
                key={cartao.id}
                id={cartao.id}
                icone={cartao.icone}
                descricao={cartao.descricao}
                estado={estado}
                bloqueado={bloqueado}
                ocupado={ocupadoAqui}
                onConectar={formularioDoCard ? () => setFormulario(formularioDoCard) : undefined}
                onTestar={() => void executar(cartao.id, 'testar', () => testar(cartao.id))}
                onDesconectar={() => setPendenteDesconexao(cartao.id)}
              />
            );
          })
        : null}

      <DialogoConectar
        aberto={formulario !== null}
        titulo={infoFormulario?.titulo ?? ''}
        descricao={infoFormulario?.descricao ?? ''}
        onFechar={fecharFormulario}
      >
        {formulario === 'crm' ? <FormularioCrm aoSalvo={fecharFormulario} /> : null}
      </DialogoConectar>

      <ConfirmarAcao
        aberto={alvoDesconexao !== null}
        titulo={alvoDesconexao ? `Desconectar ${NOMES_INTEGRACAO[alvoDesconexao]}?` : ''}
        descricao={alvoDesconexao ? TEXTO_DESCONEXAO[alvoDesconexao] : ''}
        textoConfirmar="Desconectar"
        perigoso
        carregando={ocupado?.acao === 'desconectar'}
        onConfirmar={() => {
          if (alvoDesconexao) void confirmarDesconexao(alvoDesconexao);
        }}
        onCancelar={() => setPendenteDesconexao(null)}
      />
    </section>
  );
}
