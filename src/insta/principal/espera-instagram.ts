import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { alterarJson, lerJson } from '../../desktop/armazenamento';
import {
  dataDeBrasilia,
  type EsperaDaConta,
  esperaAtiva,
  esperaMaisLonga,
  type EstadoDaEspera,
  horaDeBrasilia,
  MINUTOS_DE_VERIFICACAO,
  minutosEscalonados,
  registrarEspera,
  sinaisRecentes
} from '../nucleo/espera-instagram';
import { idDaContaPeloCookie } from '../nucleo/perfil';
import type { ContaId } from '../nucleo/tipos';
import type { CaminhosInsta } from './caminhos';

/** Sinal real de limite: de onde veio e o trecho que bateu (texto curto nosso, nunca nome de pessoa). */
export interface SinalDeLimite {
  origem: 'API' | 'pagina' | 'arquivo';
  trecho: string;
  /** Rótulo curto da chamada que bateu no limite (ex.: feed-posts). Sem ids. */
  chamada?: string;
  /** 'verificacao': o Instagram pediu para confirmar a conta (checkpoint). A espera mínima é bem maior. */
  tipo?: 'limite' | 'verificacao';
}

/** Espera de cada conta: guardada em disco (dados\espera-instagram.json) e também na memória do processo. */
export interface EsperaInstagram extends EsperaDaConta {
  /** Registra o sinal real: guarda a espera (sem encurtar uma já existente) e anota no diagnóstico. Devolve até quando. */
  registrarSinal(contaId: ContaId, sinal: SinalDeLimite): Promise<Date>;
  limparEspera(contaId: ContaId): Promise<void>;
}

const NOME_DO_ARQUIVO = 'espera-instagram.json';
const NOME_DO_DIAGNOSTICO = 'avisos-instagram.txt';

/** O que fica guardado no arquivo: a espera de cada chave (ver chavesDaConta). */
type EsperasGuardadas = Record<string, EstadoDaEspera>;

/** Quem diz o id da conta no Instagram (cookie ds_user_id), ou nulo quando não dá para ler. */
export type IdDaContaNoInstagram = (contaId: ContaId) => Promise<string | null>;

/**
 * Lê o id pela sessão da própria conta. Falha de leitura vira nulo: a espera cai no id local.
 * O import da sessão (que carrega o Electron) é sob demanda: este módulo pode ser testado sem o Electron.
 */
const idPelaSessao: IdDaContaNoInstagram = async (contaId) => {
  try {
    const { cookiesDaConta } = await import('./sessao-instagram');
    return idDaContaPeloCookie(await cookiesDaConta(contaId));
  } catch {
    return null;
  }
};

/**
 * Espera de cada conta. A espera vale para a conta do Instagram: a chave é o id dela (ds_user_id) quando dá para ler,
 * e o id local quando não dá. Assim, remover e readicionar a conta (que gera outro id local) não zera a espera.
 * O arquivo fica na pasta de dados, fora da pasta da conta. A espera também fica na memória do processo: se a gravação
 * falhar (arquivo travado no Windows), a conta segue em espera até a hora marcada.
 * O relógio e a leitura do id entram de fora (nos testes, um relógio falso e um id falso).
 */
