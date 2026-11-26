/**
 * Listas de seguidores e de seguindo da conta: leitura pela página da conta, comparação com a sincronização anterior,
 * busca e CSV. Puro: não faz rede nem usa Electron. A página entra pelas opções de paginarLista (quem chama injeta).
 * Só leitura.
 */
import { descreverErro } from '../../core/erros';
import { formatarDataHora } from '../../core/formatacao';
import { comoNumero, comoObjeto, comoTexto } from './api-instagram';
import { usuarioValido } from './perfil';
import type { PessoaInsta, ResumoSeguidores, SnapshotSeguidores, TipoLista } from './tipos';

/**
 * Lista aberta no endereço da página: /usuario/followers/ ou /usuario/following/ (o Instagram muda o endereço ao abrir
 * o diálogo). Só https em instagram.com. Outra página, nulo.
 */
export function listaDoEndereco(endereco: string | null): { usuario: string; lista: ListaDaPagina } | null {
  if (endereco === null) return null;
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || (host !== 'instagram.com' && host !== 'www.instagram.com')) return null;
  const partes = url.pathname.split('/').filter((parte) => parte !== '');
  if (partes.length !== 2 || !usuarioValido(partes[0])) return null;
  if (partes[1] === 'followers') return { usuario: partes[0], lista: 'seguidores' };
  if (partes[1] === 'following') return { usuario: partes[0], lista: 'seguindo' };
  return null;
}

/** Ordem das listas na tela. */
export const TIPOS_LISTA: readonly TipoLista[] = [
  'nao-seguem-de-volta',
  'eu-nao-sigo-de-volta',
  'mutuos',
  'novos-seguidores',
  'deixaram-de-seguir',
  'historico-deixaram',
  'seguidores',
  'seguindo'
];

/** Lista lida pela página da conta: o diálogo de seguidores ou o de seguindo. */
export type ListaDaPagina = 'seguidores' | 'seguindo';

/**
 * Por que a página não pôde seguir. 'espera' é aviso de limite do próprio Instagram: a conta entra em espera.
 * 'carregamento' é falha genérica do diálogo: a leitura para, sem espera da conta.
 */
export type AvisoDaPagina = 'espera' | 'carregamento' | 'sem-lista' | 'fechou' | 'falha';

/** Uma pessoa do diálogo, como a página a lê. Vira PessoaInsta em pessoaDaPagina. */
export interface PessoaDaPagina {
  usuario: string;
  nome: string;
  foto: string | null;
  verificado: boolean;
}

/** Uma rodada da página: só as pessoas novas, o total até aqui, se a lista acabou e se algo impediu seguir. */
export interface RodadaDaPagina {
  pessoas: PessoaDaPagina[];
  total: number;
  fim: boolean;
  aviso: AvisoDaPagina | null;
}

export const MOTIVO_CANCELADO = 'Leitura cancelada.';
/** A conta saiu da tela no meio da leitura: a leitura só anda com a conta na tela. */
export const MOTIVO_TROCA_CONTA = 'Troque para a conta para continuar a leitura.';
/**
 * Mensagem de espera sem hora. Só serve de reserva: com a espera guardada, a mensagem traz a hora (mensagemDeEspera,
 * em espera-instagram.ts).
 */
export const MENSAGEM_ESPERA =
  'O Instagram pediu para esperar um pouco. Aguarde alguns minutos antes de tentar de novo.';
