import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { ErroApp } from '../core/erros';
import {
  calcularQuandoLembrar,
  contatoDoLembrete,
  type ItemLembrarConversa,
  lerItemLembrar,
  type OpcaoLembrarConversa,
  telefoneDoLembrete,
  vencidosEm,
} from '../core/lembrar-conversa';
import type { ContaId } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import { type Caminhos, pastaDaConta } from './caminhos';

/**
 * Lembretes de uma conversa do WhatsApp ("Lembrar desta conversa"). Cada conta tem o próprio lembrar-conversa.json,
 * dentro da pasta da conta. Separado dos lembretes de retorno (lembretes.json): não aparece na aba Notas nem na lista.
 */

/** Intervalo da verificação dos vencidos. Igual ao dos lembretes de retorno. */
const INTERVALO_VERIFICACAO_MS = 30_000;
const NOME_ARQUIVO = 'lembrar-conversa.json';

/** Lembrete vencido, com a conta a que pertence. É o que o aviso recebe. */
export interface LembreteDeConversa extends ItemLembrarConversa {
  contaId: ContaId;
}

/** Dependências do serviço. Relógio, aviso, agenda e lista de contas trocam-se nos testes. */
export interface DependenciasLembrarConversa {
  caminhos: Caminhos;
  /** Mostra o aviso de um lembrete vencido. Chamado uma vez por lembrete. */
  notificar?: (lembrete: LembreteDeConversa) => void;
  /**
   * Diz se o sistema consegue mostrar avisos agora. Se não consegue, o lembrete não é marcado como avisado
   * e continua pendente para a próxima verificação. Padrão: sempre consegue.
   */
  podeNotificar?: () => boolean;
  /** Relógio em milissegundos desde 1970. Padrão: a hora do sistema. */
  relogio?: () => number;
  /** Repete o passo no intervalo dado e devolve a função que cancela a repetição. */
  agendar?: (passo: () => void, intervaloMs: number) => () => void;
  /** Contas cujos lembretes a verificação lê (a lista atual de contas). Padrão: nenhuma. */
  listarContaIds?: () => readonly ContaId[];
}

export interface ServicoLembrarConversa {
  /** Grava o lembrete da conversa na conta, com o horário da opção. Não envia nada no WhatsApp. */
  criar(
    contaId: ContaId,
    contato: string,
    telefone: string | null,
    opcao: OpcaoLembrarConversa
  ): Promise<ItemLembrarConversa>;
  /** Lembretes da conta, ordenados pela data. */
  listar(contaId: ContaId): Promise<ItemLembrarConversa[]>;
  /** Liga a verificação a cada 30 s. A primeira passada roda na hora. Chamar de novo não agenda outra. */
  iniciarVerificacao(): Promise<void>;
  /** Para a verificação (ao fechar o app). */
  pararVerificacao(): void;
  /** Uma passada agora: avisa os vencidos que ainda não avisaram e devolve esses lembretes. */
  verificarAgora(): Promise<LembreteDeConversa[]>;
}

/** Agenda padrão: repetição com setInterval. */
function agendarComIntervalo(passo: () => void, intervaloMs: number): () => void {
  const temporizador = setInterval(passo, intervaloMs);
  return () => clearInterval(temporizador);
}

/** Itens válidos do arquivo. Arquivo que não é uma lista vira lista vazia. */
function lerItens(bruto: unknown): ItemLembrarConversa[] {
  if (!Array.isArray(bruto)) {
    return [];
  }
  return bruto
    .map((item) => lerItemLembrar(item))
    .filter((item): item is ItemLembrarConversa => item !== null);
}

/**
 * Altera a lista do disco mexendo só nos itens válidos. Itens com formato errado (editados à mão) não somem:
 * voltam para o arquivo no fim da lista, do jeito que estavam.
 */
function alterarItens(
  bruto: unknown,
  mudar: (itens: ItemLembrarConversa[]) => ItemLembrarConversa[]
): unknown[] {
  const itens: unknown[] = Array.isArray(bruto) ? bruto : bruto === null || bruto === undefined ? [] : [bruto];
  const invalidos = itens.filter((item) => lerItemLembrar(item) === null);
  return [...mudar(lerItens(itens)), ...invalidos];
}

