import { formatarDataHora } from './formatacao';
import { ehDataIso } from './lembretes';
import { LIMITE_CONTATO } from './notas';

/**
 * Lembrar desta conversa: regras puras, sem Electron e sem disco (o serviço fica em desktop/lembrar-conversa-servico.ts).
 * Os horários são os do relógio local do computador, que é o de Brasília.
 */

/** Opções do menu "Lembrar desta conversa", na ordem em que aparecem. */
export type OpcaoLembrarConversa = '1h' | 'amanha-9h' | '3-dias';

/** Lembrete de uma conversa como fica no disco (lembrar-conversa.json, dentro da pasta da conta). */
export interface ItemLembrarConversa {
  id: string;
  /** Nome do contato, sem espaços das pontas. */
  contato: string;
  /** Só dígitos, de 8 a 15. Null quando a página não mostrou o número. */
  telefone: string | null;
  /** ISO 8601 em UTC: quando o aviso deve sair. */
  quando: string;
  criadoEm: string;
  /** ISO 8601 de quando o aviso saiu. Null enquanto não saiu: cada lembrete avisa uma vez só. */
  disparadoEm: string | null;
}

const HORA_MS = 60 * 60_000;
const EXPRESSAO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPRESSAO_TELEFONE = /^\d{8,15}$/;

const ROTULOS: Record<OpcaoLembrarConversa, string> = {
  '1h': 'Em 1 hora',
  'amanha-9h': 'Amanhã às 9h',
  '3-dias': 'Em 3 dias',
};

/** Texto da opção no menu. */
export function rotuloOpcaoLembrar(opcao: OpcaoLembrarConversa): string {
  return ROTULOS[opcao];
}

/**
 * Quando o aviso deve sair, contado a partir do pedido: 1 hora depois, ou 72 horas (3 dias) depois, ou o dia
 * seguinte às 09:00. O horário das 9h é o do relógio local; o construtor cuida da virada de mês e de ano.
 */
export function calcularQuandoLembrar(opcao: OpcaoLembrarConversa, agora: Date): Date {
  switch (opcao) {
    case '1h':
      return new Date(agora.getTime() + HORA_MS);
    case 'amanha-9h':
      return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, 9, 0);
    case '3-dias':
      return new Date(agora.getTime() + 72 * HORA_MS);
  }
}

/** Data e hora da tela, no horário local: "DD/MM/AAAA às HH:mm". Data inválida vira texto vazio. */
export function formatarQuandoLembrar(iso: string): string {
  const partes = formatarDataHora(iso).split(' ');
  return partes.length === 2 ? `${partes[0]} às ${partes[1]}` : '';
}

/**
 * Lembretes que já devem sair: a hora chegou e o aviso ainda não saiu. Função pura: o relógio entra em milissegundos.
 * Devolve uma cópia ordenada pela data.
 */
export function vencidosEm(lista: readonly ItemLembrarConversa[], agora: number): ItemLembrarConversa[] {
  return lista
    .filter((item) => item.disparadoEm === null && Date.parse(item.quando) <= agora)
    .sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
}

/** Nome do contato: sem espaços das pontas, até LIMITE_CONTATO caracteres. Vazio, longo demais ou não-texto viram null. */
export function contatoDoLembrete(valor: unknown): string | null {
  if (typeof valor !== 'string') {
    return null;
  }
  const limpo = valor.trim();
  return limpo !== '' && Array.from(limpo).length <= LIMITE_CONTATO ? limpo : null;
}

/** Telefone do lembrete: só dígitos, de 8 a 15. Qualquer outro valor vira null (o aviso então segue pelo nome). */
export function telefoneDoLembrete(valor: unknown): string | null {
  return typeof valor === 'string' && EXPRESSAO_TELEFONE.test(valor) ? valor : null;
}

function telefoneOuNulo(valor: unknown): valor is string | null {
  return valor === null || telefoneDoLembrete(valor) !== null;
}

function dataIsoOuNula(valor: unknown): valor is string | null {
  return valor === null || (typeof valor === 'string' && ehDataIso(valor));
}

/**
 * Lê um item do disco. Formato errado devolve null: o arquivo pode ter sido editado à mão, e o item é ignorado
 * sem apagar os outros. Telefone e aviso ausentes contam como nulos.
 */
export function lerItemLembrar(valor: unknown): ItemLembrarConversa | null {
  if (typeof valor !== 'object' || valor === null) {
    return null;
  }
  const bruto = valor as Record<string, unknown>;
  const { id, quando, criadoEm } = bruto;
  const telefone: unknown = bruto.telefone ?? null;
  const disparadoEm: unknown = bruto.disparadoEm ?? null;
  const contato = contatoDoLembrete(bruto.contato);
  if (typeof id !== 'string' || !EXPRESSAO_UUID.test(id) || contato === null) {
    return null;
  }
  if (typeof quando !== 'string' || !ehDataIso(quando) || typeof criadoEm !== 'string' || !ehDataIso(criadoEm)) {
    return null;
  }
  if (!telefoneOuNulo(telefone) || !dataIsoOuNula(disparadoEm)) {
    return null;
  }
  return { id, contato, telefone, quando, criadoEm, disparadoEm };
}