/** Lista que a página deu como completa sem ninguém lido, e que não dá para confirmar que acabou (ver conferirListaVazia). */
export const MENSAGEM_LISTA_VAZIA = 'A lista veio sem ninguém e não dá para confirmar que ela acabou. Tente de novo.';
const MENSAGEM_SEM_LISTA = 'Não consegui abrir a lista na conta. Tente de novo.';
const MENSAGEM_FECHOU = 'A lista fechou antes do fim. Tente de novo.';
const MENSAGEM_FALHA = 'Não consegui ler a lista na página da conta. Tente de novo.';
const MENSAGEM_CARREGAMENTO = 'O Instagram não carregou esta parte da lista. Tente de novo em alguns instantes.';
const MENSAGEM_DO_AVISO: Record<Exclude<AvisoDaPagina, 'espera'>, string> = {
  carregamento: MENSAGEM_CARREGAMENTO,
  'sem-lista': MENSAGEM_SEM_LISTA,
  fechou: MENSAGEM_FECHOU,
  falha: MENSAGEM_FALHA
};
const AVISOS: readonly AvisoDaPagina[] = ['espera', 'carregamento', 'sem-lista', 'fechou', 'falha'];
/** Tamanho máximo do nome guardado (o que a tela mostra). */
const TAMANHO_NOME = 120;
/** Teto de uma lista numa leitura: rodadas e tempo. Passou, a leitura para e a lista fica incompleta. */
export const TETO_RODADAS_POR_LISTA = 1500;
export const TETO_MINUTOS_POR_LISTA = 60;
export const MOTIVO_LISTA_LONGA = 'A lista é longa demais para uma leitura só.';
/** Pausa de cada rodada da página (depois de rolar, antes de ler de novo): sorteada entre 4 e 7 segundos. */
export const ESPERA_RODADA_MIN_MS = 4_000;
export const ESPERA_RODADA_MAX_MS = 7_000;

/** Pausa de uma rodada, a partir de um sorteio entre 0 e 1 (Math.random no app). Sempre entre o mínimo e o máximo. */
export function esperaDaRodada(sorteio: number): number {
  const parte = Math.min(1, Math.max(0, sorteio));
  return ESPERA_RODADA_MIN_MS + parte * (ESPERA_RODADA_MAX_MS - ESPERA_RODADA_MIN_MS);
}

/** Trecho do aviso de limite que a página mandou (texto curto nosso, nunca nome de pessoa). Nulo quando não veio. */
export function trechoDoAviso(bruto: unknown): string | null {
  const trecho = comoObjeto(bruto)?.trecho;
  return typeof trecho === 'string' && trecho !== '' && trecho.length <= 60 ? trecho : null;
}

/** Resultado de uma leitura de lista. espera = true quando o Instagram pediu para esperar (a conta fica sem leitura). */
export interface ResultadoPaginacao {
  pessoas: PessoaInsta[];
  /** true quando a lista foi lida até o fim. */
  completo: boolean;
  /** Por que a leitura parou antes do fim, pronto para a tela. Nulo quando completo. */
  motivo: string | null;
  espera: boolean;
}

export interface OpcoesPaginacao {
  /** Abre o diálogo da lista. Devolve o aviso quando não abriu, ou nulo. */
  abrir: () => Promise<AvisoDaPagina | null>;
  /** Uma rodada: rola, espera o Instagram carregar e devolve só as pessoas novas. */
  rodada: () => Promise<RodadaDaPagina>;
  /** Fecha o diálogo. Chamada ao fim de qualquer leitura que tenha tentado abrir a lista (inclusive cancelada). */
  fechar: () => Promise<void>;
  cancelado: () => boolean;
  /** A conta ainda está na tela? */
  naTela: () => boolean;
  /**
   * A conta está em espera do Instagram (guardada)? Conferido antes de abrir a lista e antes de cada rodada: com espera,
   * a leitura para aqui como incompleta, e a página não é tocada. Padrão: nunca.
   */
  esperaAtiva?: () => Promise<boolean>;
  /** Máximo de pessoas por leitura. */
  limite: number;
  /** Recebe o total lido até agora, depois de cada rodada. */
  aoProgresso: (carregados: number) => void;
  /** Relógio em milissegundos, para o teto de tempo por lista. Padrão: Date.now. */
  agora?: () => number;
}

/** Pessoa do diálogo como PessoaInsta. O id é o @ em minúsculas: o diálogo não mostra o id numérico. */
export function pessoaDaPagina(dado: PessoaDaPagina): PessoaInsta | null {
  if (!usuarioValido(dado.usuario)) return null;
  return {
    id: dado.usuario.toLowerCase(),
    usuario: dado.usuario,
    nome: dado.nome,
    // O diálogo não mostra se a conta é privada: nulo. O serviço põe o último valor conhecido do mesmo @.
    privado: null,
    verificado: dado.verificado,
    foto: dado.foto
  };
}

