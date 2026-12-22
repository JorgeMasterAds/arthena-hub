import type { AcaoDaPagina, EstadoLeadDaPagina, EstadoNotaDaPagina, LinhaSobCursor, MensagemSobCursor } from '../../core/tipos';
import { normalizarTituloContato } from '../../core/whatsapp';
import { numeroDeTituloFormatado, numeroDoIdentificador } from '../leitura';
import type { NoPagina } from './arvore';
import { ancestralQueCasa, atributoDoNoOuDescendente, textoDosDescendentes } from './arvore';
import type { Ponto } from './geometria';
import { chaveDeComparacao, cortar, textoAparado } from './texto';

/**
 * Montagem e validação dos dados que a página troca com o processo principal.
 * Regra: texto acima do limite é cortado; identificador fora do padrão é descartado; ação desconhecida
 * ou tipo errado recusam o pedido inteiro. Funções puras, sem acesso à página.
 */

/** Limites de tamanho do que sai e entra na página. */
export const LIMITES = {
  texto: 10_000,
  nome: 200,
  etapa: 60,
  identificador: 200,
} as const;

/** Prévia da nota no chip do cabeçalho, em caracteres. Igual ao corte que o processo principal faz. */
export const LIMITE_PREVIA_NOTA = 40;
/** Primeira linha da nota (título do chip), em caracteres. Igual ao corte que o processo principal faz. */
const LIMITE_LINHA_NOTA = 300;

const EXPRESSAO_TELEFONE = /^\d{8,15}$/;
const EXPRESSAO_IDENTIFICADOR = new RegExp(`^[A-Za-z0-9_@.:-]{1,${LIMITES.identificador}}$`);

/** Ações que a página pode pedir. O tipo Record faz a compilação falhar se alguma ação de AcaoDaPagina ficar de fora. */
const ACOES: Record<AcaoDaPagina, true> = {
  'ver-lead': true,
  'mover-lead': true,
  'etiquetar-lead': true,
  'nota-lead': true,
  'lembrete-retorno': true,
  'salvar-resposta': true,
  'nota-trecho': true,
  'tarefa-crm': true,
  'lembrar-1h': true,
  'lembrar-amanha-9h': true,
  'lembrar-3-dias': true,
  'abrir-nota': true,
};
const LISTA_ACOES = Object.keys(ACOES) as AcaoDaPagina[];

export function ehAcao(valor: unknown): valor is AcaoDaPagina {
  return typeof valor === 'string' && (LISTA_ACOES as string[]).includes(valor);
}

export interface SeletoresLinha {
  titulo: readonly string[];
  identificador: readonly string[];
}

export interface SeletoresMensagem {
  mensagem: readonly string[];
  texto: string;
  audio: readonly string[];
  identificador: readonly string[];
}

/** Seleção de texto feita na página. dentroDaMensagem diz se a seleção está dentro da mensagem clicada. */
export interface SelecaoDaPagina {
  texto: string;
  dentroDaMensagem: boolean;
}

/** Pedido de ação enviado ao processo principal. Campos opcionais aparecem só quando têm valor. */
export interface PedidoAcaoDaPagina {
  acao: AcaoDaPagina;
  contato: string | null;
  telefone: string | null;
  texto?: string;
  ehAudio?: boolean;
  idMensagem?: string;
}

/** Pedido para abrir uma linha da lista. Pelo menos um dos dois campos existe. */
export interface PedidoAbrirLinha {
  nome: string | null;
  telefone: string | null;
}

/** Nome de contato válido: marcas invisíveis e espaços repetidos saem. Vazio ou tipo errado viram null. */
export function nomeValido(valor: unknown): string | null {
  const nome = normalizarTituloContato(typeof valor === 'string' ? valor : null);
  return nome === null ? null : cortar(nome, LIMITES.nome);
}

/** Telefone só com dígitos, entre 8 e 15. Qualquer outro valor vira null. */
export function telefoneValido(valor: unknown): string | null {
  return typeof valor === 'string' && EXPRESSAO_TELEFONE.test(valor) ? valor : null;
}

