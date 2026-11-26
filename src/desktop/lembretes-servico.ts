import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { idContaValido } from '../core/contas';
import { ErroApp } from '../core/erros';
import { LIMITE_MOTIVO_LEMBRETE, ehDataIso } from '../core/lembretes';
import { LIMITE_CONTATO } from '../core/notas';
import type { ContaId, DadosNovoLembrete, Lembrete } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';

/** Intervalo da verificação dos lembretes vencidos. */
export const INTERVALO_VERIFICACAO_MS = 30_000;
// As regras compartilhadas com o painel ficam em core/lembretes. Reexportadas aqui para o IPC e os testes.
export { LIMITE_MOTIVO_LEMBRETE, ehDataIso };

/** Lembrete como fica no disco: além dos dados públicos, guarda quando o aviso foi mostrado. */
export interface RegistroLembrete extends Lembrete {
  /** ISO 8601 de quando o aviso foi mostrado. null enquanto não avisou. Cada lembrete avisa uma só vez. */
  disparadoEm: string | null;
}

/** Dependências do serviço. A pasta de dados guarda o lembretes.json. Relógio, aviso e agenda trocam-se nos testes. */
export interface DependenciasLembretes {
  caminhos: Caminhos;
  /** Mostra o aviso de um lembrete vencido. É chamado uma vez por lembrete. */
  notificar?: (lembrete: Lembrete) => void;
  /**
   * Diz se o sistema consegue mostrar avisos agora. Se não consegue, o lembrete não é marcado como avisado
   * e continua pendente para a próxima verificação. Padrão: sempre consegue.
   */
  podeNotificar?: () => boolean;
  /** Relógio em milissegundos desde 1970. Padrão: a hora do sistema. */
  relogio?: () => number;
  /** Repete o passo no intervalo dado e devolve a função que cancela a repetição. */
  agendar?: (passo: () => void, intervaloMs: number) => () => void;
}

/** Lembretes de retorno com um contato. */
export interface ServicoLembretes {
  /** Sem contaId, lista os lembretes de todas as contas. Ordenados pela data do retorno. */
  listar(contaId?: ContaId): Promise<Lembrete[]>;
  criar(dados: DadosNovoLembrete): Promise<Lembrete>;
  /** Marca como concluído. Concluir de novo não muda nada. */
  concluir(id: string): Promise<Lembrete>;
  excluir(id: string): Promise<void>;
  /**
   * Liga a verificação a cada 30 s. A primeira passada roda na hora, e a promessa termina quando ela acaba.
   * Chamar de novo não agenda outra verificação.
   */
  iniciarVerificacao(): Promise<void>;
  /** Para a verificação (ao fechar o app). */
  pararVerificacao(): void;
  /** Uma passada agora: avisa os lembretes vencidos que ainda não avisaram e devolve esses lembretes. */
  verificarAgora(): Promise<Lembrete[]>;
}

/**
 * Lembretes vencidos: a data já chegou até o momento dado, o lembrete não foi concluído e ainda não avisou.
 * Função pura: o relógio entra como parâmetro. Devolve uma cópia ordenada pela data.
 */
export function vencidosEm(lista: readonly RegistroLembrete[], agora: number): RegistroLembrete[] {
  return ordenarPorQuando(
    lista.filter((item) => item.concluidoEm === null && item.disparadoEm === null && Date.parse(item.quando) <= agora),
  );
}

/**
 * Confere os dados de um lembrete novo. Devolve os dados limpos (contato sem espaços das pontas, data em UTC)
 * ou lança ErroApp com a mensagem para a tela.
 */
