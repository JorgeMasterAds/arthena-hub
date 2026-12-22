/**
 * Sem resposta no processo principal: guarda, só em memória, a última leitura da lista de cada conta e junta todas as
 * contas no estado que o painel mostra. Nada vai para o disco: ao abrir o app de novo, as páginas leem a lista outra vez.
 *
 * A regra da linha fica na página (src/whatsapp/sem-resposta-leitura.ts). Aqui só se confere o formato do que chegou,
 * se guarda e se junta. Conversa que passa de 2 horas entra sozinha: a reavaliação roda a cada 60 s com o relógio.
 * Sem Electron: relógio, agendador e publicação entram por parâmetro, então os testes controlam o tempo.
 */
import { filtrarSemResposta, LIMITES_SEM_RESPOSTA } from '../core/sem-resposta';
import type { ContaId, EstadoSemResposta, ItemSemResposta } from '../core/tipos';

/** Intervalo da reavaliação, em milissegundos: as conversas passam a contar sozinhas com o tempo. */
export const INTERVALO_REAVALIACAO_MS = 60_000;

/** Telefone: só dígitos, de 8 a 15. */
const EXPRESSAO_TELEFONE = /^\d{8,15}$/;

export interface DependenciasSemResposta {
  /** Recebe o estado quando a lista muda. No app, vai para o painel. */
  publicar(estado: EstadoSemResposta): void;
  /** Relógio em milissegundos. Padrão: Date.now. */
  agora?(): number;
  /** Agenda a reavaliação periódica e devolve a função que a cancela. Padrão: setInterval. */
  agendarRepeticao?(tarefa: () => void, intervaloMs: number): () => void;
}

export interface ServicoSemResposta {
  /** Estado atual, com o relógio de agora. */
  obter(): EstadoSemResposta;
  /** Guarda a lista de uma conta. Leitura fora do formato é recusada (devolve false) e nada muda. */
  registrar(contaId: ContaId, dados: unknown): boolean;
  /** Lista atual de contas: a conta que saiu deixa de contar. */
  sincronizarContas(contaIds: ContaId[]): void;
  /** Para a reavaliação periódica (ao fechar o app). */
  parar(): void;
}

/**
 * Confere a leitura que a página enviou: {itens: [...]}, com no máximo o limite de conversas, e cada conversa com nome,
 * telefone, hora e momento no formato certo. Devolve só os campos conhecidos (texto de mensagem nunca entra), ou null
 * quando algo está fora do formato.
 */
export function validarLeituraSemResposta(dados: unknown): ItemSemResposta[] | null {
  if (typeof dados !== 'object' || dados === null) {
    return null;
  }
  const itens = (dados as Record<string, unknown>).itens;
  if (!Array.isArray(itens) || itens.length > LIMITES_SEM_RESPOSTA.conversas) {
    return null;
  }
  const validos: ItemSemResposta[] = [];
  for (const entrada of itens) {
    const valido = validarItem(entrada);
    if (valido === null) {
      return null;
    }
    validos.push(valido);
  }
  return validos;
}

function validarItem(entrada: unknown): ItemSemResposta | null {
  if (typeof entrada !== 'object' || entrada === null) {
    return null;
  }
  const campos = entrada as Record<string, unknown>;
  const { nome, telefone, rotuloHora, quandoMs } = campos;
  if (typeof nome !== 'string' || nome.length === 0 || nome.length > LIMITES_SEM_RESPOSTA.nome) {
    return null;
  }
  if (typeof rotuloHora !== 'string' || rotuloHora.length === 0 || rotuloHora.length > LIMITES_SEM_RESPOSTA.rotuloHora) {
    return null;
  }
  if (typeof quandoMs !== 'number' || !Number.isFinite(quandoMs)) {
    return null;
  }
  let telefoneValido: string | null = null;
  if (telefone !== null) {
    if (typeof telefone !== 'string' || !EXPRESSAO_TELEFONE.test(telefone)) {
      return null;
    }
    telefoneValido = telefone;
  }
  return { nome, telefone: telefoneValido, rotuloHora, quandoMs };
}

/**
 * Pedido do painel para abrir uma conversa da lista: nome e telefone (dígitos, ou nulo). Null quando fora do formato.
 * Quem chama confere a conta antes.
 */
export function validarPedidoAbrirSemResposta(dados: Record<string, unknown>): { nome: string; telefone: string | null } | null {
  const { nome, telefone } = dados;
  if (typeof nome !== 'string' || nome.length === 0 || nome.length > LIMITES_SEM_RESPOSTA.nome) {
    return null;
  }
  if (telefone === undefined || telefone === null) {
    return { nome, telefone: null };
  }
  if (typeof telefone !== 'string' || !EXPRESSAO_TELEFONE.test(telefone)) {
    return null;
  }
  return { nome, telefone };
}

function estadosIguais(a: EstadoSemResposta, b: EstadoSemResposta): boolean {
  return (
    a.itens.length === b.itens.length &&
    a.itens.every((item, indice) => {
      const outro = b.itens[indice];
      return (
        item.contaId === outro.contaId &&
        item.nome === outro.nome &&
        item.telefone === outro.telefone &&
        item.rotuloHora === outro.rotuloHora &&
        item.quandoMs === outro.quandoMs
      );
    })
  );
}

function agendarComIntervalo(tarefa: () => void, intervaloMs: number): () => void {
  const identificador = setInterval(tarefa, intervaloMs);
  return () => clearInterval(identificador);
}

function motivoDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.name : 'desconhecido';
}

export function criarServicoSemResposta(dependencias: DependenciasSemResposta): ServicoSemResposta {
  const agora = dependencias.agora ?? (() => Date.now());
  const agendarRepeticao = dependencias.agendarRepeticao ?? agendarComIntervalo;
  const porConta = new Map<ContaId, ItemSemResposta[]>();
  let publicado: EstadoSemResposta = { itens: [] };

  function obter(): EstadoSemResposta {
    const todas: ItemSemResposta[] = [];
    for (const itens of porConta.values()) {
      todas.push(...itens);
    }
    return { itens: filtrarSemResposta(todas, agora()) };
  }

  /** Publica só quando a lista muda. Erro na publicação não derruba o processo: a próxima reavaliação tenta de novo. */
  function reavaliar(): void {
    try {
      const atual = obter();
      if (estadosIguais(publicado, atual)) {
        return;
      }
      publicado = atual;
      dependencias.publicar(atual);
    } catch (erro) {
      console.error('Não consegui atualizar as conversas sem resposta.', motivoDoErro(erro));
    }
  }

  const cancelarReavaliacao = agendarRepeticao(reavaliar, INTERVALO_REAVALIACAO_MS);

  return {
    obter,
    registrar(contaId, dados) {
      const itens = validarLeituraSemResposta(dados);
      if (itens === null) {
        return false;
      }
      porConta.set(
        contaId,
        itens.map((item) => ({ ...item, contaId })),
      );
      reavaliar();
      return true;
    },
    sincronizarContas(contaIds) {
      const atuais = new Set(contaIds);
      let mudou = false;
      for (const contaId of [...porConta.keys()]) {
        if (!atuais.has(contaId)) {
          porConta.delete(contaId);
          mudou = true;
        }
      }
      if (mudou) {
        reavaliar();
      }
    },
    parar() {
      cancelarReavaliacao();
    },
  };
}
