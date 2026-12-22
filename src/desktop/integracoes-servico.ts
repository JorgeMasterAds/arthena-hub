import { homedir } from 'node:os';
import { join } from 'node:path';
import { descreverErro } from '../core/erros';
import { type AdaptadorIntegracao, calcularStatus, NOMES_INTEGRACAO, type UltimoTesteIntegracao } from '../core/integracoes';
import type { EstadoIntegracao, IdIntegracao, ResultadoDeteccaoIntegracao, ResultadoTesteIntegracao } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';
import type { ServicoCrm } from './crm-servico';
import { detectarNexusClaudeCode } from './detectar-claude-code';

/** Lista, testa e conecta as integrações da tela Configurações > Integrações. */
export interface ServicoIntegracoes {
  listar(): Promise<EstadoIntegracao[]>;
  testar(id: IdIntegracao): Promise<ResultadoTesteIntegracao>;
  desconectar(id: IdIntegracao): Promise<EstadoIntegracao[]>;
  ativar(id: 'google-agenda', ativo: boolean): Promise<EstadoIntegracao[]>;
  detectar(id: 'crm'): Promise<ResultadoDeteccaoIntegracao>;
  /** Grava o resultado de um teste feito em segundo plano (ao abrir o app), sem rodar o teste da integração. */
  registrarTesteAutomatico(id: IdIntegracao, resultado: { ok: boolean; mensagem: string }): Promise<void>;
}

/** Integrações com adaptador próprio. O Google Agenda não tem adaptador: é só um flag guardado aqui. */
type IdComAdaptador = Exclude<IdIntegracao, 'google-agenda'>;

/** Ordem dos cards na tela. */
const ORDEM: readonly IdIntegracao[] = ['crm', 'google-agenda'];

/** Estado de uma integração no arquivo integracoes/estado.json. Nunca contém segredo. */
export interface EntradaEstado {
  ultimoTeste: UltimoTesteIntegracao | null;
  /** Usado só pelo Google Agenda: ligado ou desligado pelo usuário. */
  ativo?: boolean;
}

export type EstadoGuardado = Partial<Record<IdIntegracao, EntradaEstado>>;

/** O que o adaptador respondeu sobre a configuração: configurado ou não, ou o erro que ele lançou. */
export type RespostaConfiguracao = { configurado: boolean } | { erro: string };

function ehRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function lerUltimoTeste(bruto: unknown): UltimoTesteIntegracao | null {
  if (
    !ehRegistro(bruto) ||
    typeof bruto.ok !== 'boolean' ||
    typeof bruto.mensagem !== 'string' ||
    typeof bruto.em !== 'string'
  ) {
    return null;
  }
  return { ok: bruto.ok, mensagem: bruto.mensagem, em: bruto.em };
}

/**
 * Lê o estado guardado e descarta o que não tem o formato esperado.
 * Um arquivo estranho não derruba a tela: a entrada inválida simplesmente deixa de contar.
 */
export function lerEstadoGuardado(bruto: unknown): EstadoGuardado {
  const estado: EstadoGuardado = {};
  if (!ehRegistro(bruto)) {
    return estado;
  }
  for (const id of ORDEM) {
    const entrada = bruto[id];
    if (!ehRegistro(entrada)) {
      continue;
    }
    const lida: EntradaEstado = { ultimoTeste: lerUltimoTeste(entrada.ultimoTeste) };
    if (typeof entrada.ativo === 'boolean') {
      lida.ativo = entrada.ativo;
    }
    estado[id] = lida;
  }
  return estado;
}

/** Monta o card de uma integração a partir da resposta do adaptador. Função pura. */
export function montarEstado(
  id: IdIntegracao,
  resposta: RespostaConfiguracao,
  ultimoTeste: UltimoTesteIntegracao | null
): EstadoIntegracao {
  const base = { id, nome: NOMES_INTEGRACAO[id], testadaEm: ultimoTeste?.em ?? null };
  if ('erro' in resposta) {
    return { ...base, status: 'erro', detalhe: resposta.erro };
  }
  const { status, detalhe } = calcularStatus(resposta.configurado, ultimoTeste);
  return { ...base, status, detalhe };
}

/** Monta os seis cards na ordem da tela. Função pura: não lê disco nem chama adaptador. */
export function montarListagem(
  estadoGuardado: EstadoGuardado,
  respostas: Record<IdIntegracao, RespostaConfiguracao>
): EstadoIntegracao[] {
  return ORDEM.map((id) => montarEstado(id, respostas[id], estadoGuardado[id]?.ultimoTeste ?? null));
}

/** Link de exemplo do Google Agenda. Monta só o endereço: nenhuma chamada de rede. */
export function linkExemploGoogleAgenda(): string {
  const link = new URL('https://calendar.google.com/calendar/render');
  link.searchParams.set('action', 'TEMPLATE');
  link.searchParams.set('text', 'Teste do Arthena Hub');
  return link.href;
}

/** Só os campos que a detecção achou, para entregar ao serviço certo. Os valores não voltam para a tela. */
function escolherCampos<T extends string>(
  valores: Record<string, string>,
  campos: readonly T[]
): Partial<Record<T, string>> {
  const escolhidos: Partial<Record<T, string>> = {};
  for (const campo of campos) {
    const valor = valores[campo];
    if (valor !== undefined && valor !== '') {
      escolhidos[campo] = valor;
    }
  }
  return escolhidos;
}

