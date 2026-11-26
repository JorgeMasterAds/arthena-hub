/**
 * Limitador de chamadas ao Nexus. Puro: o relógio e a espera entram por parâmetro, e os testes usam relógio falso.
 *
 * Conta cada requisição HTTP enviada ao Nexus (initialize, notificação, tools/list, tools/call, sessão refeita),
 * e não cada operação do CRM. Três janelas valem ao mesmo tempo: por minuto, por hora e por dia.
 * Se a próxima requisição cabe agora, ela passa. Se não cabe, espera até caber, mas só quando a espera não passa
 * de esperaMaximaMs. Passou disso, lança ErroLimiteChamadas com os segundos para tentar de novo.
 *
 * Chamada de fundo (descartarSemVaga) não espera: se não há vaga agora, ou se já há chamada do usuário esperando
 * vaga, é descartada na hora com ErroChamadaDescartada. Ela não entra na fila e não ocupa vaga.
 */

const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;
const DIA_MS = 24 * HORA_MS;

export interface LimitesChamadas {
  porMinuto: number;
  porHora: number;
  porDia: number;
  /** Maior espera que o app aceita antes de recusar com LIMITE_NEXUS. */
  esperaMaximaMs: number;
}

/** Limites do app para o Nexus. Ficam abaixo do limite da chave (20 por minuto, 200 por hora, 1.000 por dia). */
export const LIMITES_NEXUS: LimitesChamadas = {
  porMinuto: 15,
  porHora: 150,
  porDia: 700,
  esperaMaximaMs: 30_000,
};

/** Recusa de quem passou do limite e não cabe na espera máxima. segundos diz quando tentar de novo. */
export class ErroLimiteChamadas extends Error {
  readonly segundos: number;

  constructor(segundos: number) {
    super(`Limite de chamadas atingido. Tente de novo em ${segundos} s.`);
    this.name = 'ErroLimiteChamadas';
    this.segundos = segundos;
  }
}

/** Chamada de fundo que não coube na hora. Não foi executada e não ocupou vaga. */
export class ErroChamadaDescartada extends Error {
  constructor() {
    super('Chamada de fundo descartada: o limite do Nexus estava cheio.');
    this.name = 'ErroChamadaDescartada';
  }
}

export interface OpcoesExecucao {
  /** Chamada de fundo: se não há vaga agora, é descartada sem espera e sem fila. */
  descartarSemVaga?: boolean;
}

export interface Limitador {
  /** Roda a tarefa quando houver vaga nas três janelas. Lança ErroLimiteChamadas se a espera for maior que a máxima. */
  executar<T>(tarefa: () => Promise<T>, opcoes?: OpcoesExecucao): Promise<T>;
}

const esperarDeVerdade = (ms: number): Promise<void> => new Promise((resolver) => setTimeout(resolver, ms));

interface Janela {
  tamanhoMs: number;
  maximo: number;
  /** Instantes em que as requisições passaram, em ordem, só dentro da janela. */
  inicios: number[];
}

export function criarLimitador(
  limites: Partial<LimitesChamadas> = {},
  agora: () => number = () => Date.now(),
  esperar: (ms: number) => Promise<void> = esperarDeVerdade,
): Limitador {
  const cfg: LimitesChamadas = { ...LIMITES_NEXUS, ...limites };
  const janelas: Janela[] = [
    { tamanhoMs: MINUTO_MS, maximo: cfg.porMinuto, inicios: [] },
    { tamanhoMs: HORA_MS, maximo: cfg.porHora, inicios: [] },
    { tamanhoMs: DIA_MS, maximo: cfg.porDia, inicios: [] },
  ];
  // Cada reserva espera a anterior, para que as vagas sejam dadas na ordem em que foram pedidas.
  let fila: Promise<void> = Promise.resolve();
  // Reservas do usuário que esperam vaga. Chamada de fundo não passa na frente delas.
  let aguardando = 0;

  /** Quanto falta para caber mais uma requisição em todas as janelas. Zero quando cabe agora. */
  function esperaNecessaria(momento: number): number {
    let espera = 0;
    for (const janela of janelas) {
      while (janela.inicios.length > 0 && momento - (janela.inicios[0] ?? momento) >= janela.tamanhoMs) {
        janela.inicios.shift();
      }
      if (janela.inicios.length >= janela.maximo) {
        espera = Math.max(espera, (janela.inicios[0] ?? momento) + janela.tamanhoMs - momento);
      }
    }
    return espera;
  }

  async function reservarVaga(): Promise<void> {
    for (;;) {
      const momento = agora();
      const espera = esperaNecessaria(momento);
      if (espera === 0) {
        for (const janela of janelas) janela.inicios.push(momento);
        return;
      }
      if (espera > cfg.esperaMaximaMs) {
        throw new ErroLimiteChamadas(Math.ceil(espera / 1000));
      }
      await esperar(espera);
    }
  }

  return {
    executar<T>(tarefa: () => Promise<T>, opcoes: OpcoesExecucao = {}): Promise<T> {
      if (opcoes.descartarSemVaga === true && (aguardando > 0 || esperaNecessaria(agora()) > 0)) {
        return Promise.reject(new ErroChamadaDescartada());
      }
      aguardando += 1;
      const reserva = fila.then(async () => {
        try {
          await reservarVaga();
        } finally {
          aguardando -= 1;
        }
      });
      fila = reserva.catch(() => undefined);
      return reserva.then(tarefa);
    },
  };
}
