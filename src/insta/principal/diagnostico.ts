/**
 * Diagnóstico de formato inesperado da API do Instagram. Quando uma resposta de sucesso não vem como objeto com
 * chaves, grava dados\diagnostico\instagram-formato.txt (sobrescreve) com data e hora, o caminho da API (sem a
 * query) e só os NOMES das chaves de primeiro nível. Nunca grava valores: podem trazer dados pessoais.
 * Quando a barra lateral não dá o perfil, acrescenta uma linha por vez em dados\diagnostico\perfil-da-pagina.txt: só contagens.
 */
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ContagensDaPagina } from '../nucleo/perfil';

const NOME_DO_ARQUIVO = 'instagram-formato.txt';
const NOME_DO_ARQUIVO_PERFIL = 'perfil-da-pagina.txt';
const TAMANHO_MAXIMO = 4000;
const MAXIMO_DE_CHAVES = 50;
const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

let pastaDeDados: string | null = null;

/** Pasta dos dados do app (dados\). Definida uma vez, ao iniciar. Sem ela, o diagnóstico não grava nada. */
export function definirPastaDeDados(pasta: string): void {
  pastaDeDados = pasta;
}

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** true quando a resposta é um objeto com pelo menos uma chave. */
export function respostaTemChaves(json: unknown): boolean {
  return ehObjeto(json) && Object.keys(json).length > 0;
}

/** Data e hora de Brasília, no formato DD/MM/YYYY HH:mm. */
function dataBrasilia(data: Date): string {
  const partes: Record<string, string> = {};
  for (const parte of FORMATO_BRASILIA.formatToParts(data)) partes[parte.type] = parte.value;
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`;
}

/** Nome de chave sem quebra de linha nem caractere de controle, com tamanho limitado. */
function nomeSeguro(texto: string): string {
  return texto.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 120);
}

function tipoDe(json: unknown): string {
  if (json === null) return 'null';
  if (Array.isArray(json)) return 'lista';
  return typeof json;
}

/** Texto do diagnóstico. Função pura: só monta o texto, quem grava é registrarFormatoInesperado. */
export function montarDiagnostico(caminhoApi: string, json: unknown, agora: Date): string {
  const linhas = [
    `Data: ${dataBrasilia(agora)} (horário de Brasília)`,
    `Caminho da API: ${nomeSeguro(caminhoApi.split('?')[0])}`
  ];
  if (ehObjeto(json)) {
    const chaves = Object.keys(json).slice(0, MAXIMO_DE_CHAVES).map(nomeSeguro);
    linhas.push(`Chaves de primeiro nível: ${chaves.length > 0 ? chaves.join(', ') : '(nenhuma)'}`);
  } else {
    linhas.push(`Resposta: não é um objeto JSON (${tipoDe(json)}).`);
  }
  return `${linhas.join('\r\n')}\r\n`.slice(0, TAMANHO_MAXIMO);
}

/** Grava o diagnóstico (sobrescreve o arquivo anterior). Nunca lança: uma falha de disco não derruba a leitura. */
export async function registrarFormatoInesperado(
  caminhoApi: string,
  json: unknown,
  agora: Date = new Date()
): Promise<void> {
  if (pastaDeDados === null) return;
  try {
    const pasta = join(pastaDeDados, 'diagnostico');
    await mkdir(pasta, { recursive: true });
    await writeFile(join(pasta, NOME_DO_ARQUIVO), montarDiagnostico(caminhoApi, json, agora), 'utf8');
  } catch {
    // Diagnóstico é ajuda para o desenvolvedor: se não gravar, o app segue normalmente.
  }
}

/**
 * Uma linha do diagnóstico do perfil da página: data e hora de Brasília e só as contagens. Nunca traz nome de usuário,
 * foto nem endereço. Função pura: quem grava é registrarPerfilDaPaginaSemUsuario.
 */
export function montarLinhaDoPerfilDaPagina(contagens: ContagensDaPagina, agora: Date): string {
  return (
    `${dataBrasilia(agora)} (horário de Brasília): nav ${contagens.navs}, links de perfil ${contagens.linksDePerfil}, ` +
    `com imagem ${contagens.comImagem}, na coluna esquerda ${contagens.naColunaEsquerda}, ` +
    `largura da janela ${contagens.larguraJanela}`
  );
}

/** Acrescenta uma linha ao perfil-da-pagina.txt (não apaga as anteriores). Nunca lança: uma falha de disco não derruba a leitura. */
export async function registrarPerfilDaPaginaSemUsuario(
  contagens: ContagensDaPagina,
  agora: Date = new Date()
): Promise<void> {
  if (pastaDeDados === null) return;
  try {
    const pasta = join(pastaDeDados, 'diagnostico');
    await mkdir(pasta, { recursive: true });
    await appendFile(join(pasta, NOME_DO_ARQUIVO_PERFIL), `${montarLinhaDoPerfilDaPagina(contagens, agora)}\r\n`, 'utf8');
  } catch {
    // Diagnóstico é ajuda para o desenvolvedor: se não gravar, o app segue normalmente.
  }
}
