import { normalizarBusca } from './formatacao';
import type { RespostaPronta } from './tipos';

export const LIMITE_ATALHO = 40;
export const LIMITE_TITULO_RESPOSTA = 60;
export const LIMITE_TEXTO_RESPOSTA = 4000;
/** Tamanho máximo do seu nome, usado no lugar de {meu_nome}. */
export const LIMITE_MEU_NOME = 60;

/** Chave de comparação do atalho: sem acento, sem diferença de maiúsculas e com espaços simples. */
function chaveDoAtalho(atalho: string): string {
  return normalizarBusca(atalho).replace(/\s+/g, ' ');
}

/**
 * Valida título (opcional), atalho e texto de uma resposta pronta. Atalho repetido é checado sem contar a própria
 * resposta (idAtual).
 */
export function validarRespostaPronta(
  entrada: { titulo?: string; atalho: string; texto: string },
  existentes: RespostaPronta[],
  idAtual?: string,
): { ok: true; titulo: string; atalho: string; texto: string } | { ok: false; erro: string; codigo: string } {
  const titulo = (entrada.titulo ?? '').trim();
  const atalho = entrada.atalho.trim();
  const texto = entrada.texto.trim();

  if (Array.from(titulo).length > LIMITE_TITULO_RESPOSTA) {
    return {
      ok: false,
      erro: `O título pode ter no máximo ${LIMITE_TITULO_RESPOSTA} caracteres.`,
      codigo: 'TITULO_INVALIDO',
    };
  }

  const tamanhoAtalho = Array.from(atalho).length;
  if (tamanhoAtalho < 1 || tamanhoAtalho > LIMITE_ATALHO) {
    return {
      ok: false,
      erro: `O atalho precisa ter de 1 a ${LIMITE_ATALHO} caracteres.`,
      codigo: 'ATALHO_INVALIDO',
    };
  }

  const tamanhoTexto = Array.from(texto).length;
  if (tamanhoTexto < 1 || tamanhoTexto > LIMITE_TEXTO_RESPOSTA) {
    return {
      ok: false,
      erro: `O texto da resposta precisa ter de 1 a ${LIMITE_TEXTO_RESPOSTA} caracteres.`,
      codigo: 'TEXTO_INVALIDO',
    };
  }

  const chave = chaveDoAtalho(atalho);
  const repetido = existentes.some(
    (resposta) => resposta.id !== idAtual && chaveDoAtalho(resposta.atalho) === chave,
  );
  if (repetido) {
    return { ok: false, erro: 'Já existe uma resposta com esse atalho.', codigo: 'ATALHO_DUPLICADO' };
  }

  return { ok: true, titulo, atalho, texto };
}

/** Nome da resposta no menu e na lista: o título, ou o atalho quando o título está vazio. */
export function nomeDaResposta(resposta: Pick<RespostaPronta, 'titulo' | 'atalho'>): string {
  const titulo = resposta.titulo.trim();
  return titulo === '' ? resposta.atalho : titulo;
}

/**
 * Cópia das respostas: as mais usadas primeiro. No empate, pelo nome (ver nomeDaResposta), sem diferença de
 * maiúsculas nem acentos.
 */
export function ordenarRespostas(respostas: readonly RespostaPronta[]): RespostaPronta[] {
  return [...respostas].sort(
    (a, b) => b.usos - a.usos || nomeDaResposta(a).localeCompare(nomeDaResposta(b), 'pt-BR', { sensitivity: 'base' }),
  );
}

/** Busca no título, no atalho e no texto, sem diferença de maiúsculas nem acentos. Busca vazia devolve tudo. */
export function filtrarRespostas(respostas: RespostaPronta[], busca: string): RespostaPronta[] {
  const termo = normalizarBusca(busca);
  if (termo === '') {
    return [...respostas];
  }
  return respostas.filter((resposta) =>
    [resposta.titulo, resposta.atalho, resposta.texto].some((campo) => normalizarBusca(campo).includes(termo)),
  );
}

/** Quantas respostas a lista do atalho "/" mostra de uma vez. */
export const LIMITE_SUGESTOES_ATALHO = 8;