/**
 * Lê o que a página devolveu numa rodada. Forma que o app não reconhece vira aviso 'falha' (nunca quebra).
 * Foto só com endereço https; nome cortado no tamanho da tela.
 */
export function lerRodadaDaPagina(bruto: unknown): RodadaDaPagina {
  const dados = comoObjeto(bruto);
  if (dados === null || !Array.isArray(dados.pessoas)) return { pessoas: [], total: 0, fim: false, aviso: 'falha' };
  const pessoas: PessoaDaPagina[] = [];
  for (const item of dados.pessoas as unknown[]) {
    const pessoa = comoObjeto(item);
    if (pessoa === null) continue;
    const foto = comoTexto(pessoa.foto);
    pessoas.push({
      usuario: comoTexto(pessoa.usuario),
      nome: comoTexto(pessoa.nome).trim().slice(0, TAMANHO_NOME),
      foto: foto.startsWith('https://') ? foto : null,
      verificado: pessoa.verificado === true
    });
  }
  return {
    pessoas,
    total: comoNumero(dados.total) ?? 0,
    fim: dados.fim === true,
    aviso: lerAviso(dados.aviso)
  };
}

/** Aviso que a página deu ao abrir a lista. Nulo quando abriu. Resposta sem forma conhecida vira 'falha'. */
export function lerAberturaDaPagina(bruto: unknown): AvisoDaPagina | null {
  const dados = comoObjeto(bruto);
  if (dados === null) return 'falha';
  return lerAviso(dados.aviso);
}

/** Texto do link da lista no perfil, como a página o devolve (curto, sem nome de pessoa). Outra forma vira nulo. */
export function lerTextoDoLink(bruto: unknown): string | null {
  const texto = comoObjeto(bruto)?.texto;
  return typeof texto === 'string' && texto !== '' && texto.length <= 60 ? texto : null;
}

/**
 * Diz se o texto do link da lista no perfil mostra gente: "1.234 seguidores" ou "1,2 mil seguidores" dá true,
 * "0 seguidores" dá false, texto sem número dá nulo. Olha só se o primeiro número tem dígito diferente de zero,
 * então não depende do formato de milhar nem do idioma.
 */
export function listaTemGente(texto: string | null): boolean | null {
  if (texto === null) return null;
  const numero = /\d[\d.,]*/.exec(texto);
  return numero === null ? null : /[1-9]/.test(numero[0]);
}

/** Aviso com valor conhecido passa; ausente vira nulo; qualquer outro texto vira 'falha'. */
function lerAviso(valor: unknown): AvisoDaPagina | null {
  if (valor === null || valor === undefined) return null;
  return AVISOS.find((aviso) => aviso === valor) ?? 'falha';
}

/**
 * Lê a lista pela página da conta, rodada por rodada, e devolve o que já leu. Para no fim (a página diz), no limite
 * de pessoas, no teto de rodadas ou de tempo, no cancelamento, quando a conta sai da tela e quando a página avisa algo
 * (espera do Instagram, diálogo fechado).
 * Fecha o diálogo ao sair, se tentou abrir a lista. Uma falha numa rodada não derruba o que já foi lido:
 * só lança quando não leu ninguém.
 */
