import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AudioLines,
  Info,
  Kanban,
  LoaderCircle,
  MessageSquarePlus,
  MessageSquareQuote,
  PanelRightClose,
  PauseCircle,
  ShieldCheck,
  Smartphone,
  Upload,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { plataformaDaConta } from '../core/contas';
import { VALOR_SEM_CRM } from '../core/crm';
import type { ContatoSemLead, Conta, EstadoPainel, PedidoAcaoRepetivel, SituacaoChipNexus } from '../core/tipos';
import { AbasSecao } from './componentes/AbasSecao';
import { BotaoConectarNumero } from './componentes/BarraContas';
import { DialogoNovaConta } from './componentes/DialogoNovaConta';
import { BotaoExtrairGrupo } from './componentes/ExtrairGrupo';
import { DialogoConversaPorNumero } from './componentes/DialogoConversaPorNumero';
import { EditorLead } from './componentes/crm/EditorLead';
import { DialogoProjetoDaConta } from './componentes/crm/DialogoProjetoDaConta';
import { ConfirmarAcao } from './componentes/ConfirmarAcao';
import { DialogoContatoSemLead } from './componentes/crm/DialogoContatoSemLead';
import type { AbaContatoSemLead } from './componentes/crm/DialogoContatoSemLead';
import { FaixaRecolhida } from './componentes/FaixaRecolhida';
import { ehModoCompacto, fecharGaveta, useLayoutPainel } from './lib/layout-painel';
import { CarregandoLista, EstadoErro, EstadoVazio } from './componentes/Estados';
import { MenuConta } from './componentes/MenuConta';
import { Rodape } from './componentes/Rodape';
import { SemResposta } from './componentes/SemResposta';
import { Button } from './componentes/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './componentes/ui/tooltip';
import { aplicarPlataformaDoTema, lembrarPlataformaDoTema, plataformaDoTema } from './lib/tema-plataforma';
import { avisar } from './lib/avisos';
import { MENSAGEM_SEM_PONTE, pontePronta, resultadoSeguro } from './ponte';
import { TelaAudios } from './telas/Audios';
import { TelaConfiguracoes } from './telas/Configuracoes';
import { TelaCrm } from './telas/Crm';
import type { PedidoCrmInterno } from './telas/Crm';
import type { IdFormulario } from './telas/Integracoes';
import { TelaRespostas } from './telas/Respostas';
import { MarcaArthena } from './componentes/Marca';
import { TelaPublicar } from '../insta/painel/telas/Publicar';
import { TelaSeguidores } from '../insta/painel/telas/Seguidores';
import { modoPausaEstaAtivo } from '../insta/nucleo/tipos';

type AbaPainelInsta = 'seguidores' | 'publicar';

const ABAS_INSTA: { id: AbaPainelInsta; rotulo: string; testid: string; icone: LucideIcon }[] = [
  { id: 'seguidores', rotulo: 'Seguidores', testid: 'aba-seguidores', icone: Users },
  { id: 'publicar', rotulo: 'Publicar', testid: 'aba-publicar', icone: Upload },
];

type AbaPainel = 'crm' | 'audios' | 'respostas';
type TelaPainel = 'principal' | 'configuracoes';

const ABAS: { id: AbaPainel; rotulo: string; testid: string; icone: LucideIcon }[] = [
  { id: 'crm', rotulo: 'CRM', testid: 'aba-crm', icone: Kanban },
  { id: 'audios', rotulo: 'Áudios', testid: 'aba-audios', icone: AudioLines },
  { id: 'respostas', rotulo: 'Respostas', testid: 'aba-respostas', icone: MessageSquareQuote },
];

function derivarConta(estado: EstadoPainel | null): { contaAtiva: Conta | null; contatoAberto: string | null } {
  if (!estado) return { contaAtiva: null, contatoAberto: null };
  const contaAtiva = estado.contas.find((conta) => conta.id === estado.contaAtivaId) ?? null;
  const contatoAberto = contaAtiva ? (estado.contatoPorConta[contaAtiva.id] ?? null) : null;
  return { contaAtiva, contatoAberto };
}