/** A caixa está digitando um atalho: "/" seguido de caracteres sem espaço, e só isso. */
export function ehDigitacaoDeAtalho(texto: string): boolean {
  return /^\/\S*$/.test(texto);
}

/**
 * Respostas da lista do atalho para o texto da caixa. Só vale quando o texto inteiro é um atalho em digitação (ver
 * ehDigitacaoDeAtalho): aí devolve as respostas cujo atalho começa com o que foi digitado, sem diferença de maiúsculas
 * nem acentos, na ordem do menu e no máximo LIMITE_SUGESTOES_ATALHO. Qualquer outro texto devolve lista vazia.
 */
export function respostasDoAtalho(texto: string, respostas: readonly RespostaPronta[]): RespostaPronta[] {
  if (!ehDigitacaoDeAtalho(texto)) {
    return [];
  }
  const prefixo = chaveDoAtalho(texto);
  return ordenarRespostas(respostas)
    .filter((resposta) => chaveDoAtalho(resposta.atalho).startsWith(prefixo))
    .slice(0, LIMITE_SUGESTOES_ATALHO);
}

/** O que preenche as variáveis de uma resposta: a conversa aberta, seu nome e o horário. */
export interface ContextoVariaveis {
  /** Nome do contato como aparece na conversa aberta (pode ser um telefone). Null quando não há conversa aberta. */
  nomeContato: string | null;
  /** Seu nome. Vazio ou null: a frase que tem {meu_nome} sai da mensagem. */
  meuNome: string | null;
  agora: Date;
}

const FUSO_BRASILIA = 'America/Sao_Paulo';
/** Ponto de corte entre frases: logo depois de ponto, exclamação, interrogação ou quebra de linha. */
const FIM_DE_FRASE = /(?<=[.!?\n])/;
/** Divide o texto e mantém as variáveis no resultado (o parêntese faz isso): as partes de índice ímpar são variáveis. */
const SEPARADOR_DE_VARIAVEL = /(\{[a-z_]+\})/;

