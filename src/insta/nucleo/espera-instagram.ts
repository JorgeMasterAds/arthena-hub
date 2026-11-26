import { ErroApp } from '../../core/erros';
import type { ContaId } from './tipos';

/**
 * Espera do Instagram por conta. Quando o Instagram pede para esperar (sinal real: 429 ou aviso de limite, na API ou
 * na página da conta), a conta fica sem chamadas até a hora marcada. A espera é guardada em disco (principal), então
 * reiniciar o app não zera a espera.
 * Funções puras: o relógio entra por parâmetro e a hora que sai para a tela é sempre a de Brasília.
 */

/** O que fica guardado: até quando a conta está em espera (texto ISO), ou nulo quando não há espera. */
export interface EstadoDaEspera {
  ate: string | null;
  /** Sinais de limite das últimas 24 horas (ISO). Servem para a espera crescer quando o limite se repete. */
  sinais?: string[];
}

/**
 * Minutos de espera conforme quantos sinais de limite a conta teve nas últimas 24 horas (contando o novo): o primeiro
 * dá 60 min, o segundo 2 h, o terceiro 6 h e daí em diante 24 h. Insistir depois de vários avisos é o que leva a
 * bloqueio de conta.
 */
export function minutosEscalonados(sinaisEm24h: number): number {
  if (sinaisEm24h <= 1) return MINUTOS_DE_ESPERA;
  if (sinaisEm24h === 2) return 120;
  if (sinaisEm24h === 3) return 360;
  return 1440;
}

/** Espera mínima quando o Instagram pede verificação da conta (checkpoint): 6 horas. */
export const MINUTOS_DE_VERIFICACAO = 360;

/** Sinais que ainda contam (últimas 24 horas), mais o novo. */
export function sinaisRecentes(gravados: readonly string[] | undefined, agora: Date): string[] {
  const limite = agora.getTime() - 24 * 60 * 60_000;
  const recentes = (gravados ?? []).filter((iso) => {
    const quando = Date.parse(iso);
    return Number.isFinite(quando) && quando > limite && quando <= agora.getTime();
  });
  return [...recentes, agora.toISOString()];
}

/** Tempo de espera que um sinal real registra, em minutos. */
export const MINUTOS_DE_ESPERA = 60;

/** Quem diz se a conta está em espera. A versão que grava no disco fica no principal. */
export interface EsperaDaConta {
  /** Até quando a conta está em espera do Instagram, ou nulo quando ela pode ser chamada. Trava tudo que fala com a conta. */
  ateQuando(contaId: ContaId): Promise<Date | null>;
  limparEspera?(contaId: ContaId): Promise<void>;
}

const FUSO_DE_BRASILIA = 'America/Sao_Paulo';
const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO_DE_BRASILIA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

function partesDeBrasilia(data: Date): Record<string, string> {
  const partes: Record<string, string> = {};
  for (const parte of FORMATO_BRASILIA.formatToParts(data)) partes[parte.type] = parte.value;
  return partes;
}

/** Hora de Brasília, em HH:mm. */
export function horaDeBrasilia(data: Date): string {
  const partes = partesDeBrasilia(data);
  return `${partes.hour}:${partes.minute}`;
}

/** Data de Brasília, em DD/MM/YYYY. */
export function dataDeBrasilia(data: Date): string {
  const partes = partesDeBrasilia(data);
  return `${partes.day}/${partes.month}/${partes.year}`;
}

/** A espera está valendo agora? Sem data guardada, ou com data que já passou, não está. */
export function esperaAtiva(estado: EstadoDaEspera, agora: Date): boolean {
  if (estado.ate === null) return false;
  return Date.parse(estado.ate) > agora.getTime();
}

/**
 * Registra uma espera a partir de agora. Nunca encurta: se a conta já tem espera até mais tarde, essa espera segue valendo.
 */
export function registrarEspera(estado: EstadoDaEspera, agora: Date, minutos = MINUTOS_DE_ESPERA): EstadoDaEspera {
  const novo = agora.getTime() + minutos * 60_000;
  const atual = estado.ate === null ? Number.NaN : Date.parse(estado.ate);
  const ate = Number.isFinite(atual) && atual > novo ? atual : novo;
  return estado.sinais === undefined ? { ate: new Date(ate).toISOString() } : { ate: new Date(ate).toISOString(), sinais: estado.sinais };
}

/**
 * Espera que fica gravada numa chave: a que termina mais tarde entre a já gravada e a nova. Chave sem gravação (ou sem
 * espera) recebe a nova. Nunca encurta uma espera que já está gravada.
 */
export function esperaMaisLonga(gravada: EstadoDaEspera | undefined, nova: EstadoDaEspera): EstadoDaEspera {
  if (gravada === undefined || gravada.ate === null) return nova;
  if (nova.ate === null) return gravada;
  const maisLonga = Date.parse(gravada.ate) > Date.parse(nova.ate) ? gravada : nova;
  // A contagem de sinais é a mais completa das duas (a nova já soma a gravada quando veio dela).
  const sinais = (nova.sinais?.length ?? 0) >= (gravada.sinais?.length ?? 0) ? nova.sinais : gravada.sinais;
  return sinais === undefined ? { ate: maisLonga.ate } : { ate: maisLonga.ate, sinais };
}

/**
 * Mensagem da espera, pronta para a tela, com a hora em Brasília. Se a espera passa da meia-noite, a mensagem traz o dia.
 * Ex.: "Esta conta está limitada pelo Instagram. O app só volta a tentar depois das 15:40."
 */
export function mensagemDeEspera(ateQuando: Date, agora: Date = new Date()): string {
  const mesmoDia = dataDeBrasilia(ateQuando) === dataDeBrasilia(agora);
  const quando = mesmoDia
    ? `depois das ${horaDeBrasilia(ateQuando)}`
    : `depois das ${horaDeBrasilia(ateQuando)} do dia ${dataDeBrasilia(ateQuando).slice(0, 5)}`;
  return `Esta conta está limitada pelo Instagram. O app só volta a tentar ${quando}.`;
}

/** Erro que as chamadas lançam enquanto a conta está em espera. */
export function erroDeEspera(ateQuando: Date, agora: Date = new Date()): ErroApp {
  return new ErroApp(mensagemDeEspera(ateQuando, agora), 'IG_ESPERA');
}
