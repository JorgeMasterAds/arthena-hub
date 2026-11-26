import { CANAIS } from '../core/canais';
import { digitosDoTelefone, linkSeguroDoLead } from '../core/crm';
import { ErroApp } from '../core/erros';
import { normalizarBusca } from '../core/formatacao';
import { formatarQuandoLembrar, type OpcaoLembrarConversa } from '../core/lembrar-conversa';
import { LIMITE_CONTATO } from '../core/notas';
import { LIMITE_ATALHO } from '../core/respostas';
import type {
  AcaoDaPagina,
  ContaId,
  LinhaSobCursor,
  MensagemSobCursor,
  ContatoSemLead,
  PedidoMenuCrm,
  PedidoProjetoCrm,
  RespostaPronta,
} from '../core/tipos';
import type { ServicoCrm } from './crm-servico';
import type { ServicoNotas } from './notas-servico';
import type { ServicoRespostas } from './respostas-servico';

/** Tamanho máximo do texto que a página ou o menu envia num pedido (mensagem, seleção ou trecho). */
export const LIMITE_TEXTO_PEDIDO = 2000;
/** Tamanho máximo do texto inteiro da bolha (Copiar mensagem). Maior que o do pedido, para não cortar mensagens longas. */
const LIMITE_TEXTO_BOLHA = 10_000;
const LIMITE_TEXTO_CURTO = 120;
const LIMITE_ID_MENSAGEM = 200;
const LIMITE_COORDENADA = 10_000;
const LIMITE_TEXTO_TELEFONE = 40;
const TELEFONE_VALIDO = /^\d{8,13}$/;
/** Quanto tempo a página tem para trocar de conversa depois do pedido de abrir a linha. */
const TENTATIVAS_ABRIR_LINHA = 30;
const INTERVALO_ABRIR_LINHA_MS = 150;
/** Distância máxima, em pixels, entre o clique e a linha ou a mensagem guardada para ela valer no menu. */
const TOLERANCIA_POSICAO_PX = 4;
/** Depois deste tempo, a linha ou a mensagem guardada deixa de valer para um clique novo. */
const VALIDADE_REGISTRO_CURSOR_MS = 2000;
const TENTATIVAS_ATALHO = 1000;

/** Motivo mostrado quando a ação não existe nesta integração. */
export const MOTIVO_SEM_TAREFAS = 'O CRM não tem tarefas por esta integração';
/** Motivo mostrado enquanto o painel não ouve as ações que dependem dele. */
const MENSAGEM_FALHA = 'Não consegui concluir esta ação. Tente de novo.';
const MENSAGEM_PEDIDO_INVALIDO = 'Pedido inválido.';
const MENSAGEM_CONTA = 'Conta não encontrada.';
const MENSAGEM_CONTA_DIVERGENTE = 'Este pedido veio de outra conta. Troque para ela e tente de novo.';
const MENSAGEM_SEM_CONTATO = 'Não encontrei o contato desta conversa.';
const MENSAGEM_SEM_TEXTO = 'Não encontrei o texto desta mensagem.';

const ACOES_DA_PAGINA: readonly AcaoDaPagina[] = [
  'ver-lead',
  'mover-lead',
  'etiquetar-lead',
  'nota-lead',
  'lembrete-retorno',
  'salvar-resposta',
  'nota-trecho',
  'tarefa-crm',
  'lembrar-1h',
  'lembrar-amanha-9h',
  'lembrar-3-dias',
  'abrir-nota',
];

/** Pedido já conferido. Campo ausente ou vazio vira null. */
export interface PedidoAcaoDaPagina {
  acao: AcaoDaPagina;
  contato: string | null;
  telefone: string | null;
  texto: string | null;
  colunaId: string | null;
  colunaNome: string | null;
}

export type ResultadoAcaoDaPagina =
  | { ok: true; acao: AcaoDaPagina; mensagem: string }
  | { ok: false; acao: AcaoDaPagina | null; codigo: string; erro: string };

