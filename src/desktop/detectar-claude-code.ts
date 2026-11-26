import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Leitura bruta do Claude Code local. Os valores com segredo nunca saem do processo principal. */
export interface DeteccaoBruta {
  encontrado: boolean;
  mensagem: string;
  valores: Record<string, string>;
}

const NOME_SERVIDOR_NEXUS = 'nexus-metrics';
/** Projetos principais desta máquina, na ordem de preferência. A comparação ignora a diferença entre / e \ e as maiúsculas. */
const PROJETOS_PREFERIDOS: readonly string[] = ['D:/Claude', 'E:/Claude'];
const URL_NEXUS_PADRAO = 'https://nexusmetrics.jmads.com.br/api/mcp';
const EXPRESSAO_URL_HTTP = /^https?:\/\//i;
const EXPRESSAO_BEARER = /^bearer\s+(.+)$/i;
const MARCA_DE_ORDEM = /^\uFEFF/;

const MENSAGEM_CLAUDE_AUSENTE =
  'Não encontrei o arquivo de configuração do Claude Code (.claude.json) neste computador. Preencha os campos à mão.';
const MENSAGEM_CLAUDE_ILEGIVEL =
  'Não consegui ler o arquivo de configuração do Claude Code (.claude.json). Preencha os campos à mão.';
const MENSAGEM_NEXUS_AUSENTE =
  'Não encontrei o servidor nexus-metrics no Claude Code deste computador. Preencha os campos à mão.';
const MENSAGEM_NEXUS_SEM_BEARER =
  'Encontrei o nexus-metrics no Claude Code, mas a autorização não está no formato Bearer. Preencha o token à mão.';
function ehRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function naoEncontrado(mensagem: string): DeteccaoBruta {
  return { encontrado: false, mensagem, valores: {} };
}

/** Chave de projeto em forma comparável: barras iguais, minúsculas e sem barra no fim. */
function chaveComparavel(chave: string): string {
  return chave.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** Projetos na ordem de busca: os preferidos primeiro (na ordem de preferência), depois os demais na ordem do arquivo. */
function projetosNaOrdemDeBusca(projetos: Record<string, unknown>): unknown[] {
  const alvos = PROJETOS_PREFERIDOS.map(chaveComparavel);
  const preferidos: { posicao: number; projeto: unknown }[] = [];
  const demais: unknown[] = [];
  for (const [chave, projeto] of Object.entries(projetos)) {
    const posicao = alvos.indexOf(chaveComparavel(chave));
    if (posicao >= 0) {
      preferidos.push({ posicao, projeto });
    } else {
      demais.push(projeto);
    }
  }
  preferidos.sort((a, b) => a.posicao - b.posicao);
  return [...preferidos.map((item) => item.projeto), ...demais];
}

/** Entrada do servidor nexus-metrics dentro de um projeto, ou null se o projeto não tiver o servidor. */
function servidorNexusDoProjeto(projeto: unknown): Record<string, unknown> | null {
  if (!ehRegistro(projeto) || !ehRegistro(projeto.mcpServers)) {
    return null;
  }
  const servidor = projeto.mcpServers[NOME_SERVIDOR_NEXUS];
  return ehRegistro(servidor) ? servidor : null;
}

/** Token do cabeçalho de autorização no formato "Bearer <token>". Null quando não há token nesse formato. */
function tokenBearer(servidor: Record<string, unknown>): string | null {
  const cabecalhos = servidor.headers;
  if (!ehRegistro(cabecalhos)) {
    return null;
  }
  const autorizacao = cabecalhos.Authorization ?? cabecalhos.authorization;
  if (typeof autorizacao !== 'string') {
    return null;
  }
  const casamento = EXPRESSAO_BEARER.exec(autorizacao.trim());
  const token = casamento?.[1].trim() ?? '';
  return token === '' ? null : token;
}

/** Endereço do servidor quando for http ou https. Caso contrário, o endereço padrão do CRM. */
function urlDoServidor(servidor: Record<string, unknown>): string {
  const url = typeof servidor.url === 'string' ? servidor.url.trim() : '';
  return EXPRESSAO_URL_HTTP.test(url) ? url : URL_NEXUS_PADRAO;
}

/**
 * Interpreta o texto do ~/.claude.json e acha o servidor nexus-metrics.
 * Procura primeiro no registro do usuário, depois em D:/Claude, E:/Claude e nos demais projetos.
 * Função pura: recebe o texto, não lê o disco.
 */
export function interpretarClaudeJson(conteudo: string): DeteccaoBruta {
  let dados: unknown;
  try {
    dados = JSON.parse(conteudo.replace(MARCA_DE_ORDEM, ''));
  } catch {
    // A mensagem do erro de JSON pode citar trechos do arquivo: por isso ela não é repassada.
    return naoEncontrado(MENSAGEM_CLAUDE_ILEGIVEL);
  }
  const projetos: Record<string, unknown> = ehRegistro(dados) && ehRegistro(dados.projects) ? dados.projects : {};
  let temServidorSemBearer = false;
  // O servidor registrado para o usuário inteiro (claude mcp add --scope user) vale em qualquer pasta e vem antes dos projetos.
  const escopos: unknown[] = [ehRegistro(dados) ? { mcpServers: dados.mcpServers } : null, ...projetosNaOrdemDeBusca(projetos)];
  for (const projeto of escopos) {
    const servidor = servidorNexusDoProjeto(projeto);
    if (servidor === null) {
      continue;
    }
    const bearer = tokenBearer(servidor);
    if (bearer === null) {
      temServidorSemBearer = true;
      continue;
    }
    return {
      encontrado: true,
      mensagem: 'Encontrei o servidor nexus-metrics no Claude Code.',
      valores: { bearer, urlMcp: urlDoServidor(servidor) }
    };
  }
  return naoEncontrado(temServidorSemBearer ? MENSAGEM_NEXUS_SEM_BEARER : MENSAGEM_NEXUS_AUSENTE);
}

type Leitura = { ok: true; conteudo: string } | { ok: false; ausente: boolean };

async function lerArquivo(caminho: string): Promise<Leitura> {
  try {
    return { ok: true, conteudo: await readFile(caminho, 'utf8') };
  } catch (erro) {
    return { ok: false, ausente: (erro as NodeJS.ErrnoException).code === 'ENOENT' };
  }
}

/** Lê o ~/.claude.json (ou o da pasta indicada) e acha o servidor nexus-metrics. Só lê: nunca grava. */
export async function detectarNexusClaudeCode(homeDir: string = homedir()): Promise<DeteccaoBruta> {
  const leitura = await lerArquivo(join(homeDir, '.claude.json'));
  if (!leitura.ok) {
    return naoEncontrado(leitura.ausente ? MENSAGEM_CLAUDE_AUSENTE : MENSAGEM_CLAUDE_ILEGIVEL);
  }
  return interpretarClaudeJson(leitura.conteudo);
}

