import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { idContaValido } from '../core/contas';
import { ErroApp } from '../core/erros';
import { MINUTOS_PARA_DORMIR_PADRAO, migrarMinutosParaDormir, minutosParaDormirValido } from '../core/modo-dormir';
import { LIMITE_MEU_NOME } from '../core/respostas';
import type { ContaId, Preferencias } from '../core/tipos';
import type { Caminhos } from './caminhos';

/** Arquivo das preferências, dentro da pasta de dados do app. */
const NOME_ARQUIVO = 'preferencias.json';
/** Tentativas de trocar o temporário pelo arquivo final. No Windows o antivírus pode travar o arquivo por instantes. */
const TENTATIVAS_TROCA = 5;

/** Dependências do serviço: a pasta de dados, onde fica o arquivo de preferências. */
export interface DependenciasPreferencias {
  caminhos: Caminhos;
}

/**
 * Preferências do app (painelADireita, notificacoesDesligadas, meuNome, modoPrivacidade e modo dormir).
 * Obter e salvar são síncronos: o layout e as notificações leem o valor na hora.
 */
export interface ServicoPreferencias {
  obter(): Preferencias;
  /** Grava só os campos enviados e devolve as preferências completas. Campo com tipo errado é recusado. */
  salvar(parcial: Partial<Preferencias>): Preferencias;
  /** Avisa cada vez que as preferências mudam de verdade. Devolve a função que cancela o aviso. */
  aoMudar(ouvinte: (preferencias: Preferencias) => void): () => void;
}

function preferenciasPadrao(): Preferencias {
  return {
    painelADireita: false,
    notificacoesDesligadas: [],
    meuNome: '',
    modoPrivacidade: false,
    minutosParaDormir: MINUTOS_PARA_DORMIR_PADRAO,
    nuncaDormir: [],
  };
}

function copiar(preferencias: Preferencias): Preferencias {
  return {
    painelADireita: preferencias.painelADireita,
    notificacoesDesligadas: [...preferencias.notificacoesDesligadas],
    meuNome: preferencias.meuNome,
    modoPrivacidade: preferencias.modoPrivacidade,
    minutosParaDormir: preferencias.minutosParaDormir,
    nuncaDormir: [...preferencias.nuncaDormir],
  };
}

function dadosInvalidos(): ErroApp {
  return new ErroApp('Dados inválidos. Tente de novo.', 'DADOS_INVALIDOS');
}

/** Confere o que chega para salvar: só os campos presentes, cada um com o tipo certo. Qualquer outro formato é recusado. */
function validarParcial(entrada: unknown): Partial<Preferencias> {
  if (typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) {
    throw dadosInvalidos();
  }
  const dados = entrada as Record<string, unknown>;
  const parcial: Partial<Preferencias> = {};
  if (dados.painelADireita !== undefined) {
    if (typeof dados.painelADireita !== 'boolean') {
      throw dadosInvalidos();
    }
    parcial.painelADireita = dados.painelADireita;
  }
  if (dados.notificacoesDesligadas !== undefined) {
    const lista = dados.notificacoesDesligadas;
    if (!Array.isArray(lista) || !lista.every((item): item is ContaId => typeof item === 'string' && idContaValido(item))) {
      throw dadosInvalidos();
    }
    parcial.notificacoesDesligadas = [...new Set(lista as ContaId[])];
  }
  if (dados.modoPrivacidade !== undefined) {
    if (typeof dados.modoPrivacidade !== 'boolean') {
      throw dadosInvalidos();
    }
    parcial.modoPrivacidade = dados.modoPrivacidade;
  }
  if (dados.minutosParaDormir !== undefined) {
    if (!minutosParaDormirValido(dados.minutosParaDormir)) {
      throw dadosInvalidos();
    }
    parcial.minutosParaDormir = dados.minutosParaDormir;
  }
  if (dados.nuncaDormir !== undefined) {
    const lista = dados.nuncaDormir;
    if (!Array.isArray(lista) || !lista.every((item): item is ContaId => typeof item === 'string' && idContaValido(item))) {
      throw dadosInvalidos();
    }
    parcial.nuncaDormir = [...new Set(lista as ContaId[])];
  }
  if (dados.meuNome !== undefined) {
    if (typeof dados.meuNome !== 'string') {
      throw dadosInvalidos();
    }
    const nome = dados.meuNome.trim();
    if (Array.from(nome).length > LIMITE_MEU_NOME) {
      throw new ErroApp(`O seu nome pode ter no máximo ${LIMITE_MEU_NOME} caracteres.`, 'NOME_INVALIDO');
    }
    parcial.meuNome = nome;
  }
  return parcial;
}