/** Dependências do serviço. Quem cria o serviço (index.ts) passa os serviços reais. */
export interface DependenciasAcoesPagina {
  crm: Pick<ServicoCrm, 'leadDaConversa'>;
  notas: Pick<ServicoNotas, 'obter' | 'salvar'>;
  respostas: Pick<ServicoRespostas, 'listar' | 'salvar'>;
  nomeDaConta(contaId: ContaId): string | null;
  /** Nome do contato com a conversa aberta agora nessa conta, ou null. */
  contatoAberto(contaId: ContaId): string | null;
  /** Abre um endereço https no navegador padrão. Outros endereços são descartados. */
  abrirLink(url: string): void;
  /** Mostra o painel (expande se estiver recolhido) e envia o canal com os dados. */
  mostrarNoPainel(canal: string, dados: unknown): void;
  /** Pede à página para abrir a linha da lista. False quando a conta não tem página aberta. */
  abrirLinhaNaPagina(contaId: ContaId, linha: { nome: string; telefone: string | null }): boolean;
  esperar(ms: number): Promise<void>;
  /** Telefone do contato aberto, para usar como chave da nota. Null quando a página não mostra o número. */
  telefoneDoContato?(contaId: ContaId, contato: string): Promise<string | null>;
  /** Grava o lembrete da conversa para o horário da opção. Só grava: nada é enviado. Devolve o horário em ISO (UTC). */
  lembrarDaConversa(
    contaId: ContaId,
    contato: string,
    telefone: string | null,
    opcao: OpcaoLembrarConversa
  ): Promise<{ quando: string }>;
}

export interface ServicoAcoesPagina {
  /**
   * Recebe o pedido bruto (da página ou do menu) e a conta de origem, que vem do processo principal e não do pedido.
   * Valida tudo e despacha. Nunca envia mensagem e nunca escreve no CRM sem a confirmação do painel.
   */
  tratar(pedido: unknown, contaId: ContaId | null): Promise<ResultadoAcaoDaPagina>;
  /** Texto curto que explica por que a ação não está disponível agora. Null quando está. */
  motivoIndisponivel(acao: AcaoDaPagina): string | null;
  /** Abre a conversa da linha e espera a página confirmar. False se a conversa não abrir a tempo. */
  abrirConversaDaLinha(contaId: ContaId, linha: LinhaSobCursor): Promise<boolean>;
}

class CampoInvalido extends Error {}