/**
 * Serviço das integrações. O estado de cada uma (último teste e flag ligado) fica em integracoes/estado.json,
 * sem segredos. Os segredos ficam no cofre, guardados pelo serviço de cada integração.
 */
export function criarServicoIntegracoes(deps: {
  caminhos: Caminhos;
  adaptadores: Record<IdComAdaptador, AdaptadorIntegracao>;
  crm: ServicoCrm;
  /** Pasta onde ficam o .claude.json e o .claude/.env. Padrão: a pasta pessoal do usuário. */
  pastaUsuario?: string;
}): ServicoIntegracoes {
  const { adaptadores, crm } = deps;
  const arquivo = join(deps.caminhos.dados, 'integracoes', 'estado.json');
  const pastaUsuario = deps.pastaUsuario ?? homedir();

  async function lerEstado(): Promise<EstadoGuardado> {
    return lerEstadoGuardado(await lerJson<unknown>(arquivo, {}));
  }

  /** Altera a entrada de uma integração dentro da fila de gravação: duas alterações seguidas não se perdem. */
  async function alterarEntrada(id: IdIntegracao, alterar: (entrada: EntradaEstado) => EntradaEstado): Promise<void> {
    await alterarJson<EstadoGuardado>(arquivo, {}, (atual) => {
      const estado = lerEstadoGuardado(atual);
      const novo: EstadoGuardado = { ...estado };
      novo[id] = alterar(estado[id] ?? { ultimoTeste: null });
      return novo;
    });
  }

  /** Pergunta ao adaptador se a integração está configurada. Um erro vira resposta com erro, sem derrubar a lista. */
  async function respostaDe(id: IdIntegracao, estado: EstadoGuardado): Promise<RespostaConfiguracao> {
    try {
      if (id === 'google-agenda') {
        return { configurado: estado[id]?.ativo === true };
      }
      return { configurado: await adaptadores[id].configurado() };
    } catch (erro) {
      return { erro: descreverErro(erro).erro };
    }
  }

  /** Roda o teste da integração. Nunca lança: erro vira ok false. */
  async function executarTeste(id: IdIntegracao, estado: EstadoGuardado): Promise<{ ok: boolean; mensagem: string }> {
    if (id === 'google-agenda') {
      if (estado[id]?.ativo !== true) {
        return { ok: false, mensagem: 'Ative o Google Agenda antes de testar.' };
      }
      return { ok: true, mensagem: `Link de exemplo montado: ${linkExemploGoogleAgenda()}` };
    }
    try {
      return await adaptadores[id].testar();
    } catch (erro) {
      return { ok: false, mensagem: descreverErro(erro).erro };
    }
  }

  async function estadoDe(id: IdIntegracao): Promise<EstadoIntegracao> {
    const estado = await lerEstado();
    return montarEstado(id, await respostaDe(id, estado), estado[id]?.ultimoTeste ?? null);
  }

  async function listar(): Promise<EstadoIntegracao[]> {
    const estado = await lerEstado();
    const respostas = {} as Record<IdIntegracao, RespostaConfiguracao>;
    await Promise.all(
      ORDEM.map(async (id) => {
        respostas[id] = await respostaDe(id, estado);
      })
    );
    return montarListagem(estado, respostas);
  }

  return {
    listar,

    async testar(id) {
      const resultado = await executarTeste(id, await lerEstado());
      await alterarEntrada(id, (entrada) => ({
        ...entrada,
        ultimoTeste: { ok: resultado.ok, mensagem: resultado.mensagem, em: new Date().toISOString() }
      }));
      return { ok: resultado.ok, mensagem: resultado.mensagem, estado: await estadoDe(id) };
    },

    async registrarTesteAutomatico(id, resultado) {
      await alterarEntrada(id, (entrada) => ({
        ...entrada,
        ultimoTeste: { ok: resultado.ok, mensagem: resultado.mensagem, em: new Date().toISOString() }
      }));
    },

    async desconectar(id) {
      if (id === 'google-agenda') {
        await alterarEntrada(id, (entrada) => ({ ...entrada, ativo: false, ultimoTeste: null }));
      } else {
        await adaptadores[id].desconectar();
        await alterarEntrada(id, (entrada) => ({ ...entrada, ultimoTeste: null }));
      }
      return listar();
    },

    async ativar(id, ativo) {
      await alterarEntrada(id, (entrada) => ({
        ...entrada,
        ativo,
        // Ligar ou desligar muda o card. Ligado, o link já vale como conectado: não há conta nem teste externo.
        ultimoTeste: ativo ? { ok: true, mensagem: 'Ligado. O link não depende de conta do Google.', em: new Date().toISOString() } : null
      }));
      return listar();
    },

    async detectar(id) {
      const bruta = await detectarNexusClaudeCode(pastaUsuario);
      if (!bruta.encontrado) {
        return { encontrado: false, mensagem: bruta.mensagem, preenchidos: [] };
      }
      const preenchidos = await crm.aplicarDeteccao(escolherCampos(bruta.valores, ['urlMcp', 'bearer']));
      if (preenchidos.length > 0) {
        // Os valores mudaram: o último teste deste card deixa de valer.
        await alterarEntrada(id, (entrada) => ({ ...entrada, ultimoTeste: null }));
      }
      return { encontrado: true, mensagem: bruta.mensagem, preenchidos };
    }
  };
}