/** Interpreta o arquivo de forma tolerante: campo inválido volta ao padrão e entrada de conta inválida é descartada. */
function interpretarArquivo(bruto: unknown): Preferencias {
  const preferencias = preferenciasPadrao();
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    return preferencias;
  }
  const dados = bruto as Record<string, unknown>;
  if (typeof dados.painelADireita === 'boolean') {
    preferencias.painelADireita = dados.painelADireita;
  }
  if (Array.isArray(dados.notificacoesDesligadas)) {
    const contas = dados.notificacoesDesligadas.filter(
      (item): item is ContaId => typeof item === 'string' && idContaValido(item),
    );
    preferencias.notificacoesDesligadas = [...new Set(contas)];
  }
  if (typeof dados.modoPrivacidade === 'boolean') {
    preferencias.modoPrivacidade = dados.modoPrivacidade;
  }
  if (typeof dados.meuNome === 'string') {
    preferencias.meuNome = dados.meuNome.trim();
  }
  const minutosMigrados = migrarMinutosParaDormir(dados.minutosParaDormir);
  if (minutosMigrados !== null) {
    preferencias.minutosParaDormir = minutosMigrados;
  }
  if (Array.isArray(dados.nuncaDormir)) {
    const contas = dados.nuncaDormir.filter(
      (item): item is ContaId => typeof item === 'string' && idContaValido(item),
    );
    preferencias.nuncaDormir = [...new Set(contas)];
  }
  return preferencias;
}

/** Pausa síncrona curta. Usada só entre as tentativas de trocar o arquivo. */
function esperar(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function trocarArquivo(origem: string, destino: string): void {
  for (let tentativa = 1; ; tentativa++) {
    try {
      renameSync(origem, destino);
      return;
    } catch (erro) {
      const codigo = (erro as NodeJS.ErrnoException).code;
      const transitorio = codigo === 'EPERM' || codigo === 'EBUSY';
      if (!transitorio || tentativa >= TENTATIVAS_TROCA) {
        throw erro;
      }
      esperar(60 * tentativa);
    }
  }
}

/** Lê o arquivo. Se ele não existir, usa o padrão. Se estiver corrompido, guarda uma cópia com a data e usa o padrão. */
function lerArquivo(arquivo: string): Preferencias {
  let texto: string;
  try {
    texto = readFileSync(arquivo, 'utf8');
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('Não consegui ler as preferências. Vou usar os padrões.');
    }
    return preferenciasPadrao();
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    console.error('O arquivo de preferências está corrompido. Guardei uma cópia e vou usar os padrões.');
    try {
      renameSync(arquivo, `${arquivo}.corrompido-${Date.now()}`);
    } catch {
      // Sem cópia, segue com os padrões mesmo assim: o app não pode deixar de abrir por causa de um JSON.
    }
    return preferenciasPadrao();
  }
  return interpretarArquivo(bruto);
}

/** Escrita atômica: grava num temporário e troca pelo arquivo final. Queda de energia não deixa o JSON pela metade. */
function gravarArquivo(arquivo: string, preferencias: Preferencias): void {
  try {
    mkdirSync(dirname(arquivo), { recursive: true });
    const temporario = join(dirname(arquivo), `.${basename(arquivo)}.${randomUUID()}.tmp`);
    writeFileSync(temporario, JSON.stringify(preferencias, null, 2), 'utf8');
    try {
      trocarArquivo(temporario, arquivo);
    } catch (erro) {
      try {
        unlinkSync(temporario);
      } catch {
        // O temporário pode já ter sumido. Nada a fazer.
      }
      throw erro;
    }
  } catch {
    throw new ErroApp('Não consegui salvar as preferências. Tente de novo.', 'PREFERENCIAS_NAO_SALVAS');
  }
}

export function criarServicoPreferencias({ caminhos }: DependenciasPreferencias): ServicoPreferencias {
  const arquivo = join(caminhos.dados, NOME_ARQUIVO);
  // Lido uma vez, na criação. Obter e salvar usam esta memória, então o layout nunca espera o disco.
  let atuais = lerArquivo(arquivo);
  const ouvintes = new Set<(preferencias: Preferencias) => void>();

  return {
    obter: () => copiar(atuais),

    salvar(parcial) {
      const proximas: Preferencias = { ...copiar(atuais), ...validarParcial(parcial) };
      if (JSON.stringify(proximas) === JSON.stringify(atuais)) {
        return copiar(atuais);
      }
      gravarArquivo(arquivo, proximas);
      atuais = proximas;
      for (const ouvinte of ouvintes) {
        try {
          ouvinte(copiar(atuais));
        } catch {
          console.error('Um aviso de preferências falhou. As preferências foram salvas mesmo assim.');
        }
      }
      return copiar(atuais);
    },

    aoMudar(ouvinte) {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
  };
}
