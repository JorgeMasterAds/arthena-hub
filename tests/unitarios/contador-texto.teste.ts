import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classificarLimite, contarTexto, lerPartesDaCaixa, rotuloContador } from '../../src/whatsapp/injecao/contador-texto';
import type { NoDaCaixa } from '../../src/whatsapp/injecao/contador-texto';

const NO_ELEMENTO = 1;
const NO_TEXTO = 3;

/**
 * Nós falsos da caixa de texto, com a mesma forma que a leitura usa no DOM (nodeType, tagName, childNodes e getAttribute).
 */
function texto(valor: string): NoDaCaixa {
  return { nodeType: NO_TEXTO, nodeValue: valor };
}

function elemento(tag: string, filhos: NoDaCaixa[] = [], atributos: Record<string, string> = {}): NoDaCaixa {
  return {
    nodeType: NO_ELEMENTO,
    tagName: tag,
    childNodes: filhos,
    getAttribute: (nome) => atributos[nome] ?? null,
  };
}

/** Parágrafo do editor. */
const paragrafo = (...filhos: NoDaCaixa[]): NoDaCaixa => elemento('P', filhos);
/** Quebra de linha. */
const quebra = (): NoDaCaixa => elemento('BR');
/** Caixa de texto (área editável) com os blocos dados. */
const caixa = (...filhos: NoDaCaixa[]): NoDaCaixa => elemento('DIV', filhos);

describe('contarTexto', () => {
  it('conta palavras separadas por espaços múltiplos, tabulação e quebra de linha', () => {
    assert.deepEqual(contarTexto(['um   dois\n\ttrês']), { palavras: 3, caracteres: 15 });
  });

  it('aparar o texto não muda a contagem de caracteres, só a de palavras', () => {
    assert.deepEqual(contarTexto(['  um dois  ']), { palavras: 2, caracteres: 11 });
  });

  it('texto vazio e só espaços têm zero palavras', () => {
    assert.deepEqual(contarTexto([]), { palavras: 0, caracteres: 0 });
    assert.deepEqual(contarTexto(['', '   \n ']), { palavras: 0, caracteres: 5 });
  });

  it('uma palavra conta como 1', () => {
    assert.deepEqual(contarTexto(['oi']), { palavras: 1, caracteres: 2 });
  });

  it('junta as partes antes de contar: palavra partida em duas partes conta uma vez', () => {
    assert.deepEqual(contarTexto(['hel', 'lo']), { palavras: 1, caracteres: 5 });
    assert.deepEqual(contarTexto(['oi', ' ', 'tudo']), { palavras: 2, caracteres: 7 });
  });

  it('um emoji conta como 1 caractere (ponto de código)', () => {
    assert.deepEqual(contarTexto(['😀']), { palavras: 1, caracteres: 1 });
    assert.deepEqual(contarTexto(['oi 😀']), { palavras: 2, caracteres: 4 });
  });

  it('emoji de imagem entra como texto na contagem (pelo texto original)', () => {
    assert.deepEqual(contarTexto(['oi ', '😀', ' tudo']), { palavras: 3, caracteres: 9 });
  });

  it('quebra de linha conta como 1 caractere', () => {
    assert.deepEqual(contarTexto(['a', '\n', 'b']), { palavras: 2, caracteres: 3 });
  });
});

describe('classificarLimite', () => {
  it('até 1000 caracteres é normal, e exatamente 1000 não avisa', () => {
    assert.equal(classificarLimite(0), 'normal');
    assert.equal(classificarLimite(1000), 'normal');
  });

  it('1001 caracteres ou mais passa do limite', () => {
    assert.equal(classificarLimite(1001), 'acima');
    assert.equal(classificarLimite(5000), 'acima');
  });

  it('aceita outro limite', () => {
    assert.equal(classificarLimite(5, 5), 'normal');
    assert.equal(classificarLimite(6, 5), 'acima');
  });
});