export async function paginarLista(opcoes: OpcoesPaginacao): Promise<ResultadoPaginacao> {
  const { abrir, rodada, fechar, cancelado, naTela, limite, aoProgresso, esperaAtiva } = opcoes;
  const relogio = opcoes.agora ?? Date.now;
  const pessoas: PessoaInsta[] = [];
  const idsLidos = new Set<string>();
  let abriu = false;
  try {
    if (!naTela()) return parcial(pessoas, MOTIVO_TROCA_CONTA);
    // Espera do Instagram antes de abrir: a página não é tocada e a lista nem chega a abrir (nada a fechar).
    if (esperaAtiva && (await esperaAtiva())) return resultadoDoAviso(pessoas, 'espera');
    abriu = true;
    const avisoAoAbrir = await abrir();
    if (avisoAoAbrir !== null) return resultadoDoAviso(pessoas, avisoAoAbrir);

    const inicio = relogio();
    let rodadas = 0;
    for (;;) {
      if (cancelado()) return parcial(pessoas, MOTIVO_CANCELADO);
      if (!naTela()) return parcial(pessoas, MOTIVO_TROCA_CONTA);
      if (rodadas >= TETO_RODADAS_POR_LISTA || relogio() - inicio >= TETO_MINUTOS_POR_LISTA * 60_000) {
        return parcial(pessoas, MOTIVO_LISTA_LONGA);
      }
      // Espera registrada no meio da leitura (outra parte do app, por exemplo um 429 da estatística): esta rodada não sai.
      if (esperaAtiva && (await esperaAtiva())) return resultadoDoAviso(pessoas, 'espera');
      rodadas += 1;

      let pagina: RodadaDaPagina;
      try {
        pagina = await rodada();
      } catch (erro) {
        if (pessoas.length === 0) throw erro;
        return parcial(pessoas, descreverErro(erro).erro);
      }

      let passouDoLimite = false;
      for (const dado of pagina.pessoas) {
        const pessoa = pessoaDaPagina(dado);
        if (pessoa === null || idsLidos.has(pessoa.id)) continue;
        if (pessoas.length >= limite) {
          passouDoLimite = true;
          break;
        }
        idsLidos.add(pessoa.id);
        pessoas.push(pessoa);
      }
      aoProgresso(pessoas.length);

      if (pagina.aviso !== null) return resultadoDoAviso(pessoas, pagina.aviso);
      if (passouDoLimite) return parcial(pessoas, motivoLimite(limite));
      if (pagina.fim) return { pessoas, completo: true, motivo: null, espera: false };
      if (pessoas.length >= limite) return parcial(pessoas, motivoLimite(limite));
    }
  } finally {
    // Fechar é melhor esforço: se falhar, a próxima leitura abre a lista do jeito dela.
    if (abriu) await fechar().catch(() => undefined);
  }
}

/**
 * Novos e deixaram de seguir só valem com a leitura atual completa (seguidores e seguindo) e a base completa (as duas
 * listas), com pelo menos uma pessoa em seguidores. Sem base, ou com base incompleta ou vazia, não valem.
 */
export function comparacaoPossivel(atual: SnapshotSeguidores, base: SnapshotSeguidores | null): boolean {
  if (base === null || !atual.completoSeguidores || !atual.completoSeguindo) return false;
  return base.completoSeguidores && base.completoSeguindo && base.seguidores.length > 0;
}

/** Leitura completa: seguidores e seguindo lidos até o fim. A mesma regra da base de comparação. */
export function ehCompleta(snapshot: SnapshotSeguidores): boolean {
  return snapshot.completoSeguidores && snapshot.completoSeguindo;
}

/** Datas por pessoa, a partir das leituras completas guardadas (ver calcularDatasDeSeguidores). */
export interface DatasDeSeguidores {
  /** Por @ em minúsculas: início da sequência atual de quem segue você. Só quem está na última leitura completa. */
  desde: Map<string, string>;
  /** Quem deixou de seguir e não voltou, cada um com saiuEm. Da saída mais recente para a mais antiga. */
  historico: PessoaInsta[];
}

const SEM_DATAS: DatasDeSeguidores = { desde: new Map(), historico: [] };

/**
 * Datas das leituras completas, da mais antiga para a mais recente. Leitura incompleta fica de fora: não quebra uma
 * sequência e não conta como saída.
 * - desde: para quem está na última leitura completa, a primeira leitura da sequência ininterrupta em que aparece
 *   (quando começou a seguir, pelo que o app sabe).
 * - historico: quem estava numa leitura completa e não está na última. saiuEm é a leitura em que a pessoa sumiu pela
 *   última vez. Quem voltou e segue na última leitura não entra. Cada pessoa aparece uma vez.
 */