export function validarNovoLembrete(dados: DadosNovoLembrete): DadosNovoLembrete {
  if (!idContaValido(dados.contaId)) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
  const contato = dados.contato.trim();
  if (contato === '') {
    throw new ErroApp('Informe o contato do retorno.', 'CONTATO_OBRIGATORIO');
  }
  if (Array.from(contato).length > LIMITE_CONTATO) {
    throw new ErroApp(`O contato pode ter no máximo ${LIMITE_CONTATO} caracteres.`, 'CONTATO_INVALIDO');
  }
  const motivo = dados.motivo.trim();
  const tamanhoMotivo = Array.from(motivo).length;
  if (tamanhoMotivo === 0) {
    throw new ErroApp('Escreva o motivo do retorno.', 'MOTIVO_OBRIGATORIO');
  }
  if (tamanhoMotivo > LIMITE_MOTIVO_LEMBRETE) {
    throw new ErroApp(`O motivo pode ter no máximo ${LIMITE_MOTIVO_LEMBRETE} caracteres.`, 'MOTIVO_INVALIDO');
  }
  if (!ehDataIso(dados.quando)) {
    throw new ErroApp('Data ou hora inválida. Confira o dia e o horário.', 'DATA_INVALIDA');
  }
  return {
    contaId: dados.contaId,
    contato,
    quando: new Date(Date.parse(dados.quando)).toISOString(),
    motivo
  };
}

/** Dígitos do telefone, quando o contato é um número (com ou sem máscara). Nome devolve null. */
export function telefoneDoContato(contato: string): string | null {
  const limpo = contato.trim();
  if (!/^\+?[\d\s().-]+$/.test(limpo)) {
    return null;
  }
  const digitos = limpo.replace(/\D/g, '');
  return digitos.length >= 8 ? digitos : null;
}

function ordenarPorQuando<T extends Lembrete>(lista: readonly T[]): T[] {
  return [...lista].sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
}

/** Lembrete sem o campo interno de aviso. É o que sai do serviço. */
function paraLembrete(registro: RegistroLembrete): Lembrete {
  return {
    id: registro.id,
    contaId: registro.contaId,
    contato: registro.contato,
    quando: registro.quando,
    motivo: registro.motivo,
    criadoEm: registro.criadoEm,
    concluidoEm: registro.concluidoEm
  };
}

/** Lê um item do disco. Item com formato errado devolve null (o arquivo pode ter sido editado à mão). */
function lerRegistro(valor: unknown): RegistroLembrete | null {
  if (typeof valor !== 'object' || valor === null) {
    return null;
  }
  const bruto = valor as Record<string, unknown>;
  const { id, contaId, contato, quando, motivo, criadoEm } = bruto;
  // Lembretes antigos ou editados à mão podem não ter os campos de data: vazio conta como nulo.
  const concluidoEm = bruto.concluidoEm ?? null;
  const disparadoEm = bruto.disparadoEm ?? null;
  const textoOuNulo = (campo: unknown): campo is string | null => campo === null || typeof campo === 'string';
  if (
    typeof id !== 'string' ||
    typeof contaId !== 'string' ||
    typeof contato !== 'string' ||
    typeof quando !== 'string' ||
    typeof motivo !== 'string' ||
    typeof criadoEm !== 'string' ||
    !textoOuNulo(concluidoEm) ||
    !textoOuNulo(disparadoEm)
  ) {
    return null;
  }
  return { id, contaId, contato, quando, motivo, criadoEm, concluidoEm, disparadoEm };
}

/** Lê a lista inteira do disco, descartando itens com formato errado. */
function lerRegistros(bruto: unknown): RegistroLembrete[] {
  if (!Array.isArray(bruto)) {
    return [];
  }
  return bruto.map(lerRegistro).filter((registro): registro is RegistroLembrete => registro !== null);
}

/**
 * Altera a lista do disco mexendo só nos itens válidos. Itens com formato errado (editados à mão, de outra versão)
 * não somem: voltam para o arquivo no fim da lista, do jeito que estavam.
 */
function alterarRegistros(bruto: unknown, mudar: (registros: RegistroLembrete[]) => RegistroLembrete[]): unknown[] {
  const itens: unknown[] = Array.isArray(bruto) ? bruto : bruto === null || bruto === undefined ? [] : [bruto];
  const invalidos = itens.filter((item) => lerRegistro(item) === null);
  return [...mudar(lerRegistros(itens)), ...invalidos];
}

function registroOuErro(registros: readonly RegistroLembrete[], id: string): RegistroLembrete {
  const registro = registros.find((item) => item.id === id);
  if (registro === undefined) {
    throw new ErroApp('Lembrete não encontrado.', 'LEMBRETE_NAO_ENCONTRADO');
  }
  return registro;
}

/** Agenda padrão: repetição com setInterval. */
function agendarComIntervalo(passo: () => void, intervaloMs: number): () => void {
  const temporizador = setInterval(passo, intervaloMs);
  return () => clearInterval(temporizador);
}