function valorDoProjeto(situacao: SituacaoChipNexus | null): string | null {
  if (situacao === null) return null;
  if (situacao.tipo === 'projeto') return situacao.id;
  if (situacao.tipo === 'sem-crm') return VALOR_SEM_CRM;
  return null;
}

function textoDaLinhaStatus(contas: Conta[], contaAtiva: Conta | null, contatoAberto: string | null): string {
  if (contas.length === 0) return 'Conecte um número para começar.';
  if (!contaAtiva) return 'Escolha uma conta na faixa à esquerda.';
  return contatoAberto ? `Conversa: ${contatoAberto}` : 'Nenhuma conversa aberta nesta conta';
}

export function App() {
  const [estado, setEstado] = useState<EstadoPainel | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [telaAtual, setTelaAtual] = useState<TelaPainel>('principal');
  const [aba, setAba] = useState<AbaPainel>('crm');
  const [abaInsta, setAbaInsta] = useState<AbaPainelInsta>('seguidores');
  const [modoPausaAtivo, setModoPausaAtivo] = useState(false);
  const [modoFocoAtivo, setModoFocoAtivo] = useState(false);
  const [recolhendo, setRecolhendo] = useState(false);
  const [pedidoCrm, setPedidoCrm] = useState<PedidoCrmInterno | null>(null);
  const [formularioInicial, setFormularioInicial] = useState<IdFormulario | null>(null);
  const [editorAberto, setEditorAberto] = useState(false);
  const [dialogoProjeto, setDialogoProjeto] = useState<
    { contaId: string; repetir: PedidoCrmInterno | null; pedido: PedidoAcaoRepetivel | null } | null
  >(null);
  const [situacaoNexus, setSituacaoNexus] = useState<SituacaoChipNexus | null>(null);
  const [contatoSemLead, setContatoSemLead] = useState<
    { contaId: string; contato: ContatoSemLead; repetir: PedidoCrmInterno | null; aba: AbaContatoSemLead } | null
  >(null);
  const [versaoCrm, setVersaoCrm] = useState(0);
  const [desvincularPendente, setDesvincularPendente] = useState<{ contaId: string; leadNome: string } | null>(null);
  const [novaContaAberta, setNovaContaAberta] = useState(false);
  const [conversaNumeroAberta, setConversaNumeroAberta] = useState(false);

  const carregarEstado = useCallback(async () => {
    setErroCarga(null);
    const r = await resultadoSeguro(window.arthenaZap.painel.estado());
    if (r.ok) setEstado(r.dados);
    else setErroCarga(r.erro);
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaZap.eventos.aoMudarEstado((novo) => setEstado(novo));
    void carregarEstado();
    return cancelarEscuta;
  }, [carregarEstado]);

  const contaAtivaId = estado?.contaAtivaId ?? null;

  // Pedido do menu de botão direito: abre a aba CRM.
  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoPedirAcaoCrm((pedido) => {
      if (pedido.contaId !== contaAtivaId) {
        avisar('info', 'Esse pedido veio de outra conta. Troque para ela e tente de novo.');
        return;
      }
      setTelaAtual('principal');
      if (pedido.tipo === 'editar') {
        setEditorAberto(true);
        return;
      }
      if (pedido.tipo === 'desvincular') {
        setDesvincularPendente({ contaId: pedido.contaId, leadNome: pedido.leadNome });
        return;
      }
      setPedidoCrm({
        tipo: pedido.tipo,
        leadId: pedido.leadId,
        leadNome: pedido.leadNome,
        colunaId: pedido.colunaId,
        colunaNome: pedido.colunaNome,
        origem: 'menu',
      });
      setAba('crm');
    });
  }, [contaAtivaId]);

  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoPedirConfiguracoes(() => setTelaAtual('configuracoes'));
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    const unsubAba = window.arthenaInsta?.eventos?.aoPedirAba?.((novaAba) => {
      if (novaAba === 'seguidores' || novaAba === 'publicar') {
        setAbaInsta(novaAba);
      }
    });
    return () => {
      unsubAba?.();
    };
  }, []);

  useEffect(() => {
    if (!pontePronta() || contaAtivaId === null) {
      setSituacaoNexus(null);
      return;
    }
    let cancelado = false;
    void resultadoSeguro(window.arthenaZap.crm.situacaoChip(contaAtivaId)).then((resultado) => {
      if (!cancelado) setSituacaoNexus(resultado.ok ? resultado.dados : null);
    });
    return () => {
      cancelado = true;
    };
  }, [contaAtivaId, versaoCrm]);

  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoPedirProjetoCrm((pedido) => {
      if (pedido.contaId !== contaAtivaId) {
        avisar('info', 'Esse pedido veio de outra conta. Troque para ela e tente de novo.');
        return;
      }
      setDialogoProjeto({
        contaId: pedido.contaId,
        repetir: pedido.tipo === null ? null : { tipo: pedido.tipo, origem: 'barra' },
        pedido: pedido.pedido,
      });
    });
  }, [contaAtivaId]);

  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoPedirContatoSemLead((pedido) => {
      if (pedido.contaId !== contaAtivaId) {
        avisar('info', 'Esse pedido veio de outra conta. Troque para ela e tente de novo.');
        return;
      }
      setContatoSemLead({
        contaId: pedido.contaId,
        contato: pedido.contato,
        repetir: pedido.tipo === null ? null : { tipo: pedido.tipo, origem: 'barra' },
        aba: 'criar',
      });
      setTelaAtual('principal');
    });
  }, [contaAtivaId]);

  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoMudarSituacaoCrm(() => setVersaoCrm((numero) => numero + 1));
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoPedirNovaConta(() => setNovaContaAberta(true));
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    return window.arthenaZap.eventos.aoPedirRespostas(() => {
      setTelaAtual('principal');
      setAba('respostas');
    });
  }, []);

  const aoReceberEstado = useCallback((novo: EstadoPainel) => setEstado(novo), []);
  const layout = useLayoutPainel();
  const compacto = ehModoCompacto(layout);

  const { contaAtiva, contatoAberto } = derivarConta(estado);
  const contas = estado?.contas ?? [];
  const ehInstagram = contaAtiva?.plataforma === 'instagram';
  const ehTelegram = contaAtiva !== null && plataformaDaConta(contaAtiva) === 'telegram';
  const plataformaTema = estado === null ? null : plataformaDoTema(contaAtiva);

  useEffect(() => {
    if (plataformaTema === null) return;
    aplicarPlataformaDoTema(plataformaTema);
    lembrarPlataformaDoTema(plataformaTema);
  }, [plataformaTema]);

  useEffect(() => {
    if (!window.arthenaInsta) return;
    let cancelado = false;
    void resultadoSeguro(window.arthenaInsta.preferencias.obter()).then((r) => {
      if (cancelado || !r.ok) return;
      setModoPausaAtivo(modoPausaEstaAtivo(r.dados));
      setModoFocoAtivo(r.dados.modoFoco === true);
    });
    const cancelar = window.arthenaInsta.eventos.aoPreferenciasMudarem((novas) => {
      setModoPausaAtivo(modoPausaEstaAtivo(novas));
      setModoFocoAtivo(novas.modoFoco === true);
    });
    return () => {
      cancelado = true;
      cancelar();
    };
  }, []);

  if (!pontePronta()) {
    return (
      <div className="app flex h-screen w-[360px] flex-col bg-background p-4 text-foreground">
        <p role="alert" className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive">
          {MENSAGEM_SEM_PONTE}
        </p>
      </div>
    );
  }

  async function recolherPainel(recolher: boolean) {
    if (recolhendo) return;
    setRecolhendo(true);
    const r = await resultadoSeguro(window.arthenaZap.painel.recolher(recolher));
    setRecolhendo(false);
    if (r.ok) setEstado(r.dados);
    else avisar('erro', r.erro);
  }

  function aoMudarAba(id: string) {
    const destino = ABAS.find((item) => item.id === id);
    if (destino) setAba(destino.id);
  }

  async function ativarModoFocoInsta(): Promise<void> {
    if (!window.arthenaInsta) return;
    // Pelo painel o Modo Foco só liga. Ligado, o ícone não faz nada: desligar só abrindo Configurações à mão.
    if (modoFocoAtivo) return;
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.salvar({ modoFoco: true }));
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    setModoFocoAtivo(true);
  }

  const contaDoDialogoProjeto =
    dialogoProjeto === null ? null : (contas.find((conta) => conta.id === dialogoProjeto.contaId) ?? null);

  function aoConcluirContato() {
    const pendente = contatoSemLead?.repetir ?? null;
    setContatoSemLead(null);
    setVersaoCrm((numero) => numero + 1);
    if (pendente !== null) {
      setAba('crm');
      setPedidoCrm({ ...pendente });
    }
  }

  function abrirIntegracoesNexus() {
    setDialogoProjeto(null);
    setContatoSemLead(null);
    setFormularioInicial('crm');
    setTelaAtual('configuracoes');
  }

  function confirmarDesvincular() {
    const pendente = desvincularPendente;
    if (pendente === null) return;
    void resultadoSeguro(window.arthenaZap.crm.desvincularContato(pendente.contaId)).then((resultado) => {
      setDesvincularPendente(null);
      if (!resultado.ok) {
        avisar('erro', resultado.erro);
        return;
      }
      avisar('sucesso', 'Contato desvinculado do lead.');
      setVersaoCrm((numero) => numero + 1);
    });
  }

  function aoSalvarProjeto() {
    const pendente = dialogoProjeto?.repetir ?? null;
    const pedidoDaPagina = dialogoProjeto?.pedido ?? null;
    const contaDaAcao = dialogoProjeto?.contaId ?? null;
    setDialogoProjeto(null);
    setVersaoCrm((numero) => numero + 1);
    if (pedidoDaPagina !== null && contaDaAcao !== null) {
      void resultadoSeguro(window.arthenaZap.crm.repetirAcaoDaPagina(contaDaAcao, pedidoDaPagina)).then((resultado) => {
        if (!resultado.ok) avisar('erro', resultado.erro);
      });
      return;
    }
    if (pendente !== null) {
      setAba('crm');
      setPedidoCrm(
        pendente.tipo === 'mover' ? { ...pendente, aviso: 'Projeto salvo. Agora escolha a etapa.' } : { ...pendente },
      );
    }
  }

  if (estado?.recolhido && !compacto) {
    return (
      <div className="app app--recolhido flex h-screen w-[52px] flex-col overflow-hidden border-l border-border bg-background text-foreground">
        <FaixaRecolhida onEstado={aoReceberEstado} />
      </div>
    );
  }

  const emConfiguracoes = telaAtual === 'configuracoes';
  const textoStatus = emConfiguracoes
    ? 'Configurações'
    : ehInstagram
      ? (contaAtiva?.usuario ? `@${contaAtiva.usuario}` : contaAtiva?.nome ?? 'Instagram')
      : ehTelegram
        ? (contaAtiva?.nome ?? 'Telegram')
        : textoDaLinhaStatus(contas, contaAtiva, contatoAberto);

  let conteudo: ReactNode;
  if (emConfiguracoes) {
    conteudo = (
      <TelaConfiguracoes
        onVoltar={() => setTelaAtual('principal')}
        formularioInicial={formularioInicial}
        onFormularioInicialTratado={() => setFormularioInicial(null)}
      />
    );
  } else if (erroCarga && !estado) {
    conteudo = <EstadoErro mensagem={erroCarga} onTentar={() => void carregarEstado()} testid="erro-carga-painel" />;
  } else if (!estado) {
    conteudo = (
      <div className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          Carregando o painel...
        </p>
        <CarregandoLista linhas={2} />
      </div>
    );
  } else if (!contaAtiva) {
    conteudo =
      contas.length === 0 ? (
        <EstadoVazio
          icone={Smartphone}
          titulo="Conecte um número para começar."
          texto="Cada número tem os próprios dados e sessão do WhatsApp. Eles não se misturam."
          acao={<BotaoConectarNumero testid="botao-conectar-vazio" variante="primario" tamanho="grande" />}
        />
      ) : (
        <EstadoVazio icone={Smartphone} titulo="Escolha uma conta na faixa à esquerda." />
      );
  } else if (ehInstagram) {
    conteudo = (
      <div
        key={abaInsta}
        role="tabpanel"
        id={`painel-insta-${abaInsta}`}
        aria-labelledby={`aba-insta-${abaInsta}`}
        className="flex min-w-0 flex-col gap-3 motion-safe:animate-[entrada-painel_220ms_ease-out]"
      >
        {abaInsta === 'seguidores' ? <TelaSeguidores contaId={contaAtiva.id} /> : null}
        {abaInsta === 'publicar' ? <TelaPublicar contaId={contaAtiva.id} /> : null}
      </div>
    );
  } else if (ehTelegram) {
    conteudo = (
      <div
        key={aba}
        role="tabpanel"
        id={`painel-${aba}`}
        aria-labelledby={`aba-${aba}`}
        className="flex min-w-0 flex-col gap-3 motion-safe:animate-[entrada-painel_220ms_ease-out]"
      >
        <EstadoVazio
          icone={Info}
          titulo="Sem recursos para este canal"
          texto="Estas abas não funcionam na conta do Telegram. Para conversar, use a página ao lado."
        />
      </div>
    );
  } else {
    conteudo = (
      <div
        key={aba}
        role="tabpanel"
        id={`painel-${aba}`}
        aria-labelledby={`aba-${aba}`}
        className="flex min-w-0 flex-col gap-3 motion-safe:animate-[entrada-painel_220ms_ease-out]"
      >
        {aba === 'crm' ? (
          <TelaCrm
            key={versaoCrm}
            contaId={contaAtiva.id}
            contatoAberto={contatoAberto}
            pedido={pedidoCrm}
            nomeProjeto={situacaoNexus?.tipo === 'projeto' ? situacaoNexus.nome : null}
            onPedidoTratado={() => setPedidoCrm(null)}
            onAbrirProjeto={(repetir) => setDialogoProjeto({ contaId: contaAtiva.id, repetir, pedido: null })}
            onContatoSemLead={(repetir, contato, abaInicial) =>
              setContatoSemLead({ contaId: contaAtiva.id, contato, repetir, aba: abaInicial })
            }
          />
        ) : null}
        {aba === 'audios' ? <TelaAudios contaId={contaAtiva.id} contatoAberto={contatoAberto} /> : null}
        {aba === 'respostas' ? <TelaRespostas /> : null}
      </div>
    );
  }

  return (
    <div className="app flex h-screen w-[360px] max-w-full flex-col overflow-hidden border-l border-border bg-background text-foreground">
      <DialogoNovaConta
        aberto={novaContaAberta}
        contas={contas}
        onFechar={() => setNovaContaAberta(false)}
        onConectada={aoReceberEstado}
      />
      <DialogoConversaPorNumero
        aberto={conversaNumeroAberta}
        contas={contas}
        contaAtivaId={contaAtivaId}
        onFechar={() => setConversaNumeroAberta(false)}
      />
      <header
        data-testid="cabecalho-app"
        className="vidro flex h-12 shrink-0 items-center gap-2 border-b border-border pr-1.5 pl-3"
      >
        <MarcaArthena tamanho={22} className="shrink-0 rounded-[5px]" />
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground" data-testid="conversa-atual">
              {textoStatus}
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">
            {textoStatus}
          </TooltipContent>
        </Tooltip>
        <div className="flex shrink-0 items-center gap-0.5">
          {contaAtiva && !emConfiguracoes ? (
            <MenuConta
              key={contaAtiva.id}
              conta={contaAtiva}
              onEstado={aoReceberEstado}
              aoPublicar={ehInstagram ? () => setAbaInsta('publicar') : undefined}
            />
          ) : null}
          {ehInstagram && !emConfiguracoes ? (
            <>
              <Button
                variante="fantasma"
                tamanho="icone"
                data-testid="botao-modo-foco-insta"
                aria-label={modoFocoAtivo ? 'Modo Foco ligado' : 'Ligar Modo Foco (esconder Feed e Reels)'}
                title={modoFocoAtivo ? 'Modo Foco ligado' : 'Ligar Modo Foco (esconder Feed e Reels)'}
                className={modoFocoAtivo ? 'bg-emerald-500/15 text-emerald-400 hover:text-emerald-300' : 'text-muted-foreground'}
                onClick={() => void ativarModoFocoInsta()}
              >
                <ShieldCheck className="size-4" />
              </Button>
            </>
          ) : null}
          {contaAtiva && plataformaDaConta(contaAtiva) === 'whatsapp' && !emConfiguracoes ? (
            <Button
              variante="fantasma"
              tamanho="icone"
              data-testid="botao-nova-conversa-numero"
              aria-label="Nova conversa por número"
              title="Nova conversa por número"
              onClick={() => setConversaNumeroAberta(true)}
            >
              <MessageSquarePlus />
            </Button>
          ) : null}
          {contaAtiva && plataformaDaConta(contaAtiva) === 'whatsapp' && !emConfiguracoes ? (
            <BotaoExtrairGrupo contaId={contaAtiva.id} />
          ) : null}
          {contas.length > 0 && !emConfiguracoes ? (
            <Button
              variante="fantasma"
              tamanho="icone"
              data-testid="botao-modo-pausa"
              aria-label={modoPausaAtivo ? 'Modo Pausa ativo (silenciado). Clique para desativar.' : 'Ativar Modo Pausa (silenciar avisos de todas as contas)'}
              title={modoPausaAtivo ? 'Modo Pausa ativo (silenciado). Clique para desativar.' : 'Ativar Modo Pausa (silenciar avisos de todas as contas)'}
              className={modoPausaAtivo ? 'bg-amber-500/15 text-amber-400 hover:text-amber-300' : 'text-muted-foreground'}
              onClick={async () => {
                if (!window.arthenaInsta) return;
                const novo = !modoPausaAtivo;
                const r = await resultadoSeguro(window.arthenaInsta.preferencias.salvar({ modoPausa: novo, modoPausaAte: null }));
                if (!r.ok) {
                  avisar('erro', r.erro);
                  return;
                }
                setModoPausaAtivo(novo);
                avisar(novo ? 'info' : 'sucesso', novo ? 'Modo Pausa ativado: notificações silenciadas.' : 'Modo Pausa desativado.');
              }}
            >
              <PauseCircle className="size-4" />
            </Button>
          ) : null}
          <Button
            variante="fantasma"
            tamanho="icone"
            data-testid="botao-recolher"
            aria-label={compacto ? 'Fechar painel' : 'Recolher painel'}
            title={compacto ? 'Fechar painel' : 'Recolher painel'}
            carregando={recolhendo}
            onClick={() => (compacto ? fecharGaveta() : void recolherPainel(true))}
          >
            {recolhendo ? null : <PanelRightClose />}
          </Button>
        </div>
      </header>

      {contas.some((conta) => plataformaDaConta(conta) === 'whatsapp') && !emConfiguracoes ? (
        <div className="shrink-0 px-3 pt-2.5">
          <SemResposta contas={contas} />
        </div>
      ) : null}

      {contaAtiva && !emConfiguracoes ? (
        ehInstagram ? (
          <>
            {!contaAtiva.logada && !contaAtiva.usuario ? (
              <p
                data-testid="dica-login"
                className="mx-3 mt-2.5 flex shrink-0 gap-2 rounded-[var(--radius)] border border-border bg-secondary/40 px-3 py-2.5 text-[12.5px] leading-snug"
              >
                <Info className="mt-0.5 size-3.5 shrink-0 text-pink-400" aria-hidden="true" />
                <span>Entre na sua conta do Instagram na área ao lado. Depois do login, as ferramentas ficam disponíveis.</span>
              </p>
            ) : null}
            <div className="shrink-0 px-3 pt-2.5 pb-2">
              <div className="mx-auto max-w-[270px]">
                <AbasSecao
                  itens={ABAS_INSTA}
                  ativa={abaInsta}
                  onMudar={(proxima) => setAbaInsta(proxima as AbaPainelInsta)}
                  rotuloGrupo="Seções do Instagram"
                />
              </div>
            </div>
          </>
        ) : (
          <div className="shrink-0 px-3 pt-2.5 pb-2">
            <AbasSecao itens={ABAS} ativa={aba} onMudar={aoMudarAba} rotuloGrupo="Seções do painel" />
          </div>
        )
      ) : null}

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-3 pb-4">{conteudo}</main>
      <Rodape />
      {editorAberto && contaAtiva ? (
        <EditorLead
          key={contaAtiva.id}
          contaId={contaAtiva.id}
          onFechar={() => setEditorAberto(false)}
          onAbrirProjeto={() => {
            setEditorAberto(false);
            setDialogoProjeto({ contaId: contaAtiva.id, repetir: null, pedido: null });
          }}
          onContatoSemLead={(contato, abaInicial) => {
            setEditorAberto(false);
            setContatoSemLead({ contaId: contaAtiva.id, contato, repetir: null, aba: abaInicial });
          }}
        />
      ) : null}
      {dialogoProjeto !== null && contaDoDialogoProjeto !== null ? (
        <DialogoProjetoDaConta
          key={dialogoProjeto.contaId}
          contaId={dialogoProjeto.contaId}
          nomeDaConta={contaDoDialogoProjeto.nome}
          corDaConta={contaDoDialogoProjeto.cor}
          atual={valorDoProjeto(situacaoNexus)}
          onFechar={() => setDialogoProjeto(null)}
          onSalvo={() => aoSalvarProjeto()}
          onAbrirIntegracoes={abrirIntegracoesNexus}
        />
      ) : null}
      <ConfirmarAcao
        aberto={desvincularPendente !== null}
        titulo={desvincularPendente === null ? '' : `Desvincular ${desvincularPendente.leadNome} deste contato?`}
        descricao="Só o vínculo da conversa com o lead é desfeito. O lead continua no Nexus e nada é enviado no WhatsApp."
        textoConfirmar="Desvincular"
        onConfirmar={() => confirmarDesvincular()}
        onCancelar={() => setDesvincularPendente(null)}
      />
      {contatoSemLead !== null ? (
        <DialogoContatoSemLead
          key={`${contatoSemLead.contaId}-${contatoSemLead.contato.chave}`}
          contaId={contatoSemLead.contaId}
          contato={contatoSemLead.contato}
          abaInicial={contatoSemLead.aba}
          onFechar={() => setContatoSemLead(null)}
          onConcluido={() => aoConcluirContato()}
          onAbrirIntegracoes={abrirIntegracoesNexus}
        />
      ) : null}
    </div>
  );
}