export function calcularDatasDeSeguidores(snapshots: SnapshotSeguidores[]): DatasDeSeguidores {
  const completas = snapshots.filter(ehCompleta);
  if (completas.length === 0) return { desde: new Map(), historico: [] };
  const ultima = completas[completas.length - 1];

  // desde: parte da última leitura e anda para trás. Quem some numa leitura antiga para de andar e fica com a data dessa.
  const desde = new Map<string, string>();
  for (const pessoa of ultima.seguidores) desde.set(chaveDe(pessoa), ultima.em);
  const correndo = new Set(desde.keys());
  for (let indice = completas.length - 2; indice >= 0 && correndo.size > 0; indice -= 1) {
    const presentes = new Set(completas[indice].seguidores.map(chaveDe));
    for (const chave of [...correndo]) {
      if (presentes.has(chave)) desde.set(chave, completas[indice].em);
      else correndo.delete(chave);
    }
  }
  // Quem já estava na primeira leitura guardada começou a seguir antes dela: a data seria enganosa, então fica sem data.
  const primeira = completas[0].em;
  for (const [chave, data] of desde) {
    if (data === primeira) desde.delete(chave);
  }

  // historico: anda da leitura mais nova para a mais antiga. A primeira vez que alguém aparece sumido é a saída mais recente.
  const ativas = new Set(ultima.seguidores.map(chaveDe));
  const saidas = new Map<string, { pessoa: PessoaInsta; saiuEm: string }>();
  for (let indice = completas.length - 1; indice >= 1; indice -= 1) {
    const depois = new Set(completas[indice].seguidores.map(chaveDe));
    for (const pessoa of completas[indice - 1].seguidores) {
      const chave = chaveDe(pessoa);
      if (depois.has(chave) || ativas.has(chave) || saidas.has(chave)) continue;
      saidas.set(chave, { pessoa, saiuEm: completas[indice].em });
    }
  }
  const historico = [...saidas.values()]
    .sort((a, b) => Date.parse(b.saiuEm) - Date.parse(a.saiuEm) || compararUsuario(a.pessoa, b.pessoa))
    .map(({ pessoa, saiuEm }) => ({ ...pessoa, saiuEm }));
  return { desde, historico };
}

/** Chave para comparar pessoas: o @ em minúsculas. O id numérico da API não existe na leitura da página. */
function chaveDe(pessoa: PessoaInsta): string {
  return pessoa.usuario.toLowerCase();
}

/**
 * Monta as listas a partir da leitura atual e da base de comparação (a leitura anterior, ver comparacaoPossivel).
 * - Não seguem de volta precisa de seguidores lidos até o fim (com seguindo incompleto, mostra só quem já foi lido).
 * - Eu não sigo de volta precisa de seguindo lido até o fim (com seguidores incompleto, idem).
 * - Mútuos sai sempre com o que foi lido (com uma lista incompleta, pode faltar gente).
 * - Novos e deixaram de seguir só existem quando comparacaoPossivel; senão ficam vazios.
 * - Seguidores e Seguindo mostram sempre o que foi lido. Quem segue você leva a data desde (calcularDatasDeSeguidores).
 * - O histórico de quem deixou de seguir vem de datas (ver calcularDatasDeSeguidores), mesmo sem comparação.
 * As pessoas se comparam pelo @ (chaveDe), nas duas leituras. Ver situacaoDasListas para saber quais estão incompletas.
 */
export function calcularListas(
  atual: SnapshotSeguidores,
  base: SnapshotSeguidores | null,
  datas: DatasDeSeguidores = SEM_DATAS
): Record<TipoLista, PessoaInsta[]> {
  const doSeguidores = new Set(atual.seguidores.map(chaveDe));
  const doSeguindo = new Set(atual.seguindo.map(chaveDe));
  const comparavel = comparacaoPossivel(atual, base) ? base : null;
  const daBase = new Set((comparavel?.seguidores ?? []).map(chaveDe));
  // Quem está na última leitura completa leva a data desde; o resto da lista sai como antes.
  const comDesde = (pessoas: PessoaInsta[]): PessoaInsta[] =>
    ordenar(pessoas).map((pessoa) => {
      const desde = datas.desde.get(chaveDe(pessoa));
      return desde === undefined ? pessoa : { ...pessoa, desde };
    });
  return {
    'nao-seguem-de-volta': atual.completoSeguidores
      ? comDesde(atual.seguindo.filter((p) => !doSeguidores.has(chaveDe(p))))
      : [],
    'eu-nao-sigo-de-volta': atual.completoSeguindo
      ? comDesde(atual.seguidores.filter((p) => !doSeguindo.has(chaveDe(p))))
      : [],
    mutuos: comDesde(atual.seguidores.filter((p) => doSeguindo.has(chaveDe(p)))),
    'novos-seguidores': comparavel ? comDesde(atual.seguidores.filter((p) => !daBase.has(chaveDe(p)))) : [],
    'deixaram-de-seguir': comparavel ? ordenar(comparavel.seguidores.filter((p) => !doSeguidores.has(chaveDe(p)))) : [],
    'historico-deixaram': datas.historico,
    seguidores: comDesde(atual.seguidores),
    seguindo: comDesde(atual.seguindo)
  };
}

