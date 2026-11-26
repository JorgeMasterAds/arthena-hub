/**
 * Contador de palavras e caracteres da caixa de texto do WhatsApp. As regras são puras: sem DOM e sem import de src/core,
 * porque o preload roda isolado. A leitura da caixa usa uma forma mínima de nó: o DOM real a cumpre, e os testes usam nós
 * falsos. O chip, a posição e a escuta da página ficam em contador-texto-tela.ts.
 */

/** Acima deste número de caracteres o chip avisa. Exatamente o limite ainda não avisa. */
export const LIMITE_DE_CARACTERES = 1000;

export interface ContagemTexto {
  palavras: number;
  caracteres: number;
}

export interface RotuloContador {
  texto: string;
  aviso: boolean;
}

/** Forma mínima de um nó da caixa. Nó de texto tem nodeType 3 e nodeValue; elemento tem nodeType 1, tagName e filhos. */
export interface NoDaCaixa {
  nodeType: number;
  nodeValue?: string | null;
  tagName?: string;
  childNodes?: ArrayLike<NoDaCaixa>;
  getAttribute?(nome: string): string | null;
}

const NO_ELEMENTO = 1;
const NO_TEXTO = 3;
/** Atributo em que o WhatsApp guarda o texto original de um emoji mostrado como imagem. */
const ATRIBUTO_TEXTO_PLANO = 'data-plain-text';
/** Blocos que começam uma linha nova na caixa (parágrafos do editor e linhas em div). */
const BLOCOS_DE_LINHA = ['P', 'DIV'];
/** Caracteres de largura zero que um editor pode deixar numa caixa vazia. A pessoa não digita esses caracteres. */
const CARACTERES_INVISIVEIS = /[​﻿]/g;

/**
 * Palavras e caracteres do texto, depois de juntar as partes. Caracteres são pontos de código (um emoji conta como 1).
 * Palavras são sequências de não espaços separadas por espaços ou quebras de linha, depois de aparar o texto.
 */
export function contarTexto(partes: readonly string[]): ContagemTexto {
  const texto = partes.join('');
  const aparado = texto.trim();
  return {
    palavras: aparado === '' ? 0 : aparado.split(/\s+/).length,
    caracteres: Array.from(texto).length,
  };
}

/** 'acima' só quando passa do limite: exatamente o limite é 'normal'. */
export function classificarLimite(caracteres: number, limite = LIMITE_DE_CARACTERES): 'normal' | 'acima' {
  return caracteres > limite ? 'acima' : 'normal';
}

/**
 * Texto do chip. Normal: "12 palavras · 64 caracteres". Acima do limite: "1.204 caracteres · passou de 1.000", com aviso
 * e sem a contagem de palavras. Separador de milhar pt-BR; singular quando a quantidade é 1.
 */
export function rotuloContador(contagem: ContagemTexto, limite = LIMITE_DE_CARACTERES): RotuloContador {
  const caracteres = formatarQuantidade(contagem.caracteres, 'caractere', 'caracteres');
  if (classificarLimite(contagem.caracteres, limite) === 'acima') {
    return { texto: `${caracteres} · passou de ${limite.toLocaleString('pt-BR')}`, aviso: true };
  }
  const palavras = formatarQuantidade(contagem.palavras, 'palavra', 'palavras');
  return { texto: `${palavras} · ${caracteres}`, aviso: false };
}

function formatarQuantidade(quantidade: number, singular: string, plural: string): string {
  return `${quantidade.toLocaleString('pt-BR')} ${quantidade === 1 ? singular : plural}`;
}

/**
 * Partes de texto da caixa, na ordem em que aparecem. Regras:
 * - nó de texto entra pelo próprio texto, sem caracteres invisíveis;
 * - elemento com data-plain-text (emoji de imagem) entra pelo atributo, sem ler o que há dentro dele;
 * - br vira quebra de linha, exceto quando é o último conteúdo do bloco: nesse caso não cria linha visível;
 * - bloco de linha (parágrafo ou div) que vem depois de outro conteúdo começa com quebra de linha. Bloco que tem outro
 *   bloco dentro não conta como linha: a linha é o bloco de dentro.
 */
export function lerPartesDaCaixa(caixa: NoDaCaixa): string[] {
  const leitura: EstadoDaLeitura = { partes: [], temConteudo: false, blocoAberto: false };
  percorrer(caixa, leitura);
  return leitura.partes;
}

interface EstadoDaLeitura {
  partes: string[];
  /** Já saiu algum pedaço não vazio, texto ou quebra. */
  temConteudo: boolean;
  /** Já foi aberto algum bloco de linha. */
  blocoAberto: boolean;
}

function emitir(leitura: EstadoDaLeitura, parte: string): void {
  if (parte === '') {
    return;
  }
  leitura.partes.push(parte);
  leitura.temConteudo = true;
}

function percorrer(no: NoDaCaixa, leitura: EstadoDaLeitura): void {
  const filhos: NoDaCaixa[] = Array.from(no.childNodes ?? []);
  filhos.forEach((filho, indice) => {
    if (filho.nodeType === NO_TEXTO) {
      emitir(leitura, (filho.nodeValue ?? '').replace(CARACTERES_INVISIVEIS, ''));
      return;
    }
    if (filho.nodeType !== NO_ELEMENTO) {
      return;
    }
    const textoPlano = filho.getAttribute?.(ATRIBUTO_TEXTO_PLANO) ?? null;
    if (textoPlano !== null) {
      emitir(leitura, textoPlano);
      return;
    }
    if (tagDe(filho) === 'BR') {
      if (!semConteudoDepois(filhos, indice)) {
        emitir(leitura, '\n');
      }
      return;
    }
    if (ehBlocoDeLinha(filho) && !Array.from(filho.childNodes ?? []).some(ehBlocoDeLinha)) {
      if (leitura.blocoAberto || leitura.temConteudo) {
        emitir(leitura, '\n');
      }
      leitura.blocoAberto = true;
    }
    percorrer(filho, leitura);
  });
}

function tagDe(no: NoDaCaixa): string {
  return (no.tagName ?? '').toUpperCase();
}

function ehBlocoDeLinha(no: NoDaCaixa): boolean {
  return no.nodeType === NO_ELEMENTO && BLOCOS_DE_LINHA.includes(tagDe(no));
}

/** Verdadeiro quando depois do índice só há texto vazio ou invisível: o nó não separa nada visível. */
function semConteudoDepois(irmaos: readonly NoDaCaixa[], indice: number): boolean {
  return irmaos
    .slice(indice + 1)
    .every(
      (irmao) => irmao.nodeType === NO_TEXTO && (irmao.nodeValue ?? '').replace(CARACTERES_INVISIVEIS, '').trim() === ''
    );
}
