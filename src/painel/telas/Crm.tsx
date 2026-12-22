import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Kanban,
  MessageSquare,
  Plus,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { EXPRESSAO_EMAIL } from '../../core/crm';
import type { ColunaCrm, ContaId, ContatoSemLead, LeadCrm, PedidoMenuCrm } from '../../core/tipos';
import { CampoTexto } from '../componentes/CampoTexto';
import { EstadoErro, EstadoVazio } from '../componentes/Estados';
import { CartaoLuz } from '../componentes/efeitos/cartao-luz';
import { Badge } from '../componentes/ui/badge';
import { Button } from '../componentes/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../componentes/ui/dialog';
import type { AbaContatoSemLead } from '../componentes/crm/DialogoContatoSemLead';
import { DialogoDetalheLead } from '../componentes/crm/DialogoDetalheLead';
import { filtrarLeadsDoKanban } from '../componentes/crm/modelo-crm';
import { avisar } from '../lib/avisos';
import { cn } from '../lib/utils';
import { resultadoSeguro } from '../ponte';

type TipoDialogoCrm = Exclude<PedidoMenuCrm['tipo'], 'editar' | 'desvincular'>;

export type PedidoCrmInterno =
  | (Omit<PedidoMenuCrm, 'contaId' | 'tipo'> & { tipo: TipoDialogoCrm; origem: 'menu'; aviso?: string })
  | { tipo: TipoDialogoCrm; origem: 'barra'; aviso?: string };

interface PropsTelaCrm {
  contaId: ContaId;
  contatoAberto: string | null;
  nomeProjeto?: string | null;
  pedido?: PedidoCrmInterno | null;
  onPedidoTratado?(): void;
  onAbrirProjeto(repetir: PedidoCrmInterno | null): void;
  onContatoSemLead?(repetir: PedidoCrmInterno | null, contato: ContatoSemLead, aba: AbaContatoSemLead): void;
}

const formatadorMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function formatarTelefoneCurto(telefone: string | null): string {
  if (!telefone) return 'Sem telefone';
  const digitos = telefone.replace(/\D/g, '');
  const local = digitos.startsWith('55') && digitos.length >= 12 ? digitos.slice(2) : digitos;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return telefone;
}

/** Etapa que mostra o lead: a dele, ou a primeira do funil quando a etapa dele não existe mais. */
function etapaDoLead(lead: LeadCrm, colunas: ColunaCrm[]): string | null {
  if (lead.colunaId !== null && colunas.some((coluna) => coluna.id === lead.colunaId)) {
    return lead.colunaId;
  }
  return colunas[0]?.id ?? null;
}

/**
 * Id do primeiro card, de cima para baixo, que fica abaixo do ponteiro. O card que está sendo arrastado não conta.
 * Null quando o ponteiro está abaixo do último card: a soltura vai para o fim da etapa.
 */
function cartaoAbaixoDoPonteiro(lista: HTMLElement, y: number, idArrastado: string): string | null {
  for (const cartao of Array.from(lista.querySelectorAll<HTMLElement>('[data-lead-id]'))) {
    const id = cartao.dataset.leadId;
    if (id === undefined || id === idArrastado) {
      continue;
    }
    const caixa = cartao.getBoundingClientRect();
    if (y < caixa.top + caixa.height / 2) {
      return id;
    }
  }
  return null;
}

/** Linha que mostra onde o card cai. Fica fora do fluxo do layout, para os cards não saltarem enquanto são arrastados. */
function LinhaDeSoltura({ posicao }: { posicao: 'topo' | 'fundo' }) {
  return (
    <span
      aria-hidden="true"
      data-testid="crm-ponto-soltura"
      className={cn(
        'pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-primary shadow-[0_0_8px_var(--brilho)]',
        posicao === 'topo' ? '-top-[5px]' : '-bottom-[5px]',
      )}
    />
  );
}

/**
 * Kanban de cada conta, guardado enquanto o app estiver aberto. Ao voltar para a aba, colunas e leads aparecem na
 * hora e a lista é atualizada por trás.
 */
const quadrosGuardados = new Map<string, { colunas: ColunaCrm[]; leads: LeadCrm[]; total?: number }>();