function identificadorValido(valor: string | null): string | null {
  return valor !== null && EXPRESSAO_IDENTIFICADOR.test(valor) ? valor : null;
}

/** Coordenada em pixels. Valor que não é número finito vira 0, para o pedido nunca levar NaN. */
function coordenada(valor: number): number {
  return Number.isFinite(valor) ? valor : 0;
}

/** Nome da linha: o title do primeiro elemento que casa com os seletores (ou o texto dele); por último o title da própria linha. */
export function tituloDaLinha(linha: NoPagina, seletores: readonly string[]): string | null {
  for (const seletor of seletores) {
    for (const elemento of linha.procurar(seletor)) {
      for (const candidato of [elemento.atributo('title'), elemento.texto()]) {
        const nome = nomeValido(candidato);
        if (nome !== null) {
          return nome;
        }
      }
    }
  }
  return nomeValido(linha.atributo('title'));
}

/** Telefone da linha, só com dígitos: primeiro pelo identificador do chat; depois pelo nome, quando o nome é um número formatado. */
export function telefoneDaLinha(linha: NoPagina, seletores: SeletoresLinha): string | null {
  const identificador = identificadorValido(atributoDoNoOuDescendente(linha, 'data-id', seletores.identificador));
  const nome = tituloDaLinha(linha, seletores.titulo);
  return telefoneValido(numeroDoIdentificador(identificador) ?? numeroDeTituloFormatado(nome));
}

/** Pedido de clique para a linha da lista: nome e telefone, quando a página trouxer. Null se a linha não tiver nome. */
export function montarLinhaSobCursor(
  linha: NoPagina,
  ponto: Ponto,
  seletores: SeletoresLinha
): LinhaSobCursor | null {
  const nome = tituloDaLinha(linha, seletores.titulo);
  if (nome === null) {
    return null;
  }
  return {
    nome,
    telefone: telefoneDaLinha(linha, seletores),
    x: coordenada(ponto.x),
    y: coordenada(ponto.y),
  };
}

/** Texto a usar: a seleção, quando ela está dentro da mensagem e não está vazia; senão o texto da mensagem. */
export function escolherTexto(selecao: SelecaoDaPagina, textoDaMensagem: string): string {
  const selecionado = selecao.dentroDaMensagem ? textoAparado(selecao.texto, LIMITES.texto) : null;
  return selecionado ?? textoDaMensagem;
}

/**
 * Mensagem sob o cursor: texto (ou a seleção), o texto inteiro da bolha, se é áudio e o identificador. Null quando o
 * alvo não está em uma mensagem ou quando a mensagem não tem texto nem áudio.
 */
export function montarMensagemSobCursor(
  alvo: NoPagina | null,
  ponto: Ponto,
  selecao: SelecaoDaPagina,
  seletores: SeletoresMensagem
): MensagemSobCursor | null {
  const mensagem = ancestralQueCasa(alvo, seletores.mensagem);
  if (mensagem === null) {
    return null;
  }
  const ehAudio = seletores.audio.some((seletor) => mensagem.procurar(seletor).length > 0);
  // A bolha inteira vem sempre; a seleção só troca o texto que as ações usam.
  const bolha = cortar(textoDosDescendentes(mensagem, seletores.texto), LIMITES.texto);
  const texto = cortar(escolherTexto(selecao, bolha), LIMITES.texto);
  if (texto === '' && !ehAudio) {
    return null;
  }
  return {
    texto,
    textoDaBolha: bolha === '' ? null : bolha,
    ehAudio,
    idMensagem: identificadorValido(atributoDoNoOuDescendente(mensagem, 'data-id', seletores.identificador)),
    x: coordenada(ponto.x),
    y: coordenada(ponto.y),
  };
}

/**
 * Pedido de ação que sai da página. Ação desconhecida, ou texto e marcador de áudio com tipo errado, recusam
 * o pedido. Contato e telefone que não casam viram null. Texto acima do limite é cortado.
 */
