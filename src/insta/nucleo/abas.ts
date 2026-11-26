/**
 * Abas por conta do Arthena Hub. Regras puras, sem Electron: o processo principal e o painel usam as mesmas funções.
 * Cada conta tem a aba principal (a que existe desde o começo e não fecha) e mais abas extras, até o limite.
 */
import type { ContaId, Resultado } from './tipos';

/** Quantas abas uma conta pode ter, contando a principal. */
export const LIMITE_ABAS_POR_CONTA = 8;

/** Altura da barra de abas, em pixels. A área da conta começa logo abaixo dela. */
export const ALTURA_BARRA_ABAS = 36;

/** Id da aba principal. Ela não fecha e não tem o botão de fechar. */
export const ID_ABA_PRINCIPAL = 'principal';

/** Dica do botão de nova aba quando a conta já chegou ao limite. */
export const DICA_LIMITE_ABAS = `Limite de ${LIMITE_ABAS_POR_CONTA} abas por conta`;

/** Uma aba na barra. */
export interface AbaDaBarra {
  id: string;
  /** Título da página, com os espaços arrumados (ver rotuloDaAba). */
  titulo: string;
  principal: boolean;
  /** Aba em Modo celular (o Instagram vê um celular: aparecem story, câmera e outras funções do app). */
  celular?: boolean;
}

/** Largura da área da aba em Modo celular, em pixels (tela de celular grande). */
export const LARGURA_MODO_CELULAR = 430;

/** Identificador de navegador de iPhone: com ele o Instagram mostra a versão de celular (com criar story). */
export const USER_AGENT_CELULAR =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

/** Retângulo da aba em Modo celular: largura de celular, centralizada na área da conta. Área estreita usa a largura toda. */
export function retanguloModoCelular(area: { x: number; y: number; width: number; height: number }): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const largura = Math.min(LARGURA_MODO_CELULAR, area.width);
  return { x: area.x + Math.floor((area.width - largura) / 2), y: area.y, width: largura, height: area.height };
}

/** O que a barra mostra: as abas da conta ativa e o estado dos botões. */
export interface EstadoAbas {
  /** Conta ativa. Nulo quando não há conta: a barra fica vazia. */
  contaId: ContaId | null;
  abas: AbaDaBarra[];
  /** Id da aba que está na tela. */
  ativaId: string | null;
  podeVoltar: boolean;
  podeAvancar: boolean;
  /** false quando a conta chegou ao limite: o botão de nova aba fica desabilitado. */
  podeAbrirNova: boolean;
}

/** API das abas exposta ao painel (window.arthenaInsta.abas, ver preload-painel.ts). */
export interface ApiAbas {
  estado(): Promise<Resultado<EstadoAbas>>;
  ativar(id: string): Promise<Resultado>;
  fechar(id: string): Promise<Resultado>;
  nova(): Promise<Resultado>;
  /** Abre uma aba em Modo celular na conta ativa (story, câmera e outras funções do app do celular). */
  novaCelular(): Promise<Resultado>;
  voltar(): Promise<Resultado>;
  avancar(): Promise<Resultado>;
  /** Evento: a barra recebe o estado sempre que ele muda. */
  aoMudarEstado(ouvinte: (estado: EstadoAbas) => void): () => void;
}

/** Pode abrir mais uma aba? `quantidade` é o total de abas da conta, a principal incluída. */
export function podeAbrirAba(quantidade: number): boolean {
  return quantidade < LIMITE_ABAS_POR_CONTA;
}

/** Só as abas extras fecham. */
export function podeFecharAba(id: string): boolean {
  return id !== ID_ABA_PRINCIPAL;
}

/**
 * Aba que fica ativa depois de fechar a aba `fechada`. Se ela não era a ativa, a ativa continua.
 * Se era, fica a aba da esquerda (a anterior na barra). A principal é sempre a primeira, então sempre há uma anterior.
 * `ordem` tem os ids da barra na ordem em que aparecem, com a aba fechada ainda dentro.
 */
export function abaAtivaAoFechar(ordem: readonly string[], ativa: string, fechada: string): string {
  if (fechada !== ativa) return ativa;
  const posicao = ordem.indexOf(fechada);
  return posicao <= 0 ? ID_ABA_PRINCIPAL : ordem[posicao - 1];
}

/** Aba que aparece ao trocar para a conta: a que estava ativa nela, se ainda existe. Senão, a principal. */
export function abaParaMostrar(lembrada: string | undefined, ids: readonly string[]): string {
  return lembrada !== undefined && ids.includes(lembrada) ? lembrada : ID_ABA_PRINCIPAL;
}

/** Texto da aba: o título da página com os espaços arrumados. Sem título, "Nova aba". */
export function rotuloDaAba(titulo: string | null | undefined): string {
  const limpo = (titulo ?? '').replace(/\s+/g, ' ').trim();
  return limpo === '' ? 'Nova aba' : limpo;
}