describe('rotuloContador', () => {
  it('singular quando é 1 palavra e 1 caractere', () => {
    assert.deepEqual(rotuloContador({ palavras: 1, caracteres: 1 }), { texto: '1 palavra · 1 caractere', aviso: false });
  });

  it('plural com palavras e caracteres', () => {
    assert.deepEqual(rotuloContador({ palavras: 12, caracteres: 64 }), { texto: '12 palavras · 64 caracteres', aviso: false });
    assert.deepEqual(rotuloContador({ palavras: 2, caracteres: 3 }), { texto: '2 palavras · 3 caracteres', aviso: false });
  });

  it('zero palavras e zero caracteres', () => {
    assert.deepEqual(rotuloContador({ palavras: 0, caracteres: 0 }), { texto: '0 palavras · 0 caracteres', aviso: false });
  });

  it('separador de milhar pt-BR, e exatamente 1000 caracteres ainda não avisa', () => {
    assert.deepEqual(rotuloContador({ palavras: 210, caracteres: 1000 }), {
      texto: '210 palavras · 1.000 caracteres',
      aviso: false,
    });
  });

  it('acima de 1000 caracteres: aviso e "passou de 1.000", sem a contagem de palavras', () => {
    assert.deepEqual(rotuloContador({ palavras: 230, caracteres: 1204 }), {
      texto: '1.204 caracteres · passou de 1.000',
      aviso: true,
    });
    assert.equal(rotuloContador({ palavras: 200, caracteres: 1001 }).aviso, true);
  });

  it('aceita outro limite', () => {
    assert.deepEqual(rotuloContador({ palavras: 1, caracteres: 6 }, 5), { texto: '6 caracteres · passou de 5', aviso: true });
  });
});

describe('lerPartesDaCaixa', () => {
  it('caixa vazia (um parágrafo só com a quebra de marcação do editor) não tem partes', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(quebra()))), []);
  });

  it('texto de nós de texto e de elementos aninhados, na ordem', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(elemento('SPAN', [texto('oi ')]), texto('tudo')))), ['oi ', 'tudo']);
  });

  it('emoji de imagem entra pelo data-plain-text, sem ler o que há dentro do elemento', () => {
    const partes = lerPartesDaCaixa(
      caixa(paragrafo(texto('oi '), elemento('IMG', [texto('alt')], { 'data-plain-text': '😀' }), texto(' tudo')))
    );
    assert.deepEqual(partes, ['oi ', '😀', ' tudo']);
    assert.equal(contarTexto(partes).palavras, 3);
  });

  it('quebra de linha no meio do parágrafo vira uma quebra de linha', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(texto('a'), quebra(), texto('b')))), ['a', '\n', 'b']);
  });

  it('quebra no fim do parágrafo não cria linha visível', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(texto('a'), quebra()))), ['a']);
  });

  it('parágrafos são linhas: uma quebra entre um e outro', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(texto('a')), paragrafo(texto('b')))), ['a', '\n', 'b']);
  });

  it('parágrafo vazio no meio conta como linha em branco', () => {
    const partes = lerPartesDaCaixa(caixa(paragrafo(texto('a')), paragrafo(quebra()), paragrafo(texto('b'))));
    assert.deepEqual(partes, ['a', '\n', '\n', 'b']);
  });

  it('parágrafo vazio antes do texto também conta como linha em branco', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(quebra()), paragrafo(texto('a')))), ['\n', 'a']);
  });

  it('bloco que tem outro bloco dentro não conta como linha: a linha é o bloco de dentro', () => {
    const partes = lerPartesDaCaixa(caixa(elemento('DIV', [paragrafo(texto('a')), paragrafo(texto('b'))])));
    assert.deepEqual(partes, ['a', '\n', 'b']);
  });

  it('caractere de largura zero não conta', () => {
    assert.deepEqual(lerPartesDaCaixa(caixa(paragrafo(texto('​')))), []);
  });
});