function objetoSimples(valor: unknown): Record<string, unknown> | null {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

function ehAcao(valor: unknown): valor is AcaoDaPagina {
  return typeof valor === 'string' && (ACOES_DA_PAGINA as readonly string[]).includes(valor);
}

/** Texto opcional: ausente ou vazio vira null. Tipo errado ou texto acima do limite recusa o pedido. */
function textoOpcional(entrada: Record<string, unknown>, campo: string, limite: number): string | null {
  const valor = entrada[campo];
  if (valor === undefined || valor === null) {
    return null;
  }
  if (typeof valor !== 'string') {
    throw new CampoInvalido(campo);
  }
  const limpo = valor.trim();
  if (limpo === '') {
    return null;
  }
  if (Array.from(limpo).length > limite) {
    throw new CampoInvalido(campo);
  }
  return limpo;
}

function telefoneOpcional(entrada: Record<string, unknown>): string | null {
  const telefone = textoOpcional(entrada, 'telefone', LIMITE_TEXTO_TELEFONE);
  if (telefone !== null && !TELEFONE_VALIDO.test(telefone)) {
    throw new CampoInvalido('telefone');
  }
  return telefone;
}

/** Confere o formato do pedido. Devolve null se a ação não existir ou se algum campo estiver fora do formato. */
export function validarPedidoAcaoDaPagina(bruto: unknown): PedidoAcaoDaPagina | null {
  const entrada = objetoSimples(bruto);
  if (entrada === null) {
    return null;
  }
  const acao = entrada.acao;
  if (!ehAcao(acao)) {
    return null;
  }
  try {
    return {
      acao,
      contato: textoOpcional(entrada, 'contato', LIMITE_CONTATO),
      telefone: telefoneOpcional(entrada),
      texto: textoOpcional(entrada, 'texto', LIMITE_TEXTO_PEDIDO),
      colunaId: textoOpcional(entrada, 'colunaId', LIMITE_TEXTO_CURTO),
      colunaNome: textoOpcional(entrada, 'colunaNome', LIMITE_TEXTO_CURTO),
    };
  } catch (erro) {
    if (erro instanceof CampoInvalido) {
      return null;
    }
    throw erro;
  }
}

function sucesso(acao: AcaoDaPagina, mensagem: string): ResultadoAcaoDaPagina {
  return { ok: true, acao, mensagem };
}

function falha(acao: AcaoDaPagina | null, codigo: string, erro: string): ResultadoAcaoDaPagina {
  return { ok: false, acao, codigo, erro };
}

/** Chave de comparação: sem acento, sem diferença de maiúsculas e com espaços simples. */
function chaveDeComparacao(texto: string): string {
  return normalizarBusca(texto).replace(/\s+/g, ' ').trim();
}

function cortar(texto: string, limite: number): string {
  return Array.from(texto).slice(0, limite).join('').trim();
}

/** Atalho da resposta pronta: a primeira linha do texto, cortada no limite, sem repetir um atalho já usado. */
export function escolherAtalho(texto: string, existentes: readonly RespostaPronta[]): string {
  const primeiraLinha =
    texto
      .split(/\r?\n/)
      .map((linha) => linha.replace(/\s+/g, ' ').trim())
      .find((linha) => linha !== '') ?? '';
  const base = cortar(primeiraLinha, LIMITE_ATALHO) || 'Resposta pronta';
  const usados = new Set(existentes.map((resposta) => chaveDeComparacao(resposta.atalho)));
  if (!usados.has(chaveDeComparacao(base))) {
    return base;
  }
  for (let numero = 2; numero <= TENTATIVAS_ATALHO; numero++) {
    const sufixo = ` (${numero})`;
    const candidato = `${cortar(base, LIMITE_ATALHO - sufixo.length)}${sufixo}`;
    if (!usados.has(chaveDeComparacao(candidato))) {
      return candidato;
    }
  }
  throw new ErroApp('Não consegui criar um atalho livre para esta resposta.', 'ATALHO_INDISPONIVEL');
}

function mesmoContato(aberto: string | null, nome: string): boolean {
  if (aberto === null) {
    return false;
  }
  const chave = chaveDeComparacao(aberto);
  return chave !== '' && chave === chaveDeComparacao(nome);
}

/** Mensagem que pode ir para a tela. Erro inesperado não mostra detalhe: só o tipo vai para o console. */
function falhaDoErro(erro: unknown): { codigo: string; erro: string } {
  if (erro instanceof ErroApp) {
    return { codigo: erro.codigo, erro: erro.message };
  }
  console.error(`[Arthena Hub] ação da página: falha inesperada (${erro instanceof Error ? erro.name : 'desconhecido'}).`);
  return { codigo: 'FALHA_INESPERADA', erro: MENSAGEM_FALHA };
}

const TIPO_MENU_CRM: Record<'mover-lead' | 'etiquetar-lead' | 'nota-lead', Exclude<PedidoMenuCrm['tipo'], 'editar' | 'desvincular'>> = {
  'mover-lead': 'mover',
  'etiquetar-lead': 'etiqueta',
  'nota-lead': 'nota',
};

/**
 * Serviço das ações pedidas pela página do WhatsApp e pelo menu de botão direito. A conversa usada é sempre
 * a da conta de origem. Ações que escrevem no CRM só abrem o diálogo no painel: a escrita acontece depois do clique.
 */
export function criarServicoAcoesPagina(deps: DependenciasAcoesPagina): ServicoAcoesPagina {
  /** Contato sem lead no Nexus: o painel abre criar ou vincular, com o contato e a ação pedida. */
  function pedirContatoSemLead(
    acao: AcaoDaPagina,
    contaId: ContaId,
    tipo: PedidoProjetoCrm['tipo'],
    contato: ContatoSemLead,
    mensagem: string
  ): ResultadoAcaoDaPagina {
    deps.mostrarNoPainel(CANAIS.crm.contatoSemLead, { contaId, tipo, contato });
    return falha(acao, 'LEAD_NAO_ENCONTRADO', mensagem);
  }

  /** Conta sem projeto do Nexus: o painel abre a escolha do projeto e repete a ação depois de salvar. */
  function pedirProjeto(
    pedido: PedidoAcaoDaPagina,
    contaId: ContaId,
    tipo: PedidoProjetoCrm['tipo'],
    mensagem: string
  ): ResultadoAcaoDaPagina {
    // O pedido inteiro vai junto (com a etapa escolhida), para a repetição sair com a mesma escolha.
    deps.mostrarNoPainel(CANAIS.crm.projetoNecessario, { contaId, tipo, pedido });
    return falha(pedido.acao, 'SEM_PROJETO', mensagem);
  }

  async function verLead(pedido: PedidoAcaoDaPagina, contaId: ContaId): Promise<ResultadoAcaoDaPagina> {
    const acao = pedido.acao;
    const situacao = await deps.crm.leadDaConversa(contaId);
    const lead = situacao.lead;
    if (situacao.situacao === 'sem-projeto') {
      return pedirProjeto(pedido, contaId, null, situacao.mensagem);
    }
    if (situacao.codigo === 'LEAD_NAO_ENCONTRADO' && situacao.contato) {
      return pedirContatoSemLead(acao, contaId, null, situacao.contato, situacao.mensagem);
    }
    if (situacao.situacao !== 'encontrado' || lead === null) {
      return falha(acao, situacao.situacao, situacao.mensagem);
    }
    const link = linkSeguroDoLead(lead.url);
    if (link === null) {
      return falha(acao, 'SEM_LINK', 'O CRM não devolveu um endereço seguro para este lead.');
    }
    deps.abrirLink(link);
    return sucesso(acao, 'Lead aberto no navegador.');
  }

  async function pedirAcaoDeLead(
    acao: 'mover-lead' | 'etiquetar-lead' | 'nota-lead',
    contaId: ContaId,
    pedido: PedidoAcaoDaPagina
  ): Promise<ResultadoAcaoDaPagina> {
    const situacao = await deps.crm.leadDaConversa(contaId);
    const lead = situacao.lead;
    const tipo = TIPO_MENU_CRM[acao];
    if (situacao.situacao === 'sem-projeto') {
      return pedirProjeto(pedido, contaId, tipo, situacao.mensagem);
    }
    if (situacao.codigo === 'LEAD_NAO_ENCONTRADO' && situacao.contato) {
      return pedirContatoSemLead(acao, contaId, tipo, situacao.contato, situacao.mensagem);
    }
    if (situacao.situacao !== 'encontrado' || lead === null) {
      return falha(acao, situacao.situacao, situacao.mensagem);
    }
    const pedidoMenu: PedidoMenuCrm = {
      tipo,
      contaId,
      leadId: lead.id,
      leadNome: lead.nome,
      colunaId: tipo === 'mover' ? pedido.colunaId : null,
      colunaNome: tipo === 'mover' ? pedido.colunaNome : null,
    };
    deps.mostrarNoPainel(CANAIS.crm.pedidoDoMenu, pedidoMenu);
    return sucesso(acao, 'Confirme a ação no painel.');
  }

  async function pedirLembrete(
    acao: AcaoDaPagina,
    contaId: ContaId,
    pedido: PedidoAcaoDaPagina
  ): Promise<ResultadoAcaoDaPagina> {
    const contato = pedido.contato ?? deps.contatoAberto(contaId);
    if (contato === null || contato.trim() === '') {
      return falha(acao, 'SEM_CONTATO', MENSAGEM_SEM_CONTATO);
    }
    deps.mostrarNoPainel(CANAIS.lembretes.pedidoMenu, { contaId, contato });
    return sucesso(acao, 'Formulário de lembrete aberto no painel.');
  }

  /** Abre a aba Notas no painel, com a conversa da conta. Só mostra: a nota não é escrita e a caixa de mensagem não é tocada. */
  function abrirNota(acao: AcaoDaPagina, contaId: ContaId, pedido: PedidoAcaoDaPagina): ResultadoAcaoDaPagina {
    const contato = pedido.contato ?? deps.contatoAberto(contaId);
    if (contato === null || contato.trim() === '') {
      return falha(acao, 'SEM_CONTATO', MENSAGEM_SEM_CONTATO);
    }
    deps.mostrarNoPainel(CANAIS.notas.abrir, { contaId, contato });
    return sucesso(acao, 'Nota aberta no painel.');
  }

  /** Lembrete da conversa aberta para o horário da opção. Só grava: o aviso sai depois, na hora marcada. */
  async function agendarLembreteDaConversa(
    acao: AcaoDaPagina,
    contaId: ContaId,
    pedido: PedidoAcaoDaPagina,
    opcao: OpcaoLembrarConversa
  ): Promise<ResultadoAcaoDaPagina> {
    const contato = pedido.contato ?? deps.contatoAberto(contaId);
    if (contato === null || contato.trim() === '') {
      return falha(acao, 'SEM_CONTATO', MENSAGEM_SEM_CONTATO);
    }
    // O telefone separa contatos com o mesmo nome. Sem ele, o lembrete segue pelo nome.
    const telefone = pedido.telefone ?? (deps.telefoneDoContato ? await deps.telefoneDoContato(contaId, contato) : null);
    const { quando } = await deps.lembrarDaConversa(contaId, contato.trim(), telefone, opcao);
    return sucesso(acao, `Vou lembrar desta conversa em ${formatarQuandoLembrar(quando)}.`);
  }

  async function salvarResposta(acao: AcaoDaPagina, pedido: PedidoAcaoDaPagina): Promise<ResultadoAcaoDaPagina> {
    const texto = pedido.texto;
    if (texto === null) {
      return falha(acao, 'SEM_TEXTO', MENSAGEM_SEM_TEXTO);
    }
    const existentes = await deps.respostas.listar();
    await deps.respostas.salvar({ atalho: escolherAtalho(texto, existentes), texto });
    return sucesso(acao, 'Resposta pronta salva. Ela aparece na aba Respostas.');
  }

  async function adicionarTrechoNaNota(
    acao: AcaoDaPagina,
    contaId: ContaId,
    pedido: PedidoAcaoDaPagina
  ): Promise<ResultadoAcaoDaPagina> {
    const trecho = pedido.texto;
    if (trecho === null) {
      return falha(acao, 'SEM_TEXTO', 'Selecione o trecho da mensagem antes de adicionar às notas.');
    }
    const contato = pedido.contato ?? deps.contatoAberto(contaId);
    if (contato === null || contato.trim() === '') {
      return falha(acao, 'SEM_CONTATO', MENSAGEM_SEM_CONTATO);
    }
    // O telefone separa contatos com o mesmo nome. Sem ele, a nota segue pelo nome, como antes.
    const telefone = pedido.telefone ?? (deps.telefoneDoContato ? await deps.telefoneDoContato(contaId, contato) : null);
    const nota = await deps.notas.obter(contaId, contato, telefone);
    const anterior = nota?.texto.trim() ?? '';
    const novo = anterior === '' ? trecho : `${anterior}\n\n${trecho}`;
    await deps.notas.salvar(contaId, contato, novo, telefone);
    return sucesso(acao, 'Trecho adicionado às notas do contato.');
  }

  async function executar(pedido: PedidoAcaoDaPagina, contaId: ContaId): Promise<ResultadoAcaoDaPagina> {
    const acao = pedido.acao;
    switch (acao) {
      case 'ver-lead':
        return verLead(pedido, contaId);
      case 'mover-lead':
      case 'etiquetar-lead':
      case 'nota-lead':
        return pedirAcaoDeLead(acao, contaId, pedido);
      case 'lembrete-retorno':
        return pedirLembrete(acao, contaId, pedido);
      case 'salvar-resposta':
        return salvarResposta(acao, pedido);
      case 'nota-trecho':
        return adicionarTrechoNaNota(acao, contaId, pedido);
      case 'tarefa-crm':
        return falha(acao, 'SEM_TAREFAS', MOTIVO_SEM_TAREFAS);
      case 'lembrar-1h':
        return agendarLembreteDaConversa(acao, contaId, pedido, '1h');
      case 'lembrar-amanha-9h':
        return agendarLembreteDaConversa(acao, contaId, pedido, 'amanha-9h');
      case 'lembrar-3-dias':
        return agendarLembreteDaConversa(acao, contaId, pedido, '3-dias');
      case 'abrir-nota':
        return abrirNota(acao, contaId, pedido);
    }
  }

  return {
    async tratar(bruto, contaId) {
      const pedido = validarPedidoAcaoDaPagina(bruto);
      if (pedido === null) {
        return falha(null, 'PEDIDO_INVALIDO', MENSAGEM_PEDIDO_INVALIDO);
      }
      // A conta vem do processo principal (a janela de onde o pedido saiu). Um pedido que diga outra conta é recusado.
      const contaNoPedido = objetoSimples(bruto)?.contaId;
      if (contaNoPedido !== undefined && contaNoPedido !== contaId) {
        return falha(pedido.acao, 'CONTA_DIVERGENTE', MENSAGEM_CONTA_DIVERGENTE);
      }
      if (contaId === null || deps.nomeDaConta(contaId) === null) {
        return falha(pedido.acao, 'CONTA_NAO_ENCONTRADA', MENSAGEM_CONTA);
      }
      try {
        return await executar(pedido, contaId);
      } catch (erro) {
        const { codigo, erro: mensagem } = falhaDoErro(erro);
        return falha(pedido.acao, codigo, mensagem);
      }
    },

    motivoIndisponivel(acao) {
      if (acao === 'tarefa-crm') {
        return MOTIVO_SEM_TAREFAS;
      }
      return null;
    },

    async abrirConversaDaLinha(contaId, linha) {
      const nome = linha.nome;
      if (!deps.abrirLinhaNaPagina(contaId, { nome, telefone: linha.telefone })) {
        return false;
      }
      for (let tentativa = 0; tentativa < TENTATIVAS_ABRIR_LINHA; tentativa++) {
        if (mesmoContato(deps.contatoAberto(contaId), nome)) {
          return true;
        }
        await deps.esperar(INTERVALO_ABRIR_LINHA_MS);
      }
      return mesmoContato(deps.contatoAberto(contaId), nome);
    },
  };
}

/** Linha e mensagem sob o cursor, guardadas por janela (webContents). Só uma de cada por janela, a mais recente. */
export interface RegistroSobCursor {
  /** Guarda a linha da lista enviada pela página. False se o dado não tiver o formato esperado. */
  guardarLinha(webContentsId: number, dados: unknown): boolean;
  /** Guarda a mensagem da conversa enviada pela página. False se o dado não tiver o formato esperado. */
  guardarMensagem(webContentsId: number, dados: unknown): boolean;
  /** Linha guardada para um clique nessa posição, se ela ainda valer. Senão, null. */
  linhaEm(webContentsId: number, x: number, y: number): LinhaSobCursor | null;
  /** Mensagem guardada para um clique nessa posição, se ela ainda valer. Senão, null. */
  mensagemEm(webContentsId: number, x: number, y: number): MensagemSobCursor | null;
}

interface Guardado<T> {
  dado: T;
  em: number;
}

function textoDeTamanho(valor: unknown, limite: number): string | null {
  if (typeof valor !== 'string') {
    return null;
  }
  const limpo = valor.trim();
  return limpo !== '' && Array.from(limpo).length <= limite ? limpo : null;
}

function coordenadaValida(valor: unknown): number | null {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > LIMITE_COORDENADA) {
    return null;
  }
  return Math.round(valor);
}

