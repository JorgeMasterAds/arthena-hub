import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ESTILO_PAGINA_VERTICAL } from '../../src/whatsapp/injecao/estilos';
import {
  ATRIBUTO_FAIXA_FOTOS,
  LARGURA_FAIXA_FOTOS,
  MAXIMO_FOTOS_NA_FAIXA,
  TAMANHO_FOTO_FAIXA,
  assinaturaDaFaixa,
  faixaVisivel,
  iniciaisDoTitulo,
  montarItensDaFaixa,
  textoDaBolinha,
  type ConversaDaLista,
} from '../../src/whatsapp/injecao/faixa-fotos-regras';
import { LARGURA_COLUNA_NAVEGACAO } from '../../src/whatsapp/injecao/vertical-regras';

function conversa(titulo: string, extra: Partial<ConversaDaLista> = {}): ConversaDaLista {
  return { titulo, urlFoto: null, naoLidas: 0, ...extra };
}

describe('faixaVisivel: a faixa só aparece no modo estreito, com a conversa na frente', () => {
  it('modo estreito com conversa na frente vale', () => {
    assert.equal(faixaVisivel(true, 'conversa'), true);
  });

  it('na lista não aparece, porque a lista já mostra tudo', () => {
    assert.equal(faixaVisivel(true, 'lista'), false);
  });

  it('no modo largo nada muda', () => {
    assert.equal(faixaVisivel(false, 'conversa'), false);
  });
});

describe('textoDaBolinha: número de não lidas; 99+ acima de 99; vazio sem não lidas', () => {
  it('zero, negativo, NaN e infinito não mostram bolinha', () => {
    assert.equal(textoDaBolinha(0), '');
    assert.equal(textoDaBolinha(-3), '');
    assert.equal(textoDaBolinha(Number.NaN), '');
    assert.equal(textoDaBolinha(Number.POSITIVE_INFINITY), '');
  });

  it('o número sai inteiro, e acima de 99 vira 99+', () => {
    assert.equal(textoDaBolinha(1), '1');
    assert.equal(textoDaBolinha(2.7), '2');
    assert.equal(textoDaBolinha(99), '99');
    assert.equal(textoDaBolinha(100), '99+');
  });
});

describe('iniciaisDoTitulo: iniciais do nome; sem letras, vazio (a faixa mostra um ícone)', () => {
  it('primeiro e último nome, em maiúscula', () => {
    assert.equal(iniciaisDoTitulo('Maria da Silva'), 'MS');
    assert.equal(iniciaisDoTitulo('josé maria'), 'JM');
  });

  it('um nome só usa a primeira letra', () => {
    assert.equal(iniciaisDoTitulo('Ana'), 'A');
  });

  it('telefone e título vazio não têm iniciais; emoji não entra', () => {
    assert.equal(iniciaisDoTitulo('+55 11 99999-0000'), '');
    assert.equal(iniciaisDoTitulo(''), '');
    assert.equal(iniciaisDoTitulo('🙂 Carla'), 'C');
  });
});

describe('montarItensDaFaixa: ordem da lista, limite de conversas, uma só conversa aberta', () => {
  it('mantém a ordem da lista', () => {
    const itens = montarItensDaFaixa([conversa('Bia'), conversa('Caio'), conversa('Dani')], null);
    assert.deepEqual(
      itens.map((item) => item.titulo),
      ['Bia', 'Caio', 'Dani']
    );
  });

  it(`mostra no máximo ${MAXIMO_FOTOS_NA_FAIXA} conversas, começando pela primeira da lista`, () => {
    const muitas = Array.from({ length: MAXIMO_FOTOS_NA_FAIXA + 10 }, (_, indice) => conversa(`Contato ${indice + 1}`));
    const itens = montarItensDaFaixa(muitas, null);
    assert.equal(itens.length, MAXIMO_FOTOS_NA_FAIXA);
    assert.equal(itens[0].titulo, 'Contato 1');
  });

  it('marca só a conversa aberta, e só a primeira com aquele nome', () => {
    const itens = montarItensDaFaixa([conversa('Bia'), conversa('Caio'), conversa('Caio')], 'Caio');
    assert.deepEqual(
      itens.map((item) => item.aberta),
      [false, true, false]
    );
  });

  it('sem conversa aberta (título nulo ou só espaço), nenhuma fica marcada', () => {
    assert.equal(montarItensDaFaixa([conversa('Bia')], null)[0].aberta, false);
    assert.equal(montarItensDaFaixa([conversa('Bia')], '  ')[0].aberta, false);
  });

  it('leva foto, iniciais e bolinha de cada conversa', () => {
    const [item] = montarItensDaFaixa([conversa('Ana Lima', { urlFoto: 'https://exemplo.test/foto.jpg', naoLidas: 120 })], null);
    assert.equal(item.urlFoto, 'https://exemplo.test/foto.jpg');
    assert.equal(item.iniciais, 'AL');
    assert.equal(item.textoBolinha, '99+');
  });
});