export function criarEsperaInstagram(
  caminhos: CaminhosInsta,
  agora: () => Date = () => new Date(),
  idDaConta: IdDaContaNoInstagram = idPelaSessao
): EsperaInstagram {
  const arquivo = join(caminhos.dados, NOME_DO_ARQUIVO);
  const memoria = new Map<string, EstadoDaEspera>();

  /** A primeira chave é a que se grava. As duas valem na leitura: uma espera guardada com o id local também conta. */
  async function chavesDaConta(contaId: ContaId): Promise<string[]> {
    const idNoInstagram = await idDaConta(contaId).catch(() => null);
    return idNoInstagram ? [`instagram:${idNoInstagram}`, `conta:${contaId}`] : [`conta:${contaId}`];
  }

  /** A espera mais longa que ainda vale entre as chaves. Memória primeiro; o disco só se a memória não tiver nada. */
  async function ateDasChaves(chaves: string[], momento: Date): Promise<Date | null> {
    const daMemoria = maiorVigente(chaves.map((chave) => memoria.get(chave)), momento);
    if (daMemoria !== null) return daMemoria;
    const guardadas = await lerEsperas();
    return maiorVigente(chaves.map((chave) => guardadas[chave]), momento);
  }

  /** Lê o arquivo. Se não der (travado ou ilegível), não há espera do disco, e a memória do processo segue valendo. */
  async function lerEsperas(): Promise<EsperasGuardadas> {
    try {
      return await lerJson<EsperasGuardadas>(arquivo, {});
    } catch {
      return {};
    }
  }

  return {
    async ateQuando(contaId) {
      return ateDasChaves(await chavesDaConta(contaId), agora());
    },
    async registrarSinal(contaId, sinal) {
      const momento = agora();
      const chaves = await chavesDaConta(contaId);
      const vigente = await ateDasChaves(chaves, momento);
      // Sinais das últimas 24 horas: cada novo aviso deixa a espera maior (60 min, 2 h, 6 h, 24 h).
      const anterior = memoria.get(chaves[0]) ?? (await lerEsperas())[chaves[0]];
      const sinais = sinaisRecentes(anterior?.sinais, momento);
      const minutos = Math.max(minutosEscalonados(sinais.length), sinal.tipo === 'verificacao' ? MINUTOS_DE_VERIFICACAO : 0);
      // registrarEspera nunca encurta: se já há uma espera mais longa, ela segue.
      const estado = registrarEspera({ ate: vigente === null ? null : vigente.toISOString(), sinais }, momento, minutos);
      // A espera vai para todas as chaves da conta (a do Instagram e a local). Se o cookie sumir antes da busca (logout no
      // meio da leitura), a chave local ainda acha a espera. A memória vem antes do disco: se a gravação abaixo falhar,
      // a próxima chamada ainda vê a espera.
      for (const chave of chaves) memoria.set(chave, estado);
      try {
        await alterarJson<EsperasGuardadas>(arquivo, {}, (atual) => {
          const proximo = { ...atual };
          // Cada chave fica com a espera que termina mais tarde: a gravada ou a nova (ver esperaMaisLonga).
          for (const chave of chaves) proximo[chave] = esperaMaisLonga(atual[chave], estado);
          return proximo;
        });
      } catch {
        // Gravação falhou: a espera segue valendo pela memória deste processo.
      }
      const ate = new Date(estado.ate ?? momento.getTime());
      await anotarNoDiagnostico(caminhos, sinal, momento, ate);
      return ate;
    },
    async limparEspera(contaId) {
      const chaves = await chavesDaConta(contaId);
      for (const chave of chaves) {
        memoria.delete(chave);
      }
      try {
        await alterarJson<EsperasGuardadas>(arquivo, {}, (atual) => {
          const proximo = { ...atual };
          for (const chave of chaves) {
            delete proximo[chave];
          }
          return proximo;
        });
      } catch {
        // ignora
      }
    }
  };
}

/** A espera mais longa que ainda vale entre as dadas. Nulo quando nenhuma vale. */
function maiorVigente(estados: Array<EstadoDaEspera | undefined>, momento: Date): Date | null {
  let maior: Date | null = null;
  for (const estado of estados) {
    if (estado === undefined || !esperaAtiva(estado, momento)) continue;
    const ate = new Date(estado.ate ?? momento.getTime());
    if (maior === null || ate.getTime() > maior.getTime()) maior = ate;
  }
  return maior;
}

/** Uma linha por sinal real, com data e hora de Brasília. Sem nome de pessoa, sem corpo de resposta. Leva o rótulo da chamada quando há. */
async function anotarNoDiagnostico(caminhos: CaminhosInsta, sinal: SinalDeLimite, agora: Date, ate: Date): Promise<void> {
  try {
    const pasta = join(caminhos.dados, 'diagnostico');
    await mkdir(pasta, { recursive: true });
    const quando = `${dataDeBrasilia(agora)} ${horaDeBrasilia(agora)} (horário de Brasília)`;
    const chamada = sinal.chamada ? ` | chamada: ${sinal.chamada}` : '';
    const trechoDaEspera = `espera até ${horaDeBrasilia(ate)}`;
    const linha = `${quando} | origem: ${sinal.origem} | aviso: ${sinal.trecho}${chamada} | ${trechoDaEspera}`;
    await appendFile(join(pasta, NOME_DO_DIAGNOSTICO), `${linha}\r\n`, 'utf8');
  } catch {
    // Diagnóstico é ajuda para o desenvolvedor. Falha de disco aqui não muda a espera.
  }
}