function telefoneSolto(valor: unknown): string | null {
  if (typeof valor !== 'string') {
    return null;
  }
  const digitos = digitosDoTelefone(valor);
  return digitos.length >= 8 && digitos.length <= 13 ? digitos : null;
}

function lerLinhaSobCursor(bruto: unknown): LinhaSobCursor | null {
  const dados = objetoSimples(bruto);
  if (dados === null) {
    return null;
  }
  const nome = textoDeTamanho(dados.nome, LIMITE_CONTATO);
  const x = coordenadaValida(dados.x);
  const y = coordenadaValida(dados.y);
  if (nome === null || x === null || y === null) {
    return null;
  }
  return { nome, telefone: telefoneSolto(dados.telefone), x, y };
}

/** Texto inteiro da bolha: ausente, vazio ou com tipo errado vira null. Texto acima do limite é cortado. */
function lerTextoDaBolha(bruto: unknown): string | null {
  if (typeof bruto !== 'string' || bruto.trim() === '') {
    return null;
  }
  return Array.from(bruto.trim()).slice(0, LIMITE_TEXTO_BOLHA).join('');
}

function lerMensagemSobCursor(bruto: unknown): MensagemSobCursor | null {
  const dados = objetoSimples(bruto);
  if (dados === null || typeof dados.texto !== 'string') {
    return null;
  }
  const x = coordenadaValida(dados.x);
  const y = coordenadaValida(dados.y);
  if (x === null || y === null) {
    return null;
  }
  return {
    texto: Array.from(dados.texto).slice(0, LIMITE_TEXTO_PEDIDO).join(''),
    textoDaBolha: lerTextoDaBolha(dados.textoDaBolha),
    ehAudio: dados.ehAudio === true,
    idMensagem: textoDeTamanho(dados.idMensagem, LIMITE_ID_MENSAGEM),
    x,
    y,
  };
}