/**
 * Listas que saem incompletas da leitura (pode faltar gente) e listas que não dá para montar (precisam de uma lista
 * lida até o fim). A tela mostra "parcial" ou "precisa da leitura completa".
 */
export function situacaoDasListas(atual: SnapshotSeguidores): {
  parciais: TipoLista[];
  indisponiveis: TipoLista[];
} {
  const parciais: TipoLista[] = [];
  const indisponiveis: TipoLista[] = [];
  const s = atual.completoSeguidores;
  const g = atual.completoSeguindo;
  if (!s) indisponiveis.push('nao-seguem-de-volta');
  else if (!g) parciais.push('nao-seguem-de-volta');
  if (!g) indisponiveis.push('eu-nao-sigo-de-volta');
  else if (!s) parciais.push('eu-nao-sigo-de-volta');
  if (!s || !g) parciais.push('mutuos');
  if (!s) parciais.push('seguidores');
  if (!g) parciais.push('seguindo');
  return { parciais, indisponiveis };
}

/**
 * Número aproximado do texto do link da lista no perfil: "1.234 seguidores" = 1234, "1,2 mil" = 1200,
 * "3,4 mi" = 3400000, "12.5K" = 12500. Sem número, nulo. Serve para mostrar "X de Y" no progresso.
 */
export function numeroDoTextoDaLista(texto: string | null): number | null {
  if (texto === null) return null;
  const achado = /(\d[\d.,]*)\s*(mil|mi|milh[oõ]es|k|m|b)?\b/i.exec(texto.normalize('NFC'));
  if (achado === null) return null;
  const bruto = achado[1];
  const sufixo = (achado[2] ?? '').toLowerCase();
  const multiplicador = sufixo === 'mil' || sufixo === 'k' ? 1_000 : sufixo === 'b' ? 1_000_000_000 : sufixo === '' ? 1 : 1_000_000;
  let numero: number;
  if (multiplicador === 1) {
    // Sem sufixo, ponto e vírgula são separadores de milhar ("1.234" ou "1,234").
    numero = Number(bruto.replace(/[.,]/g, ''));
  } else {
    // Com sufixo, a última vírgula ou ponto é decimal ("1,2 mil", "12.5K").
    numero = Number(bruto.replace(/[.,](?=.*[.,])/g, '').replace(',', '.'));
  }
  return Number.isFinite(numero) ? Math.round(numero * multiplicador) : null;
}

/**
 * Resumo para a tela: total de cada lista, datas da leitura atual e da base de comparação, a completude de cada lista
 * e a espera do Instagram da conta (esperaAte, nulo quando não há).
 */
export function resumirListas(
  listas: Record<TipoLista, PessoaInsta[]>,
  atual: SnapshotSeguidores,
  anterior: SnapshotSeguidores | null,
  esperaAte: string | null = null
): ResumoSeguidores {
  return {
    temDados: true,
    ultimaEm: atual.em,
    anteriorEm: anterior ? anterior.em : null,
    totais: contar(listas),
    completoSeguidores: atual.completoSeguidores,
    completoSeguindo: atual.completoSeguindo,
    comparacaoDisponivel: comparacaoPossivel(atual, anterior),
    esperaAte
  };
}