/** Hora cheia (0 a 23) em Brasília, qualquer que seja o fuso do computador. */
function horaEmBrasilia(agora: Date): number {
  const hora = new Intl.DateTimeFormat('en-US', { timeZone: FUSO_BRASILIA, hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(agora)
    .find((parte) => parte.type === 'hour');
  return Number(hora?.value);
}

/** Bom dia de 05:00 a 11:59, boa tarde de 12:00 a 17:59 e boa noite no resto, pelo horário de Brasília. */
export function saudacaoDoHorario(agora: Date): string {
  const hora = horaEmBrasilia(agora);
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Primeira palavra do nome que tem letra, com a inicial maiúscula. Telefone, vazio ou nulo dão texto vazio. */
export function primeiroNomeDoContato(nome: string | null): string {
  const palavra = (nome ?? '').trim().split(/\s+/).find((parte) => /\p{L}/u.test(parte));
  if (palavra === undefined) return '';
  const [inicial = '', ...resto] = Array.from(palavra);
  return `${inicial.toLocaleUpperCase('pt-BR')}${resto.join('')}`;
}

/**
 * Limpeza colada a uma variável que saiu vazia. Espaço antes de vírgula, ponto, exclamação, interrogação, quebra de
 * linha ou fim do texto sai; espaço duplo vira um; vírgula que sobraria sem palavra antes sai. Não mexe no resto.
 */
function limparEntornoDeVariavelVazia(antes: string, depois: string): [string, string] {
  let a = antes;
  let d = depois;
  if (/^[ \t]*(?:[,.!?\n]|$)/.test(d)) {
    a = a.replace(/[ \t]+$/, '');
    d = d.replace(/^[ \t]+/, '');
  } else if (/^[ \t]/.test(d)) {
    a = a.replace(/[ \t]+$/, '');
  }
  if (d.startsWith(',') && (a === '' || /[.!?\n]$/.test(a))) {
    d = d.replace(/^,[ \t]*/, a === '' || a.endsWith('\n') ? '' : ' ');
  }
  if (a.endsWith(',') && /^(?:[,.!?;:\n]|$)/.test(d)) {
    a = a.slice(0, -1);
  }
  return [a, d];
}

/**
 * Troca as variáveis do texto. Variável que sai vazia leva consigo o espaço e a vírgula colados a ela; o resto do texto
 * fica como está, e variável desconhecida também.
 */
function trocarVariaveis(texto: string, valores: ReadonlyMap<string, string>): string {
  const partes = texto.split(SEPARADOR_DE_VARIAVEL);
  let saida = '';
  let logoDepoisDeVazia = false;
  partes.forEach((parte, indice) => {
    if (indice % 2 === 1) {
      const valor = valores.get(parte.slice(1, -1));
      if (valor === undefined) {
        saida += parte;
      } else if (valor !== '') {
        saida += valor;
      }
      logoDepoisDeVazia = valor === '';
      return;
    }
    // Texto vazio entre duas variáveis espera o próximo texto: é nele que a limpeza cola na variável vazia.
    if (logoDepoisDeVazia && (parte !== '' || indice === partes.length - 1)) {
      const [antes, depois] = limparEntornoDeVariavelVazia(saida, parte);
      saida = antes + depois;
      logoDepoisDeVazia = false;
    } else {
      saida += parte;
    }
  });
  return saida;
}

/**
 * Troca as variáveis {saudacao}, {primeiro_nome}, {nome} e {meu_nome}. Frase é o trecho até ponto, exclamação,
 * interrogação ou quebra de linha. Sem o seu nome, sai inteira cada frase que tem {meu_nome}; se isso deixar o texto
 * vazio, vale só a troca simples.
 */
export function aplicarVariaveis(texto: string, contexto: ContextoVariaveis): string {
  const meuNome = (contexto.meuNome ?? '').trim();
  const valores = new Map<string, string>([
    ['saudacao', saudacaoDoHorario(contexto.agora)],
    ['primeiro_nome', primeiroNomeDoContato(contexto.nomeContato)],
    ['nome', (contexto.nomeContato ?? '').trim()],
    ['meu_nome', meuNome],
  ]);
  const semFraseDoNome = texto
    .split(FIM_DE_FRASE)
    .filter((frase) => meuNome !== '' || !frase.includes('{meu_nome}'))
    .join('');
  const resultado = trocarVariaveis(semFraseDoNome, valores).trim();
  return resultado !== '' ? resultado : trocarVariaveis(texto, valores).trim();
}

/** Erro do texto livre para a caixa (aba Arthena), ou null quando ele serve. Espaço e quebra de linha sozinhos não servem. */
export function validarTextoLivre(texto: string): string | null {
  return texto.trim() === '' ? 'Escreva ou escolha uma resposta antes de inserir.' : null;
}

/** Aviso mostrado quando o nome do contato não pôde ser lido: o texto já está na caixa, sem o nome. */
export const AVISO_NOME_NAO_LIDO = 'Não consegui ler o nome do contato. Confira o texto antes de enviar.';

/** Prazo para ler o nome do contato antes de colocar o texto na caixa, em milissegundos. */
export const PRAZO_LEITURA_NOME_MS = 1500;

/** Resultado da leitura do nome. `lido` diz se a página respondeu, mesmo quando não há conversa aberta. */
export interface LeituraDoNome {
  nome: string | null;
  lido: boolean;
}

/**
 * Espera a leitura do nome por no máximo `prazoMs`. Falha ou atraso devolvem `lido: false` e nome nulo. Uma falha que
 * chega depois do prazo também é tratada aqui, para não virar erro solto.
 */
export async function lerNomeComPrazo(
  ler: () => Promise<string | null>,
  prazoMs: number = PRAZO_LEITURA_NOME_MS,
): Promise<LeituraDoNome> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<LeituraDoNome>((resolver) => {
    relogio = setTimeout(() => resolver({ nome: null, lido: false }), prazoMs);
  });
  const leitura = Promise.resolve()
    .then(ler)
    .then(
      (nome): LeituraDoNome => ({ nome, lido: true }),
      (): LeituraDoNome => ({ nome: null, lido: false }),
    );
  try {
    return await Promise.race([leitura, prazo]);
  } finally {
    clearTimeout(relogio);
  }
}