export function TelaCrm({ contaId, contatoAberto, nomeProjeto, onAbrirProjeto }: PropsTelaCrm) {
  const [colunas, setColunas] = useState<ColunaCrm[]>(() => quadrosGuardados.get(contaId)?.colunas ?? []);
  const [leads, setLeads] = useState<LeadCrm[]>(() => quadrosGuardados.get(contaId)?.leads ?? []);
  const [carregando, setCarregando] = useState(() => !quadrosGuardados.has(contaId));
  // Total de leads do projeto (quando o Nexus informa): acima do que veio, a lista foi cortada.
  const [totalDoProjeto, setTotalDoProjeto] = useState<number | null>(() => quadrosGuardados.get(contaId)?.total ?? null);
  const [atualizando, setAtualizando] = useState(false);
  const [erro, setErro] = useState<{ mensagem: string; codigo: string | null } | null>(null);
  const [busca, setBusca] = useState('');
  // Uma etapa por vez: índice da coluna que aparece na tela.
  const [indiceColuna, setIndiceColuna] = useState(0);
  // Card aberto no detalhe: guardado pelo id, para o detalhe mostrar sempre os dados atuais da lista.
  const [leadAbertoId, setLeadAbertoId] = useState<string | null>(null);
  // Arrastar um card dentro da etapa: o card em movimento e onde ele cai (id do card de baixo, ou null = fim).
  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  const [alvoSoltura, setAlvoSoltura] = useState<{ leadId: string | null } | null>(null);
  // Mesmos valores em ref: o evento de soltar lê o último estado sem esperar a tela redesenhar.
  const arrastandoRef = useRef<string | null>(null);
  const alvoRef = useRef<{ leadId: string | null } | null>(null);

  // Contato aberto na conversa atual do WhatsApp (para pré-preencher criação ou destacar card)
  const [leadConversaId, setLeadConversaId] = useState<string | null>(null);
  const [contatoSemLeadAtual, setContatoSemLeadAtual] = useState<ContatoSemLead | null>(null);
  const conversasVistasRef = useRef(new Map<string, { leadId: string | null; contato: typeof contatoSemLeadAtual }>());
  const [avisoConversa, setAvisoConversa] = useState<string | null>(null);
  const [versaoConversa, setVersaoConversa] = useState(0);

  // Modal de criar lead direto numa coluna
  const [colunaCriacaoId, setColunaCriacaoId] = useState<string | null>(null);
  const [nomeNovo, setNomeNovo] = useState('');
  const [telefoneNovo, setTelefoneNovo] = useState('');
  const [emailNovo, setEmailNovo] = useState('');
  const [criandoDaConversa, setCriandoDaConversa] = useState(false);
  const [tentouCriar, setTentouCriar] = useState(false);
  const [criando, setCriando] = useState(false);

  const [movendoLeadId, setMovendoLeadId] = useState<string | null>(null);
  // Conta que a tela mostra agora: resposta de uma conta anterior não mexe no quadro de outra.
  const contaAtualRef = useRef(contaId);

  const carregarQuadro = useCallback(
    async (forcarAtualizacao = false) => {
      const conta = contaId;
      if (forcarAtualizacao) setAtualizando(true);
      setErro(null);

      const resultado = await resultadoSeguro(window.arthenaZap.crm.quadroKanban(conta, { atualizar: forcarAtualizacao }));
      if (resultado.ok) {
        quadrosGuardados.set(conta, { colunas: resultado.dados.colunas, leads: resultado.dados.leads, total: resultado.dados.total });
      }
      if (contaAtualRef.current !== conta) return;
      setCarregando(false);
      setAtualizando(false);

      if (!resultado.ok) {
        setErro({ mensagem: resultado.erro, codigo: resultado.codigo ?? null });
        return;
      }
      setColunas(resultado.dados.colunas);
      setLeads(resultado.dados.leads);
      setTotalDoProjeto(resultado.dados.total ?? null);
    },
    [contaId],
  );

  useEffect(() => {
    contaAtualRef.current = contaId;
    // Mostra o que já estava guardado da conta e atualiza por trás, sem a tela de carregamento.
    const guardado = quadrosGuardados.get(contaId);
    setColunas(guardado?.colunas ?? []);
    setLeads(guardado?.leads ?? []);
    setTotalDoProjeto(guardado?.total ?? null);
    setCarregando(guardado === undefined);
    setAtualizando(false);
    setErro(null);
    setIndiceColuna(0);
    setLeadAbertoId(null);
    arrastandoRef.current = null;
    alvoRef.current = null;
    setArrastandoId(null);
    setAlvoSoltura(null);
    setMovendoLeadId(null);
    void carregarQuadro(false);
  }, [carregarQuadro, contaId]);

  // Lê de forma leve o contato aberto no WhatsApp: se já está no Kanban, ou o que pré-preenche o "+ Criar lead".
  useEffect(() => {
    // Sem esperar a resposta, some o contato da conversa anterior: nada de nome antigo no formulário.
    setLeadConversaId(null);
    setContatoSemLeadAtual(null);
    setAvisoConversa(null);
    if (contatoAberto === null) {
      return;
    }
    // Conversa já consultada: mostra a resposta guardada na hora e só confirma por trás.
    const chaveCache = `${contaId}|${contatoAberto}`;
    const guardado = conversasVistasRef.current.get(chaveCache);
    if (guardado !== undefined) {
      setLeadConversaId(guardado.leadId);
      setContatoSemLeadAtual(guardado.contato);
    }
    let ativo = true;
    void resultadoSeguro(window.arthenaZap.crm.leadDaConversa(contaId)).then((r) => {
      if (!ativo || !r.ok) return;
      const leadId = r.dados.situacao === 'encontrado' && r.dados.lead ? r.dados.lead.id : null;
      const semLeadAtual = leadId === null && r.dados.situacao !== 'grupo' ? (r.dados.contato ?? null) : null;
      conversasVistasRef.current.set(chaveCache, { leadId, contato: semLeadAtual });
      setLeadConversaId(leadId);
      setContatoSemLeadAtual(semLeadAtual);
      if (leadId !== null) {
        return;
      } else if (r.dados.situacao === 'grupo') {
        // Grupo não é contato único: sem sugestão de lead, só o aviso.
        setAvisoConversa(r.dados.mensagem);
      }
    });
    return () => {
      ativo = false;
    };
  }, [contaId, contatoAberto, leads.length, versaoConversa]);

  const leadsFiltrados = useMemo(() => filtrarLeadsDoKanban(leads, busca), [leads, busca]);

  const leadsPorColuna = useMemo(() => {
    const mapa = new Map<string, LeadCrm[]>();
    for (const coluna of colunas) {
      mapa.set(coluna.id, []);
    }
    for (const lead of leadsFiltrados) {
      const destinoId = etapaDoLead(lead, colunas);
      if (destinoId !== null) {
        mapa.get(destinoId)?.push(lead);
      }
    }
    return mapa;
  }, [colunas, leadsFiltrados]);

  // Coluna que aparece: a apontada pelo índice (ou a última, se o funil encolheu).
  const indiceAtual = colunas.length === 0 ? 0 : Math.min(indiceColuna, colunas.length - 1);
  const colunaAtual: ColunaCrm | undefined = colunas[indiceAtual];
  const itensDaColuna: LeadCrm[] = colunaAtual !== undefined ? (leadsPorColuna.get(colunaAtual.id) ?? []) : [];
  const colunaAnterior: ColunaCrm | null = indiceAtual > 0 ? colunas[indiceAtual - 1] : null;
  const proximaColuna: ColunaCrm | null = indiceAtual < colunas.length - 1 ? colunas[indiceAtual + 1] : null;
  const leadDoDialogo: LeadCrm | null =
    leadAbertoId === null ? null : (leads.find((lead) => lead.id === leadAbertoId) ?? null);

  function abrirCriarNaColuna(colunaId: string): void {
    setColunaCriacaoId(colunaId);
    setTentouCriar(false);
    // Com a conversa aberta sem lead, o formulário já vem com o nome e o telefone do contato dela.
    setCriandoDaConversa(contatoSemLeadAtual !== null);
    setNomeNovo(contatoSemLeadAtual?.nome ?? '');
    setTelefoneNovo(contatoSemLeadAtual?.telefone ?? '');
    setEmailNovo('');
  }

  async function salvarNovoLead(): Promise<void> {
    if (colunaCriacaoId === null || criando) return;
    setTentouCriar(true);
    const digitos = telefoneNovo.replace(/\D/g, '');
    const emailLimpo = emailNovo.trim();
    if (nomeNovo.trim() === '' || digitos.length < 8) return;
    if (emailLimpo !== '' && !EXPRESSAO_EMAIL.test(emailLimpo)) return;

    // Mesmo número da conversa (ou conversa sem número visível): o lead liga também as chaves dela (@lid e nome).
    const conversa =
      criandoDaConversa &&
      contatoSemLeadAtual !== null &&
      (contatoSemLeadAtual.telefone === null || contatoSemLeadAtual.telefone.replace(/\D/g, '') === digitos)
        ? contatoSemLeadAtual
        : null;
    const chaveTelefone = `tel:${digitos}`;
    const chave = conversa !== null && conversa.chave !== '' ? conversa.chave : chaveTelefone;
    const chaves = conversa !== null ? [...new Set([...conversa.chaves, chaveTelefone])] : [chaveTelefone];

    setCriando(true);
    const r = await resultadoSeguro(
      window.arthenaZap.crm.criarLead(contaId, {
        chave,
        chaves,
        nome: nomeNovo.trim(),
        telefone: digitos,
        email: emailLimpo !== '' ? emailLimpo : undefined,
        colunaId: colunaCriacaoId,
      }),
    );
    setCriando(false);

    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    avisar('sucesso', 'Lead adicionado na coluna.');
    setColunaCriacaoId(null);
    void carregarQuadro(true);
    // O lead recém-criado já é o da conversa: o card passa a mostrar "Aberta".
    setVersaoConversa((numero) => numero + 1);
  }

  async function moverLead(lead: LeadCrm, novaColunaId: string): Promise<void> {
    if (movendoLeadId !== null || lead.colunaId === novaColunaId) return;
    setMovendoLeadId(lead.id);
    // Atualização otimista imediata na coluna
    const anterior = leads;
    const novaColuna = colunas.find((c) => c.id === novaColunaId);
    atualizarLeads((atuais) =>
      atuais.map((item) =>
        item.id === lead.id ? { ...item, colunaId: novaColunaId, colunaNome: novaColuna?.nome ?? item.colunaNome } : item,
      ),
    );

    const r = await resultadoSeguro(window.arthenaZap.crm.mover(contaId, lead.id, novaColunaId));
    setMovendoLeadId(null);
    // Conta trocada durante o envio: não mexe na lista da conta que está na tela agora.
    if (contaAtualRef.current !== contaId) return;
    if (!r.ok) {
      atualizarLeads(() => anterior);
      avisar('erro', r.erro);
      return;
    }
    avisar('sucesso', `Movido para ${novaColuna?.nome ?? 'nova etapa'}.`);
  }

  /** Troca a lista de leads da tela e guarda a mesma lista no quadro desta conta, para a tela abrir com ela da próxima vez. */
  function atualizarLeads(transformar: (atuais: LeadCrm[]) => LeadCrm[]): void {
    setLeads((atuais) => {
      const proximos = transformar(atuais);
      const conta = contaAtualRef.current;
      const guardado = quadrosGuardados.get(conta);
      if (guardado !== undefined) {
        quadrosGuardados.set(conta, { ...guardado, leads: proximos });
      }
      return proximos;
    });
  }

  /** Só mexe na linha de soltura quando o alvo muda: evento de arrastar dispara o tempo todo. */
  function definirAlvo(alvo: { leadId: string | null } | null): void {
    const atual = alvoRef.current;
    if (atual === alvo || (atual !== null && alvo !== null && atual.leadId === alvo.leadId)) {
      return;
    }
    alvoRef.current = alvo;
    setAlvoSoltura(alvo);
  }

  function limparArrasto(): void {
    arrastandoRef.current = null;
    alvoRef.current = null;
    setArrastandoId(null);
    setAlvoSoltura(null);
  }

  /**
   * Muda a posição de um card dentro da etapa: ele cai antes do card de baixo, ou no fim. A ordem da etapa inteira
   * (com ou sem filtro) vai para o servidor, que guarda neste computador (o Nexus não tem posição de card).
   */
  async function reordenarNaEtapa(coluna: ColunaCrm, idArrastado: string, alvoId: string | null): Promise<void> {
    const ordemAtual = leads.filter((lead) => etapaDoLead(lead, colunas) === coluna.id).map((lead) => lead.id);
    const semArrastado = ordemAtual.filter((id) => id !== idArrastado);
    const posicaoAlvo = alvoId === null ? -1 : semArrastado.indexOf(alvoId);
    const novaOrdem =
      posicaoAlvo < 0
        ? [...semArrastado, idArrastado]
        : [...semArrastado.slice(0, posicaoAlvo), idArrastado, ...semArrastado.slice(posicaoAlvo)];
    if (novaOrdem.join('\n') === ordemAtual.join('\n')) {
      return;
    }

    const conta = contaId;
    const anterior = leads;
    const porId = new Map(leads.map((lead) => [lead.id, lead] as const));
    const dessaEtapa = novaOrdem.map((id) => porId.get(id)).filter((lead): lead is LeadCrm => lead !== undefined);
    atualizarLeads((atuais) => [...atuais.filter((lead) => etapaDoLead(lead, colunas) !== coluna.id), ...dessaEtapa]);

    const resultado = await resultadoSeguro(window.arthenaZap.crm.ordenarColuna(conta, coluna.id, novaOrdem));
    if (!resultado.ok && contaAtualRef.current === conta) {
      atualizarLeads(() => anterior);
      avisar('erro', resultado.erro);
    }
  }

  /** Dados de um lead que o detalhe gravou no Nexus (etapa, contato, etiquetas): o card da lista acompanha. */
  function aoAtualizarLead(atualizado: LeadCrm): void {
    // Sem nome na resposta, a ficha não foi relida depois da gravação: não mostra card vazio, recarrega o quadro.
    if (atualizado.nome === '') {
      void carregarQuadro(true);
      return;
    }
    atualizarLeads((atuais) => atuais.map((item) => (item.id === atualizado.id ? atualizado : item)));
  }

  async function abrirConversaDoLead(lead: LeadCrm): Promise<void> {
    if (!lead.telefone) return;
    const r = await resultadoSeguro(
      window.arthenaZap.conversas.abrirPorNumero({ contaId, numero: lead.telefone }),
    );
    if (!r.ok) avisar('erro', r.erro);
  }

  async function abrirConfiguracoesCrm(): Promise<void> {
    const r = await resultadoSeguro(window.arthenaZap.painel.abrirConfiguracoes());
    if (!r.ok) avisar('erro', r.erro);
  }

  const digitosNovo = telefoneNovo.replace(/\D/g, '');
  const erroNome = tentouCriar && nomeNovo.trim() === '' ? 'Informe o nome do lead.' : null;
  const erroTelefone = tentouCriar && digitosNovo.length < 8 ? 'Informe o telefone com DDD.' : null;
  const erroEmail =
    tentouCriar && emailNovo.trim() !== '' && !EXPRESSAO_EMAIL.test(emailNovo.trim()) ? 'E-mail inválido.' : null;

  return (
    <section data-testid="painel-crm" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2 rounded-[var(--radius)] border border-border bg-card/60 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Kanban className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="flex min-w-0 flex-col">
            <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Projeto ativo</span>
            <span className="truncate text-[12.5px] font-semibold text-foreground" data-testid="crm-projeto-atual">
              {nomeProjeto ?? 'Selecionar projeto'}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variante="fantasma"
            tamanho="icone"
            carregando={atualizando}
            disabled={carregando || atualizando}
            onClick={() => void carregarQuadro(true)}
            title="Atualizar Kanban"
            aria-label="Atualizar Kanban"
            data-testid="crm-atualizar-kanban"
          >
            {atualizando ? null : <RefreshCw className="size-3.5" />}
          </Button>
          <Button
            variante="secundario"
            tamanho="pequeno"
            onClick={() => onAbrirProjeto(null)}
            className="h-7 px-2.5 text-[11.5px]"
            data-testid="crm-trocar-projeto"
          >
            Projetos
          </Button>
        </div>
      </div>

      {carregando ? (
        <CartaoLuz className="p-4 text-[12.5px] text-muted-foreground">Carregando colunas do Kanban…</CartaoLuz>
      ) : erro !== null ? (
        erro.codigo === 'SEM_PROJETO' ? (
          <CartaoLuz className="p-4" data-testid="crm-status">
            <EstadoVazio
              className="px-2 py-4"
              icone={Kanban}
              titulo="Escolha um projeto para ver o Kanban."
              texto="Selecione o projeto do Nexus desta conta para abrir as colunas e criar leads."
              acao={
                <Button variante="primario" tamanho="pequeno" onClick={() => onAbrirProjeto(null)} data-testid="crm-escolher-projeto">
                  Escolher projeto
                </Button>
              }
            />
          </CartaoLuz>
        ) : erro.codigo === 'SEM_CONFIGURACAO' || erro.codigo === 'TOKEN_RECUSADO' ? (
          <CartaoLuz className="p-4" data-testid="crm-status">
            <EstadoVazio
              className="px-2 py-4"
              icone={Settings}
              titulo="Conecte o CRM em Configurações."
              texto={erro.mensagem}
              acao={
                <Button variante="primario" tamanho="pequeno" onClick={() => void abrirConfiguracoesCrm()} data-testid="crm-abrir-configuracoes">
                  Abrir Configurações
                </Button>
              }
            />
          </CartaoLuz>
        ) : (
          <EstadoErro mensagem={erro.mensagem} onTentar={() => void carregarQuadro(true)} testid="crm-status" testidTentar="crm-tentar-novo" />
        )
      ) : colunas.length === 0 ? (
        <CartaoLuz className="p-4">
          <EstadoVazio
            className="px-2 py-4"
            icone={Kanban}
            titulo="Este projeto ainda não tem colunas no funil."
            texto="Crie as etapas do funil no Nexus ou troque de projeto acima."
          />
        </CartaoLuz>
      ) : (
        <>
          {contatoAberto !== null && avisoConversa === null ? (
            // Altura fixa: o quadro abaixo não se mexe enquanto a conversa é consultada.
            <div
              className="flex h-[52px] shrink-0 items-center justify-between gap-2 rounded-[var(--radius)] border border-primary/30 bg-primary/8 px-3 py-2"
              data-testid="crm-sugestao-conversa"
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[12px] font-medium text-foreground">{contatoAberto}</span>
                <span className="text-[11px] text-muted-foreground">
                  {contatoSemLeadAtual !== null ? 'Ainda não está neste Kanban' : leadConversaId !== null ? 'Já tem lead no CRM' : 'Consultando o CRM...'}
                </span>
              </div>
              {contatoSemLeadAtual !== null ? (
              <Button
                variante="primario"
                tamanho="pequeno"
                onClick={() => abrirCriarNaColuna(colunas[0].id)}
                data-testid="crm-criar-lead-conversa"
              >
                <Plus className="size-3.5" />
                Criar lead
              </Button>
              ) : null}
            </div>
          ) : null}

          {totalDoProjeto !== null && totalDoProjeto > leads.length ? (
            <p className="rounded-[var(--radius)] border border-border bg-card/60 px-3 py-2 text-[12px] text-muted-foreground" data-testid="crm-lista-cortada">
              Mostrando {leads.length.toLocaleString('pt-BR')} de {totalDoProjeto.toLocaleString('pt-BR')} leads do projeto. Para achar um lead que não aparece, abra a conversa dele ou busque no Nexus.
            </p>
          ) : null}

          {avisoConversa !== null ? (
            <div
              className="rounded-[var(--radius)] border border-border bg-card/60 px-3 py-2 text-[12px] text-muted-foreground"
              data-testid="crm-aviso-conversa"
            >
              {avisoConversa}
            </div>
          ) : null}

          <CampoTexto
            id="crm-busca-kanban"
            data-testid="crm-busca-kanban"
            rotulo="Filtrar no Kanban"
            placeholder="Nome, telefone ou etiqueta…"
            valor={busca}
            onChange={setBusca}
          />

          <div className="flex items-center justify-between gap-2" data-testid="crm-navegar-etapas">
            <Button
              variante="secundario"
              tamanho="icone"
              disabled={indiceAtual === 0}
              onClick={() => setIndiceColuna(indiceAtual - 1)}
              title="Etapa anterior"
              aria-label="Etapa anterior"
              data-testid="crm-etapa-anterior"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5 text-center">
              <span className="max-w-full truncate text-[13px] font-semibold text-foreground" data-testid="crm-etapa-atual">
                {colunaAtual?.nome}
              </span>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {itensDaColuna.length} {itensDaColuna.length === 1 ? 'lead' : 'leads'} · {indiceAtual + 1} de {colunas.length}
              </span>
            </div>
            <Button
              variante="secundario"
              tamanho="icone"
              disabled={indiceAtual >= colunas.length - 1}
              onClick={() => setIndiceColuna(indiceAtual + 1)}
              title="Próxima etapa"
              aria-label="Próxima etapa"
              data-testid="crm-etapa-proxima"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-0.5" role="tablist" aria-label="Etapas do funil">
            {colunas.map((coluna, indice) => {
              const ativa = indice === indiceAtual;
              return (
                <button
                  key={coluna.id}
                  type="button"
                  role="tab"
                  aria-selected={ativa}
                  aria-label={`Etapa ${indice + 1}: ${coluna.nome}`}
                  title={coluna.nome}
                  onClick={() => setIndiceColuna(indice)}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full"
                >
                  <span
                    className={cn(
                      'block size-2 rounded-full transition-colors',
                      ativa ? 'scale-125 bg-primary' : 'bg-muted-foreground/40 hover:bg-muted-foreground',
                    )}
                  />
                </button>
              );
            })}
          </div>

          {colunaAtual !== undefined ? (
            <div
              key={colunaAtual.id}
              data-coluna-id={colunaAtual.id}
              data-testid={`crm-coluna-${colunaAtual.id}`}
              className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-xl)] border border-border bg-card/70 p-2.5 motion-safe:animate-[entrada-painel_220ms_ease-out]"
            >
              <div className="flex items-center justify-between gap-1.5 border-b border-border/60 pb-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <h3 className="truncate text-[12.5px] font-semibold text-foreground" title={colunaAtual.nome}>
                    {colunaAtual.nome}
                  </h3>
                  <Badge variante="neutro">{itensDaColuna.length}</Badge>
                </div>
                <Button
                  variante="secundario"
                  tamanho="pequeno"
                  onClick={() => abrirCriarNaColuna(colunaAtual.id)}
                  className="h-7 px-2 text-[11px]"
                  data-testid={`crm-novo-lead-coluna-${colunaAtual.id}`}
                  title={`Criar lead em ${colunaAtual.nome}`}
                >
                  <Plus className="size-3" />
                  Criar
                </Button>
              </div>

              <div
                className="flex max-h-[420px] flex-col gap-2 overflow-y-auto py-2 pr-0.5"
                data-testid="crm-lista-etapa"
                onDragOver={(evento) => {
                  const idArrastado = arrastandoRef.current;
                  if (idArrastado === null) return;
                  evento.preventDefault();
                  evento.dataTransfer.dropEffect = 'move';
                  definirAlvo({ leadId: cartaoAbaixoDoPonteiro(evento.currentTarget, evento.clientY, idArrastado) });
                }}
                onDragLeave={(evento) => {
                  // Dentro da lista, o evento de sair vem de cada cartão; só some a linha quando o ponteiro sai da lista.
                  const caixa = evento.currentTarget.getBoundingClientRect();
                  const saiu =
                    evento.clientX < caixa.left ||
                    evento.clientX > caixa.right ||
                    evento.clientY < caixa.top ||
                    evento.clientY > caixa.bottom;
                  if (saiu) definirAlvo(null);
                }}
                onDrop={(evento) => {
                  evento.preventDefault();
                  const idArrastado = arrastandoRef.current;
                  const alvo = alvoRef.current;
                  limparArrasto();
                  if (idArrastado !== null && alvo !== null) {
                    void reordenarNaEtapa(colunaAtual, idArrastado, alvo.leadId);
                  }
                }}
              >
                {itensDaColuna.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => abrirCriarNaColuna(colunaAtual.id)}
                    className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-border/70 px-3 py-5 text-center text-[11.5px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  >
                    <Plus className="size-4" />
                    <span>Adicionar lead em {colunaAtual.nome}</span>
                  </button>
                ) : (
                  itensDaColuna.map((lead, indice) => {
                    const daConversa = lead.id === leadConversaId;
                    const movendoEste = movendoLeadId === lead.id;
                    const arrastando = arrastandoId !== null;
                    const soltaAntes = arrastando && alvoSoltura !== null && alvoSoltura.leadId === lead.id;
                    const soltaNoFim =
                      arrastando &&
                      alvoSoltura !== null &&
                      alvoSoltura.leadId === null &&
                      indice === itensDaColuna.length - 1;

                    return (
                      <div key={lead.id} className="relative">
                        {soltaAntes ? <LinhaDeSoltura posicao="topo" /> : null}
                        {soltaNoFim ? <LinhaDeSoltura posicao="fundo" /> : null}
                        <div
                          data-testid="crm-card-lead"
                          data-lead-id={lead.id}
                          draggable
                          tabIndex={0}
                          role="button"
                          aria-label={`Abrir lead ${lead.nome}`}
                          aria-haspopup="dialog"
                          title="Abrir lead. Arraste para mudar a ordem nesta etapa."
                          onClick={() => setLeadAbertoId(lead.id)}
                          onKeyDown={(evento) => {
                            if (evento.target !== evento.currentTarget) return;
                            if (evento.key === 'Enter' || evento.key === ' ') {
                              evento.preventDefault();
                              setLeadAbertoId(lead.id);
                            }
                          }}
                          onDragStart={(evento) => {
                            evento.dataTransfer.effectAllowed = 'move';
                            evento.dataTransfer.setData('text/plain', lead.id);
                            arrastandoRef.current = lead.id;
                            setArrastandoId(lead.id);
                          }}
                          onDragEnd={limparArrasto}
                          className={cn(
                            'flex cursor-grab flex-col gap-1.5 rounded-[var(--radius)] border p-2.5 outline-none transition-[opacity,background-color,border-color] focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
                            daConversa ? 'border-primary bg-primary/10' : 'border-border bg-background/80',
                            arrastandoId === lead.id && 'opacity-40',
                          )}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <strong className="line-clamp-1 text-[12.5px] font-semibold text-foreground" title={lead.nome}>
                              {lead.nome}
                            </strong>
                            {daConversa ? (
                              <Badge variante="sucesso" className="shrink-0 text-[10px]">
                                Aberta
                              </Badge>
                            ) : null}
                          </div>

                          <span className="text-[11.5px] tabular-nums text-muted-foreground">
                            {formatarTelefoneCurto(lead.telefone)}
                          </span>

                          {lead.valor !== null && lead.valor > 0 ? (
                            <span className="text-[11.5px] font-semibold tabular-nums text-emerald-400">
                              {formatadorMoeda.format(lead.valor)}
                            </span>
                          ) : null}

                          {lead.etiquetas.length > 0 ? (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {lead.etiquetas.slice(0, 3).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          ) : null}

                          {/* Os botões param o clique aqui: quem clica neles não abre o detalhe do lead. */}
                          <div className="mt-1 flex items-center justify-between gap-1 border-t border-border/50 pt-1.5">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={colunaAnterior === null || movendoEste}
                                onClick={(evento) => {
                                  evento.stopPropagation();
                                  if (colunaAnterior !== null) void moverLead(lead, colunaAnterior.id);
                                }}
                                title={colunaAnterior ? `Voltar para ${colunaAnterior.nome}` : 'Primeira etapa'}
                                aria-label={colunaAnterior ? `Voltar para ${colunaAnterior.nome}` : 'Primeira etapa'}
                                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <ArrowLeft className="size-3" />
                              </button>
                              <button
                                type="button"
                                disabled={proximaColuna === null || movendoEste}
                                onClick={(evento) => {
                                  evento.stopPropagation();
                                  if (proximaColuna !== null) void moverLead(lead, proximaColuna.id);
                                }}
                                title={proximaColuna ? `Avançar para ${proximaColuna.nome}` : 'Última etapa'}
                                aria-label={proximaColuna ? `Avançar para ${proximaColuna.nome}` : 'Última etapa'}
                                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <ArrowRight className="size-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              {lead.telefone ? (
                                <button
                                  type="button"
                                  onClick={(evento) => {
                                    evento.stopPropagation();
                                    void abrirConversaDoLead(lead);
                                  }}
                                  title="Abrir conversa no WhatsApp"
                                  aria-label="Abrir conversa no WhatsApp"
                                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <MessageSquare className="size-3" />
                                </button>
                              ) : null}
                              {lead.url ? (
                                <a
                                  href={lead.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(evento) => evento.stopPropagation()}
                                  title="Abrir ficha no Nexus"
                                  aria-label="Abrir ficha no Nexus"
                                  className="inline-flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <ExternalLink className="size-3" />
                                </a>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : null}
        </>
      )}

      {leadDoDialogo !== null ? (
        <DialogoDetalheLead
          key={leadDoDialogo.id}
          contaId={contaId}
          lead={leadDoDialogo}
          colunas={colunas}
          onLeadAtualizado={aoAtualizarLead}
          onFechar={() => setLeadAbertoId(null)}
        />
      ) : null}

      <Dialog open={colunaCriacaoId !== null} onOpenChange={(aberto) => !aberto && !criando && setColunaCriacaoId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo lead no Kanban</DialogTitle>
            <DialogDescription>
              Preencha os dados para criar o lead diretamente na etapa escolhida.
            </DialogDescription>
          </DialogHeader>

          <form
            className="flex flex-col gap-3"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void salvarNovoLead();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="crm-criar-etapa" className="text-[12px] font-medium text-foreground">
                Coluna / Etapa
              </label>
              <select
                id="crm-criar-etapa"
                value={colunaCriacaoId ?? ''}
                onChange={(e) => setColunaCriacaoId(e.target.value)}
                disabled={criando}
                className="h-9 w-full rounded-[var(--radius)] border border-border bg-background px-2.5 text-[13px] text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                {colunas.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.nome}
                  </option>
                ))}
              </select>
            </div>

            <CampoTexto
              id="crm-novo-nome"
              data-testid="contato-criar-nome"
              rotulo="Nome"
              maxLength={120}
              placeholder="Ex.: Maria Silva"
              valor={nomeNovo}
              onChange={setNomeNovo}
              erro={erroNome}
              desabilitado={criando}
              autoFocus
            />

            <CampoTexto
              id="crm-novo-telefone"
              data-testid="contato-criar-telefone"
              rotulo="Telefone com DDD"
              maxLength={20}
              placeholder="Ex.: 11 99999-9999"
              valor={telefoneNovo}
              onChange={setTelefoneNovo}
              erro={erroTelefone}
              desabilitado={criando}
            />

            <CampoTexto
              id="crm-novo-email"
              data-testid="contato-criar-email"
              rotulo="E-mail (opcional)"
              maxLength={120}
              placeholder="exemplo@email.com"
              valor={emailNovo}
              onChange={setEmailNovo}
              erro={erroEmail}
              desabilitado={criando}
            />

            <DialogFooter>
              <Button
                type="button"
                variante="fantasma"
                disabled={criando}
                onClick={() => setColunaCriacaoId(null)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variante="primario"
                carregando={criando}
                data-testid="contato-criar-enviar"
              >
                Criar lead
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