/** Lembretes de conversa: criação, lista e verificação dos vencidos, conta por conta. */
export function criarServicoLembrarConversa(dependencias: DependenciasLembrarConversa): ServicoLembrarConversa {
  const relogio: () => number = dependencias.relogio ?? (() => Date.now());
  const notificar: (lembrete: LembreteDeConversa) => void = dependencias.notificar ?? (() => undefined);
  const podeNotificar: () => boolean = dependencias.podeNotificar ?? (() => true);
  const agendar: (passo: () => void, intervaloMs: number) => () => void = dependencias.agendar ?? agendarComIntervalo;
  const listarContaIds: () => readonly ContaId[] = dependencias.listarContaIds ?? (() => []);
  let cancelarAgenda: (() => void) | null = null;
  let verificando = false;

  // pastaDaConta recusa ids fora do padrão antes de qualquer acesso ao disco.
  const arquivoDaConta = (contaId: ContaId): string =>
    join(pastaDaConta(dependencias.caminhos, contaId), NOME_ARQUIVO);

  async function verificarAgora(): Promise<LembreteDeConversa[]> {
    // Se a passada anterior ainda não terminou, esta não roda: nenhum aviso sai duas vezes.
    if (verificando) {
      return [];
    }
    verificando = true;
    try {
      const agora = relogio();
      // Lê antes: sem nenhum vencido em nenhuma conta, nada é gravado no disco.
      const comVencidos: ContaId[] = [];
      for (const contaId of listarContaIds()) {
        try {
          const itens = lerItens(await lerJson<unknown>(arquivoDaConta(contaId), []));
          if (vencidosEm(itens, agora).length > 0) {
            comVencidos.push(contaId);
          }
        } catch {
          console.error('Não consegui ler os lembretes de uma conversa.');
        }
      }
      // Sem como mostrar o aviso, não marca: o lembrete fica pendente e avisa quando o sistema voltar a permitir.
      if (comVencidos.length === 0 || !podeNotificar()) {
        return [];
      }
      const marca = new Date(agora).toISOString();
      const avisados: LembreteDeConversa[] = [];
      for (const contaId of comVencidos) {
        try {
          let vencidos: ItemLembrarConversa[] = [];
          // Marca como avisado antes de mostrar: se o app fechar no meio, o aviso não se repete ao reabrir.
          await alterarJson<unknown>(arquivoDaConta(contaId), [], (atual) =>
            alterarItens(atual, (itens) => {
              vencidos = vencidosEm(itens, agora);
              const ids = new Set(vencidos.map((item) => item.id));
              return itens.map((item) => (ids.has(item.id) ? { ...item, disparadoEm: marca } : item));
            })
          );
          for (const item of vencidos) {
            const lembrete: LembreteDeConversa = { ...item, contaId, disparadoEm: marca };
            avisados.push(lembrete);
            try {
              notificar(lembrete);
            } catch {
              console.error('Não consegui mostrar o aviso de um lembrete de conversa.');
            }
          }
        } catch {
          console.error('Não consegui marcar os lembretes de uma conversa como avisados.');
        }
      }
      return avisados;
    } finally {
      verificando = false;
    }
  }

  /** Passada que não lança: falha de disco vira aviso no console e a verificação segue nas próximas. */
  async function passoSeguro(): Promise<void> {
    try {
      await verificarAgora();
    } catch {
      console.error('Não consegui verificar os lembretes de conversa.');
    }
  }

  return {
    async criar(contaId, contato, telefone, opcao) {
      const arquivo = arquivoDaConta(contaId);
      const nome = contatoDoLembrete(contato);
      if (nome === null) {
        throw new ErroApp('Não encontrei o contato desta conversa.', 'SEM_CONTATO');
      }
      const agora = new Date(relogio());
      const novo: ItemLembrarConversa = {
        id: randomUUID(),
        contato: nome,
        telefone: telefoneDoLembrete(telefone),
        quando: calcularQuandoLembrar(opcao, agora).toISOString(),
        criadoEm: agora.toISOString(),
        disparadoEm: null,
      };
      await alterarJson<unknown>(arquivo, [], (atual) => alterarItens(atual, (itens) => [...itens, novo]));
      return novo;
    },

    async listar(contaId) {
      const itens = lerItens(await lerJson<unknown>(arquivoDaConta(contaId), []));
      return itens.sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
    },

    iniciarVerificacao() {
      if (cancelarAgenda !== null) {
        return Promise.resolve();
      }
      cancelarAgenda = agendar(() => {
        void passoSeguro();
      }, INTERVALO_VERIFICACAO_MS);
      return passoSeguro();
    },

    pararVerificacao() {
      cancelarAgenda?.();
      cancelarAgenda = null;
    },

    verificarAgora,
  };
}