export function montarPedidoAcao(entrada: unknown): PedidoAcaoDaPagina | null {
  if (typeof entrada !== 'object' || entrada === null) {
    return null;
  }
  const dados = entrada as Record<string, unknown>;
  const acao = dados.acao;
  if (!ehAcao(acao)) {
    return null;
  }
  const pedido: PedidoAcaoDaPagina = {
    acao,
    contato: nomeValido(dados.contato),
    telefone: telefoneValido(dados.telefone),
  };
  const texto = dados.texto;
  if (texto !== undefined && texto !== null) {
    if (typeof texto !== 'string') {
      return null;
    }
    const aparado = textoAparado(texto, LIMITES.texto);
    if (aparado !== null) {
      pedido.texto = aparado;
    }
  }
  const ehAudio = dados.ehAudio;
  if (ehAudio !== undefined) {
    if (typeof ehAudio !== 'boolean') {
      return null;
    }
    pedido.ehAudio = ehAudio;
  }
  const idMensagem = identificadorValido(typeof dados.idMensagem === 'string' ? dados.idMensagem : null);
  if (idMensagem !== null) {
    pedido.idMensagem = idMensagem;
  }
  return pedido;
}

/** Pedido recebido para abrir uma linha. Null se não trouxer nem nome nem telefone válidos. */
export function validarAbrirLinha(dados: unknown): PedidoAbrirLinha | null {
  if (typeof dados !== 'object' || dados === null) {
    return null;
  }
  const registro = dados as Record<string, unknown>;
  const nome = nomeValido(registro.nome);
  const telefone = telefoneValido(registro.telefone);
  return nome === null && telefone === null ? null : { nome, telefone };
}

/** Estado do lead recebido do processo principal. Dado inválido vira estado vazio, que esconde o chip. */
export function validarEstadoLead(dados: unknown): EstadoLeadDaPagina {
  if (typeof dados !== 'object' || dados === null) {
    return { etapa: null, nome: null };
  }
  const registro = dados as Record<string, unknown>;
  return { etapa: textoAparado(registro.etapa, LIMITES.etapa), nome: nomeValido(registro.nome) };
}

/**
 * O chip da etapa aparece só quando há etapa e uma conversa aberta. Se o estado trouxer o nome do contato,
 * ele precisa ser o da conversa aberta (evita mostrar a etapa de outro lead depois de trocar de conversa).
 */
export function chipVisivel(estado: EstadoLeadDaPagina, contatoAberto: string | null): boolean {
  if (estado.etapa === null || contatoAberto === null) {
    return false;
  }
  if (estado.nome === null) {
    return true;
  }
  return chaveDeComparacao(estado.nome) === chaveDeComparacao(contatoAberto);
}

/** Texto aparado e cortado em caracteres (não em unidades de código, para não partir um emoji). Vazio ou tipo errado: null. */
function textoPorCaracteres(valor: unknown, limite: number): string | null {
  if (typeof valor !== 'string') {
    return null;
  }
  const aparado = valor.trim();
  return aparado === '' ? null : Array.from(aparado).slice(0, limite).join('');
}

/** Nota do contato recebida do processo principal. Dado inválido vira estado vazio, que esconde o chip. */
export function validarEstadoNota(dados: unknown): EstadoNotaDaPagina {
  if (typeof dados !== 'object' || dados === null) {
    return { contato: null, previa: null, linha: null };
  }
  const registro = dados as Record<string, unknown>;
  return {
    contato: nomeValido(registro.contato),
    previa: textoPorCaracteres(registro.previa, LIMITE_PREVIA_NOTA),
    linha: textoPorCaracteres(registro.linha, LIMITE_LINHA_NOTA),
  };
}

/**
 * O chip da nota aparece só quando há prévia e a conversa aberta é a do contato da nota (sem diferença de
 * maiúsculas nem de acento, como o chip da etapa). Nota de outro contato não aparece depois de trocar de conversa.
 */
export function chipNotaVisivel(estado: EstadoNotaDaPagina, contatoAberto: string | null): boolean {
  if (estado.previa === null || estado.contato === null || contatoAberto === null) {
    return false;
  }
  return chaveDeComparacao(estado.contato) === chaveDeComparacao(contatoAberto);
}
