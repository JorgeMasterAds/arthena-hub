/**
 * Diagnóstico do player quando um vídeo tocando sob o ponteiro não recebe a barra (Reels em tela cheia, por exemplo).
 * A página manda uma leitura no máximo a cada 30 s (podeRegistrarDiagnostico, em nucleo/player-regras.ts). Cada leitura
 * vira uma linha de dados\diagnostico\player-barra.txt, que guarda as 200 linhas mais recentes.
 *
 * Só entram estilo, nome de tag e os atributos role e data-testid, sempre por token seguro: sem texto, endereço, href,
 * aria-label nem nome de conta. O dado vem da página, então tudo é conferido de novo aqui.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type MotivoBarraAusente, type TipoDeFundo, tokenSeguro } from '../nucleo/player-regras';

const NOME_DO_ARQUIVO = 'player-barra.txt';
/** Teto de linhas no arquivo. Passou disto, saem as mais antigas. */
export const LINHAS_MAXIMAS_DO_DIAGNOSTICO = 200;
const MOTIVOS: ReadonlyArray<MotivoBarraAusente> = ['sem-espaco', 'pontos-cobertos', 'ponteiro-coberto'];
const TIPOS_DE_FUNDO: ReadonlyArray<TipoDeFundo> = ['nenhum', 'gradiente', 'imagem'];
/** A leitura traz três pontos de amostra (1/4, 1/2 e 3/4 da linha do meio da barra). */
const PONTOS_POR_LEITURA = 3;
const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

/** Fila de gravações: uma de cada vez, para duas leituras não apagarem a linha uma da outra. */
let fila: Promise<void> = Promise.resolve();

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Data e hora de Brasília, no formato DD/MM/YYYY HH:mm (mesmo formato de diagnostico.ts). */
function dataBrasilia(data: Date): string {
  const partes: Record<string, string> = {};
  for (const parte of FORMATO_BRASILIA.formatToParts(data)) partes[parte.type] = parte.value;
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`;
}

/** Número como inteiro, em texto. O que não é número finito vira "?". */
function inteiro(valor: unknown): string {
  return typeof valor === 'number' && Number.isFinite(valor) ? String(Math.round(valor)) : '?';
}

/** Número de 0 a 1, com duas casas, em texto. O que não é número finito vira "?". */
function decimal(valor: unknown): string {
  return typeof valor === 'number' && Number.isFinite(valor) ? String(Math.round(valor * 100) / 100) : '?';
}

/** Palavra segura (ver tokenSeguro), ou "-". */
function palavra(valor: unknown): string {
  return tokenSeguro(typeof valor === 'string' ? valor : null);
}

/** O valor, se estiver na lista de valores conhecidos; senão "?". */
function conhecido(valor: unknown, lista: ReadonlyArray<string>): string {
  return typeof valor === 'string' && lista.includes(valor) ? valor : '?';
}

/** Tamanho em texto, "largura x altura". O que falta vira "?". */
function tamanho(valor: unknown): string {
  if (!ehObjeto(valor)) return '?';
  return `${inteiro(valor.largura)}x${inteiro(valor.altura)}`;
}

/**
 * Um ponto de amostra, por exemplo "P1 DIV role=- testid=- fundo=gradiente alfa=0.6 opac=1 ptr=auto niveis=2", com a
 * camada que cobre no fim quando há uma (ver formatarCobertura). Ponto sem elemento vira "P2 vazio".
 */
function formatarPonto(ponto: unknown, numero: number): string {
  if (ponto === null) return `P${numero} vazio`;
  if (!ehObjeto(ponto)) return `P${numero} ?`;
  const partes = [
    `P${numero}`,
    palavra(ponto.tag),
    `role=${palavra(ponto.role)}`,
    `testid=${palavra(ponto.testid)}`,
    `fundo=${conhecido(ponto.fundo, TIPOS_DE_FUNDO)}`,
    `alfa=${decimal(ponto.alfa)}`,
    `opac=${decimal(ponto.opacidade)}`,
    `ptr=${palavra(ponto.pointerEvents)}`,
    `niveis=${inteiro(ponto.niveis)}`
  ];
  const cobre = formatarCobertura(ponto.cobertura);
  if (cobre !== null) partes.push(cobre);
  return partes.join(' ');
}

/** Camada que cobre o ponto, por exemplo "cobre 527x941 dif 0,0 dec=sim". Sem cobertura (ou dado que não é objeto), nada. */
function formatarCobertura(cobertura: unknown): string | null {
  if (!ehObjeto(cobertura)) return null;
  const deslocamento = `${inteiro(cobertura.difX)},${inteiro(cobertura.difY)}`;
  return `cobre ${tamanho(cobertura)} dif ${deslocamento} dec=${cobertura.decorativa === true ? 'sim' : 'nao'}`;
}

/**
 * Linha do diagnóstico, ou nulo quando o dado não é um objeto. Função pura: quem grava é registrarDiagnosticoDaBarra.
 * Só os campos conhecidos entram; qualquer outra chave que a página mande é ignorada.
 */
export function formatarLinhaDiagnosticoBarra(dados: unknown, agora: Date): string | null {
  if (!ehObjeto(dados)) return null;
  const pontos: unknown[] = Array.isArray(dados.pontos) ? dados.pontos.slice(0, PONTOS_POR_LEITURA) : [];
  return [
    dataBrasilia(agora),
    `videos ${inteiro(dados.videos)}`,
    `alvo ${inteiro(dados.alvo)}`,
    `escolhido ${inteiro(dados.escolhido)}`,
    `janela ${tamanho(dados.janela)}`,
    `caixa ${tamanho(dados.caixa)}`,
    `motivo ${conhecido(dados.motivo, MOTIVOS)}`,
    ...pontos.map((ponto, posicao) => formatarPonto(ponto, posicao + 1))
  ].join(' | ');
}

/** Mantém só as linhas mais recentes (as últimas) até o limite. Abaixo do limite, devolve a lista como está. */
export function apararLinhas(linhas: string[], maximo: number = LINHAS_MAXIMAS_DO_DIAGNOSTICO): string[] {
  return linhas.length > maximo ? linhas.slice(linhas.length - maximo) : linhas;
}

/**
 * Acrescenta a leitura a dados\diagnostico\player-barra.txt e corta as linhas mais antigas. Dado inválido não grava nada.
 * Nunca rejeita: uma falha de disco não pode derrubar a página nem o app.
 */
export function registrarDiagnosticoDaBarra(pastaDeDados: string, dados: unknown, agora: Date = new Date()): Promise<void> {
  const linha = formatarLinhaDiagnosticoBarra(dados, agora);
  if (linha === null) return Promise.resolve();
  fila = fila.then(() => gravarLinha(pastaDeDados, linha)).catch(() => undefined);
  return fila;
}

async function gravarLinha(pastaDeDados: string, linha: string): Promise<void> {
  const pasta = join(pastaDeDados, 'diagnostico');
  const caminho = join(pasta, NOME_DO_ARQUIVO);
  let atuais: string[] = [];
  try {
    atuais = (await readFile(caminho, 'utf8')).split(/\r?\n/).filter((texto) => texto !== '');
  } catch (erro) {
    // Arquivo que ainda não existe começa vazio. Outra falha de leitura não pode apagar o que já está gravado.
    if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro;
  }
  const linhas = apararLinhas([...atuais, linha]);
  await mkdir(pasta, { recursive: true });
  await writeFile(caminho, `${linhas.join('\r\n')}\r\n`, 'utf8');
}