/** Lembretes de retorno: lista, criação, conclusão, exclusão e verificação dos vencidos. */
export function criarServicoLembretes(dependencias: DependenciasLembretes): ServicoLembretes {
  const arquivo = join(dependencias.caminhos.dados, 'lembretes.json');
  const relogio: () => number = dependencias.relogio ?? (() => Date.now());
  const notificar: (lembrete: Lembrete) => void = dependencias.notificar ?? (() => undefined);
  const podeNotificar: () => boolean = dependencias.podeNotificar ?? (() => true);
  const agendar: (passo: () => void, intervaloMs: number) => () => void =
    dependencias.agendar ?? agendarComIntervalo;
  let cancelarAgenda: (() => void) | null = null;
  let verificando = false;

  async function verificarAgora(): Promise<Lembrete[]> {
    // Se a passada anterior ainda não terminou, esta não roda: nenhum aviso sai duas vezes.
    if (verificando) {
      return [];
    }
    verificando = true;
    try {
      const agora = relogio();
      // Lê antes: sem nenhum vencido, a verificação não grava nada no disco.
      if (vencidosEm(lerRegistros(await lerJson<unknown>(arquivo, [])), agora).length === 0) {
        return [];
      }
      // Sem como mostrar o aviso, não marca: o lembrete fica pendente e avisa quando o sistema voltar a permitir.
      if (!podeNotificar()) {
        return [];
      }
      const marca = new Date(agora).toISOString();
      let vencidos: RegistroLembrete[] = [];
      // Marca como avisado antes de mostrar: se o app fechar no meio, o aviso não se repete ao reabrir.
      await alterarJson<unknown>(arquivo, [], (atual) =>
        alterarRegistros(atual, (registros) => {
          vencidos = vencidosEm(registros, agora);
          const ids = new Set(vencidos.map((registro) => registro.id));
          return registros.map((registro) => (ids.has(registro.id) ? { ...registro, disparadoEm: marca } : registro));
        })
      );
      for (const registro of vencidos) {
        try {
          notificar(paraLembrete(registro));
        } catch {
          console.error('Não consegui mostrar o aviso de um lembrete de retorno.');
        }
      }
      return vencidos.map(paraLembrete);
    } finally {
      verificando = false;
    }
  }

  /** Passada que não lança: falha de disco vira aviso no console e a verificação segue nas próximas. */
  async function passoSeguro(): Promise<void> {
    try {
      await verificarAgora();
    } catch {
      console.error('Não consegui verificar os lembretes de retorno.');
    }
  }

  return {
    async listar(contaId) {
      const registros = lerRegistros(await lerJson<unknown>(arquivo, []));
      const filtrados = registros.filter((registro) => contaId === undefined || registro.contaId === contaId);
      return ordenarPorQuando(filtrados).map(paraLembrete);
    },

    async criar(entrada) {
      const dados = validarNovoLembrete(entrada);
      const novo: RegistroLembrete = {
        id: randomUUID(),
        contaId: dados.contaId,
        contato: dados.contato,
        quando: dados.quando,
        motivo: dados.motivo,
        criadoEm: new Date(relogio()).toISOString(),
        concluidoEm: null,
        disparadoEm: null
      };
      await alterarJson<unknown>(arquivo, [], (atual) => alterarRegistros(atual, (registros) => [...registros, novo]));
      return paraLembrete(novo);
    },

    async concluir(id) {
      const agora = new Date(relogio()).toISOString();
      const gravados = await alterarJson<unknown>(arquivo, [], (atual) =>
        alterarRegistros(atual, (lista) => {
          // Já concluído: a lista volta igual. Id inexistente: erro, e o arquivo não é gravado.
          if (registroOuErro(lista, id).concluidoEm !== null) {
            return lista;
          }
          return lista.map((registro) => (registro.id === id ? { ...registro, concluidoEm: agora } : registro));
        })
      );
      return paraLembrete(registroOuErro(lerRegistros(gravados), id));
    },

    async excluir(id) {
      await alterarJson<unknown>(arquivo, [], (atual) =>
        alterarRegistros(atual, (lista) => {
          registroOuErro(lista, id);
          return lista.filter((registro) => registro.id !== id);
        })
      );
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

    verificarAgora
  };
}
