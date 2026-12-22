/**
 * Controle da reinjeção: agrupa as mudanças da página e garante um único elemento de cada tipo.
 * Funções puras; o relógio entra por parâmetro, então os testes controlam o tempo.
 */

/** Atraso da reinjeção, em milissegundos: junta as mudanças da página em uma passada só. */
export const ATRASO_REINJECAO_MS = 150;

/** Teto de espera: mesmo com a página mudando sem parar, a reinjeção roda dentro deste tempo. */
export const TETO_REINJECAO_MS = 1000;

export interface RelogioDebounce {
  agendar(executar: () => void, atrasoMs: number): unknown;
  cancelar(identificador: unknown): void;
  agora(): number;
}

export interface Debounce {
  acionar(): void;
  cancelar(): void;
}

/**
 * Debounce com teto. Cada acionamento reagenda a execução para atrasoMs depois do último. Se os acionamentos
 * não param, a execução acontece no máximo tetoMs depois do primeiro acionamento da rodada.
 */
export function criarDebounce(
  executar: () => void,
  opcoes: { atrasoMs: number; tetoMs: number; relogio: RelogioDebounce }
): Debounce {
  const { relogio } = opcoes;
  let agendado: unknown = null;
  let inicio: number | null = null;

  function disparar(): void {
    agendado = null;
    inicio = null;
    executar();
  }

  return {
    acionar(): void {
      const agora = relogio.agora();
      const inicioDaRodada = inicio ?? agora;
      inicio = inicioDaRodada;
      if (agendado !== null) {
        relogio.cancelar(agendado);
      }
      const restante = Math.max(0, opcoes.tetoMs - (agora - inicioDaRodada));
      agendado = relogio.agendar(disparar, Math.min(opcoes.atrasoMs, restante));
    },
    cancelar(): void {
      if (agendado !== null) {
        relogio.cancelar(agendado);
      }
      agendado = null;
      inicio = null;
    },
  };
}

/**
 * Registro de seletores ausentes. Avisa uma vez por seletor até ele voltar a aparecer, para o console não
 * encher a cada mudança da página.
 */
export function criarRegistroDeAusencias(aviso: (mensagem: string) => void): {
  ausente(nome: string): void;
  presente(nome: string): void;
} {
  const ausentes = new Set<string>();
  return {
    ausente(nome: string): void {
      if (ausentes.has(nome)) {
        return;
      }
      ausentes.add(nome);
      aviso(`[ARTHENA] seletor ausente: ${nome}`);
    },
    presente(nome: string): void {
      ausentes.delete(nome);
    },
  };
}

/**
 * Garante um único elemento. Sem nenhum, cria. Com vários, mantém o primeiro e descarta os outros.
 * Usado para impedir que a reinjeção duplique os elementos da Arthena Hub.
 */
export function garantirUnica<T>(existentes: readonly T[], criar: () => T, descartar: (sobra: T) => void): T {
  if (existentes.length === 0) {
    return criar();
  }
  for (const sobra of existentes.slice(1)) {
    descartar(sobra);
  }
  return existentes[0];
}