/** Resumo sem nenhuma sincronização guardada: zeros e temDados falso. A espera da conta, se houver, segue no resumo. */
export function resumoVazio(esperaAte: string | null = null): ResumoSeguidores {
  return {
    temDados: false,
    ultimaEm: null,
    anteriorEm: null,
    totais: contar(),
    completoSeguidores: false,
    completoSeguindo: false,
    comparacaoDisponivel: false,
    esperaAte
  };
}

/** Filtra por @usuário ou nome, sem acento e sem diferenciar maiúscula. Busca vazia devolve tudo. */
export function filtrarPorBusca(pessoas: PessoaInsta[], busca: string): PessoaInsta[] {
  const termo = semAcento(busca.trim());
  if (termo === '') return pessoas;
  return pessoas.filter((p) => semAcento(p.usuario).includes(termo) || semAcento(p.nome).includes(termo));
}

const CABECALHO_CSV = 'usuario;nome;privado;verificado;id;link;seguindo_desde;deixou_de_seguir_em';
/** Começo de texto que o Excel ou o Planilhas leriam como fórmula. */
const COMECO_DE_FORMULA = /^(\s*[=+\-@]|\t)/;

/** CSV com ; como separador, BOM UTF-8 e quebra de linha CRLF. As duas últimas colunas são as datas (desde e saída). */
export function paraCsv(pessoas: PessoaInsta[]): string {
  const linhas = pessoas.map((p) =>
    [
      campoCsv(p.usuario),
      campoCsv(p.nome),
      campoCsv(textoDoPrivado(p.privado)),
      campoCsv(p.verificado ? 'sim' : 'não'),
      campoCsv(p.id),
      campoCsv(`https://www.instagram.com/${p.usuario}/`),
      campoCsv(textoDeData(p.desde)),
      campoCsv(textoDeData(p.saiuEm))
    ].join(';')
  );
  return `﻿${[CABECALHO_CSV, ...linhas].join('\r\n')}\r\n`;
}

/** Privado no CSV: sim ou não. Vazio quando nenhuma leitura disse (nulo). */
function textoDoPrivado(privado: boolean | null): string {
  if (privado === null) return '';
  return privado ? 'sim' : 'não';
}

/** Data no CSV, no formato da tela (DD/MM/AAAA HH:mm). Vazia quando a pessoa não tem a data. */
function textoDeData(iso: string | undefined): string {
  return iso ? formatarDataHora(iso) : '';
}

function campoCsv(valor: string): string {
  // Texto que começa com fórmula ganha apóstrofo, para não rodar no Excel.
  const seguro = COMECO_DE_FORMULA.test(valor) ? `'${valor}` : valor;
  return /[;"\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

function parcial(pessoas: PessoaInsta[], motivo: string): ResultadoPaginacao {
  return { pessoas, completo: false, motivo, espera: false };
}

/** Aviso da página vira resultado parcial com a mensagem certa. Espera do Instagram marca a pausa da conta. */
function resultadoDoAviso(pessoas: PessoaInsta[], aviso: AvisoDaPagina): ResultadoPaginacao {
  if (aviso === 'espera') return { pessoas, completo: false, motivo: MENSAGEM_ESPERA, espera: true };
  return parcial(pessoas, MENSAGEM_DO_AVISO[aviso]);
}

function motivoLimite(limite: number): string {
  return `Limite de ${comMilhar(limite)} pessoas por leitura.`;
}

/** 10000 vira "10.000", sem depender do idioma do sistema. */
function comMilhar(numero: number): string {
  return String(Math.trunc(numero)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Ordem A-Z pelo @usuário, sem diferenciar maiúscula. */
function compararUsuario(a: PessoaInsta, b: PessoaInsta): number {
  const x = a.usuario.toLowerCase();
  const y = b.usuario.toLowerCase();
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

/** Cópia da lista em ordem A-Z pelo @usuário. */
function ordenar(pessoas: PessoaInsta[]): PessoaInsta[] {
  return [...pessoas].sort(compararUsuario);
}

function contar(listas?: Record<TipoLista, PessoaInsta[]>): Record<TipoLista, number> {
  const totais = {} as Record<TipoLista, number>;
  for (const tipo of TIPOS_LISTA) totais[tipo] = listas ? listas[tipo].length : 0;
  return totais;
}

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