function naPosicao(guardado: Guardado<{ x: number; y: number }>, x: number, y: number, agora: number): boolean {
  return (
    agora - guardado.em <= VALIDADE_REGISTRO_CURSOR_MS &&
    Math.abs(guardado.dado.x - x) <= TOLERANCIA_POSICAO_PX &&
    Math.abs(guardado.dado.y - y) <= TOLERANCIA_POSICAO_PX
  );
}

export function criarRegistroSobCursor(relogio: () => number = () => Date.now()): RegistroSobCursor {
  const linhas = new Map<number, Guardado<LinhaSobCursor>>();
  const mensagens = new Map<number, Guardado<MensagemSobCursor>>();

  return {
    guardarLinha(webContentsId, dados) {
      const linha = lerLinhaSobCursor(dados);
      if (linha === null) {
        return false;
      }
      linhas.set(webContentsId, { dado: linha, em: relogio() });
      return true;
    },

    guardarMensagem(webContentsId, dados) {
      const mensagem = lerMensagemSobCursor(dados);
      if (mensagem === null) {
        return false;
      }
      mensagens.set(webContentsId, { dado: mensagem, em: relogio() });
      return true;
    },

    linhaEm(webContentsId, x, y) {
      const guardado = linhas.get(webContentsId);
      return guardado !== undefined && naPosicao(guardado, x, y, relogio()) ? guardado.dado : null;
    },

    mensagemEm(webContentsId, x, y) {
      const guardado = mensagens.get(webContentsId);
      return guardado !== undefined && naPosicao(guardado, x, y, relogio()) ? guardado.dado : null;
    },
  };
}