describe('assinaturaDaFaixa: muda só quando a faixa muda (sem laço de reescrita)', () => {
  it('a mesma lista dá a mesma assinatura', () => {
    const primeira = montarItensDaFaixa([conversa('Bia', { naoLidas: 2 })], 'Bia');
    const segunda = montarItensDaFaixa([conversa('Bia', { naoLidas: 2 })], 'Bia');
    assert.equal(assinaturaDaFaixa(primeira), assinaturaDaFaixa(segunda));
  });

  it('muda com a bolinha, com a conversa aberta e com a ordem', () => {
    const base = assinaturaDaFaixa(montarItensDaFaixa([conversa('Bia'), conversa('Caio')], 'Bia'));
    assert.notEqual(assinaturaDaFaixa(montarItensDaFaixa([conversa('Bia', { naoLidas: 1 }), conversa('Caio')], 'Bia')), base);
    assert.notEqual(assinaturaDaFaixa(montarItensDaFaixa([conversa('Bia'), conversa('Caio')], 'Caio')), base);
    assert.notEqual(assinaturaDaFaixa(montarItensDaFaixa([conversa('Caio'), conversa('Bia')], 'Bia')), base);
  });
});

describe('estilos da faixa: largura e marcas batem com o código', () => {
  it('a largura da faixa na CSS é a mesma constante da lógica', () => {
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`--arthena-faixa-largura: ${LARGURA_FAIXA_FOTOS}px`));
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`width: ${LARGURA_FAIXA_FOTOS}px !important`));
  });

  it('a CSS usa as marcas que o código põe: faixa, foto, texto, bolinha e conversa aberta', () => {
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`[${ATRIBUTO_FAIXA_FOTOS}]`));
    for (const marca of ['data-arthena-foto', 'data-arthena-foto-texto', 'data-arthena-bolinha', 'aria-current="true"']) {
      assert.ok(ESTILO_PAGINA_VERTICAL.includes(marca), `falta ${marca} na CSS`);
    }
  });

  it('com privacidade ligada, as iniciais ficam borradas e passar o mouse revela', () => {
    assert.ok(ESTILO_PAGINA_VERTICAL.includes('#arthena-privacidade) [data-arthena-foto-texto]'));
    assert.ok(ESTILO_PAGINA_VERTICAL.includes('filter: blur(6px)'));
  });
});

describe('tamanhos do modo estreito: coluna do WhatsApp 44 px, faixa 44 px e foto 34 px', () => {
  it('a coluna de ícones do WhatsApp tem 44 px na regra de CSS, e a gaveta usa a mesma medida', () => {
    assert.equal(LARGURA_COLUNA_NAVEGACAO, 44);
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`width: ${LARGURA_COLUNA_NAVEGACAO}px !important`));
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`left: calc(${LARGURA_COLUNA_NAVEGACAO}px + var(--arthena-faixa-largura, 0px))`));
  });

  it('a faixa tem 44 px, as fotos 34 px, e a bolinha e o anel vêm menores na mesma proporção', () => {
    assert.equal(LARGURA_FAIXA_FOTOS, 44);
    assert.equal(TAMANHO_FOTO_FAIXA, 34);
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`width: ${TAMANHO_FOTO_FAIXA}px;`));
    assert.ok(ESTILO_PAGINA_VERTICAL.includes('min-width: 15px;'), 'bolinha de não lidas com 15 px');
    assert.ok(ESTILO_PAGINA_VERTICAL.includes('0 0 0 3px #25d366'), 'anel da conversa aberta com 3 px');
  });

  it('o anel (2 px de recorte e 3 px de cor) e a bolinha cabem dentro da faixa, sem corte', () => {
    const margemLateral = (LARGURA_FAIXA_FOTOS - TAMANHO_FOTO_FAIXA) / 2;
    assert.ok(margemLateral >= 2 + 3, 'o anel de fora cabe na margem');
    assert.ok(TAMANHO_FOTO_FAIXA + margemLateral + 2 <= LARGURA_FAIXA_FOTOS, 'a bolinha sobra 2 px da borda direita da foto');
  });
});

describe('contorno de foco: a foto não tem contorno colorido, só o anel da conversa aberta', () => {
  it('a foto zera o contorno de foco (inclusive o de teclado)', () => {
    assert.match(ESTILO_PAGINA_VERTICAL, /\[data-arthena-foto\]:focus-visible\s*\{\s*outline:\s*none;/);
  });

  it('nenhuma regra de foto põe contorno colorido em foco', () => {
    assert.doesNotMatch(ESTILO_PAGINA_VERTICAL, /\[data-arthena-foto\][^{]*:focus[^{]*\{[^}]*outline:\s*2px/);
  });

  it('o anel verde é da conversa aberta (aria-current), e a bolinha de não lidas continua na foto', () => {
    assert.match(ESTILO_PAGINA_VERTICAL, /\[data-arthena-foto\]\[aria-current="true"\]\s*\{/);
    assert.ok(ESTILO_PAGINA_VERTICAL.includes('[data-arthena-bolinha]'));
  });
});
