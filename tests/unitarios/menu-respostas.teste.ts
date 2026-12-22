import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RespostaPronta } from '../../src/core/tipos';
import {
  calcularPosicaoMenuRespostas,
  LIMITE_RESPOSTAS_NO_MENU,
  limitarItensDoMenu,
  montarDiagnosticoBotaoAz,
  montarItensDeRespostas,
  montarRotulo,
  posicaoDoCliqueNaJanela,
  prenderPosicaoNaJanela,
  rotuloDaResposta,
  validarPedidoDoBotaoAz,
  validarRetanguloDoBotao,
  type ItemDoMenuDeRespostas,
} from '../../src/desktop/menu-respostas';

describe('calcularPosicaoMenuRespostas', () => {
  it('abre o menu acima do botão, alinhado à borda esquerda dele', () => {
    const botao = { x: 100, y: 600, largura: 40, altura: 30 };
    // Topo do botão na janela: 10 + 600 = 610. Altura estimada com 5 itens: 5 * 28 + 12 = 152. Resultado: 458.
    assert.deepEqual(calcularPosicaoMenuRespostas(botao, { x: 64, y: 10 }, 5), { x: 164, y: 458 });
  });

  it('arredonda as coordenadas para número inteiro', () => {
    const botao = { x: 100.4, y: 600.6, largura: 40, altura: 30 };
    // x: 0.4 + 100.4 = 100.8 -> 101. y: 600.6 - (28 + 12) = 560.6 -> 561.
    assert.deepEqual(calcularPosicaoMenuRespostas(botao, { x: 0.4, y: 0 }, 1), { x: 101, y: 561 });
  });

  it('continua acima do botão mesmo sem itens', () => {
    const botao = { x: 10, y: 300, largura: 40, altura: 30 };
    assert.equal(calcularPosicaoMenuRespostas(botao, { x: 0, y: 0 }, 0).y, 288);
  });
});

describe('prenderPosicaoNaJanela', () => {
  const janela = { largura: 1000, altura: 700 };

  it('mantém a posição quando ela já está dentro da janela', () => {
    assert.deepEqual(prenderPosicaoNaJanela({ x: 400, y: 300 }, janela), { x: 400, y: 300 });
  });

  it('não deixa o menu subir acima do topo: começa na linha zero', () => {
    // Menu com 40 itens nasce em y = -250 quando o botão está perto do topo.
    assert.deepEqual(prenderPosicaoNaJanela({ x: 400, y: -250 }, janela), { x: 400, y: 0 });
  });

  it('não deixa a posição sair pela direita nem pela base da janela', () => {
    assert.deepEqual(prenderPosicaoNaJanela({ x: 1200, y: 900 }, janela), { x: 1000, y: 700 });
  });

  it('não deixa a posição ficar negativa à esquerda e arredonda', () => {
    assert.deepEqual(prenderPosicaoNaJanela({ x: -5.4, y: 10.6 }, janela), { x: 0, y: 11 });
  });
});

describe('montarRotulo', () => {
  it('devolve o texto igual quando ele cabe no limite', () => {
    assert.equal(montarRotulo('Bom dia, tudo bem?', 60), 'Bom dia, tudo bem?');
  });

  it('corta com reticências quando passa do limite', () => {
    const rotulo = montarRotulo('a'.repeat(100), 60);
    assert.equal(rotulo, `${'a'.repeat(59)}…`);
    assert.equal(Array.from(rotulo).length, 60);
  });

  it('não deixa espaço antes das reticências', () => {
    assert.equal(montarRotulo('abcdefghijklmnopqrs tuvwxyz', 21), 'abcdefghijklmnopqrs…');
  });

  it('junta espaços e quebras de linha em um espaço só', () => {
    assert.equal(montarRotulo('Olá,\n\n  tudo   bem?', 60), 'Olá, tudo bem?');
  });

  it('conta caracteres e não corta emoji ao meio', () => {
    const rotulo = montarRotulo('\u{1F600}'.repeat(70), 60);
    assert.equal(rotulo, `${'\u{1F600}'.repeat(59)}…`);
  });
});

describe('rotuloDaResposta', () => {
  it('usa o título quando ele existe', () => {
    assert.equal(rotuloDaResposta('Boas-vindas', 'Olá! Seja bem-vindo.'), 'Boas-vindas');
  });

  it('usa o começo do texto quando o título está vazio', () => {
    assert.equal(rotuloDaResposta('   ', 'Olá! Seja bem-vindo.'), 'Olá! Seja bem-vindo.');
  });

  it('escreve & como && para o menu mostrar o caractere', () => {
    assert.equal(rotuloDaResposta('Preço & prazo', ''), 'Preço && prazo');
  });
});

describe('limitarItensDoMenu', () => {
  it('mostra no máximo 30 itens', () => {
    const itens = Array.from({ length: 45 }, (_, indice) => indice);
    const limitados = limitarItensDoMenu(itens);
    assert.equal(LIMITE_RESPOSTAS_NO_MENU, 30);
    assert.equal(limitados.length, 30);
    assert.equal(limitados[29], 29);
  });

  it('mantém a lista inteira quando ela já cabe', () => {
    assert.deepEqual(limitarItensDoMenu(['a', 'b']), ['a', 'b']);
  });
});

describe('montarItensDeRespostas', () => {
  const resposta = (id: string, titulo: string, usos = 0, atalho = `/${id}`): RespostaPronta => ({
    id,
    titulo,
    atalho,
    texto: `Texto de ${id}`,
    usos,
    criadaEm: '2026-10-22T10:00:00.000Z',
    atualizadaEm: '2026-10-22T10:00:00.000Z',
  });

  /** Só os rótulos das respostas, na ordem do menu. */
  const rotulosDasRespostas = (itens: ItemDoMenuDeRespostas[]): string[] =>
    itens.flatMap((item) => (item.tipo === 'resposta' ? [item.rotulo] : []));

  it('com respostas, mostra só as respostas e depois Gerenciar respostas…', () => {
    const boasVindas = resposta('a', 'Boas-vindas');
    const primeiroContato = resposta('b', 'Primeiro contato');
    assert.deepEqual(montarItensDeRespostas([primeiroContato, boasVindas]), [
      { tipo: 'resposta', rotulo: 'Boas-vindas', indice: 0, resposta: boasVindas },
      { tipo: 'resposta', rotulo: 'Primeiro contato', indice: 1, resposta: primeiroContato },
      { tipo: 'separador' },
      { tipo: 'gerenciar', rotulo: 'Gerenciar respostas…' },
    ]);
  });

  it('sem respostas, mostra um aviso desabilitado e Criar respostas…', () => {
    assert.deepEqual(montarItensDeRespostas([]), [
      { tipo: 'aviso', rotulo: 'Nenhuma resposta pronta' },
      { tipo: 'gerenciar', rotulo: 'Criar respostas…' },
    ]);
  });

  it('ordena pelas mais usadas e, no empate, pelo título', () => {
    const itens = montarItensDeRespostas([resposta('a', 'Zeta', 1), resposta('b', 'Beta', 3), resposta('c', 'Alfa', 1)]);
    assert.deepEqual(rotulosDasRespostas(itens), ['Beta', 'Alfa', 'Zeta']);
  });

  it('usa o atalho como rótulo quando o título está vazio', () => {
    assert.deepEqual(rotulosDasRespostas(montarItensDeRespostas([resposta('a', '  ', 0, '/oi')])), ['/oi']);
  });

  it('mostra no máximo 30 respostas e Gerenciar respostas… continua no fim', () => {
    const respostas = Array.from({ length: 35 }, (_, indice) => resposta(`r${indice}`, `Resposta ${indice}`));
    const itens = montarItensDeRespostas(respostas);
    assert.equal(rotulosDasRespostas(itens).length, LIMITE_RESPOSTAS_NO_MENU);
    assert.deepEqual(itens.at(-1), { tipo: 'gerenciar', rotulo: 'Gerenciar respostas…' });
  });

  it('escapa & no rótulo do item', () => {
    assert.deepEqual(rotulosDasRespostas(montarItensDeRespostas([resposta('a', 'Preço & prazo')])), ['Preço && prazo']);
  });
});

describe('validarRetanguloDoBotao', () => {
  it('aceita os quatro números dentro de 0 a 10000', () => {
    const botao = { x: 10.5, y: 600, largura: 40, altura: 30 };
    assert.deepEqual(validarRetanguloDoBotao(botao), botao);
  });

  it('recusa número que não é finito, negativo ou acima de 10000', () => {
    assert.equal(validarRetanguloDoBotao({ x: Number.NaN, y: 1, largura: 1, altura: 1 }), null);
    assert.equal(validarRetanguloDoBotao({ x: 1, y: Number.POSITIVE_INFINITY, largura: 1, altura: 1 }), null);
    assert.equal(validarRetanguloDoBotao({ x: -1, y: 1, largura: 1, altura: 1 }), null);
    assert.equal(validarRetanguloDoBotao({ x: 1, y: 1, largura: 10001, altura: 1 }), null);
  });

  it('recusa pedido sem o formato esperado', () => {
    assert.equal(validarRetanguloDoBotao(null), null);
    assert.equal(validarRetanguloDoBotao('x'), null);
    assert.equal(validarRetanguloDoBotao({ x: 1, y: 1, largura: 1 }), null);
    assert.equal(validarRetanguloDoBotao({ x: '1', y: 1, largura: 1, altura: 1 }), null);
  });
});

describe('validarPedidoDoBotaoAz', () => {
  const retangulo = { x: 10, y: 600, largura: 36, altura: 36 };

  it('aceita um clique com o retângulo e o que está sob o centro do botão', () => {
    const pedido = validarPedidoDoBotaoAz({
      tipo: 'clique',
      cliqueNoBotao: true,
      ...retangulo,
      centro: { tag: 'DIV', testid: null, eOBotao: true },
    });
    assert.deepEqual(pedido, {
      tipo: 'clique',
      cliqueNoBotao: true,
      retangulo,
      centro: { tag: 'DIV', testid: null, eOBotao: true },
    });
  });

  it('aceita o clique mesmo sem um centro válido: o centro fica nulo', () => {
    const pedido = validarPedidoDoBotaoAz({ tipo: 'clique', cliqueNoBotao: false, ...retangulo, centro: { tag: 'DIV' } });
    assert.deepEqual(pedido, { tipo: 'clique', cliqueNoBotao: false, retangulo, centro: null });
  });

  it('recusa clique sem retângulo válido', () => {
    assert.equal(validarPedidoDoBotaoAz({ tipo: 'clique', cliqueNoBotao: true, x: 1, y: 1, largura: 1 }), null);
  });

  it('aceita o método de uma inserção e recusa método desconhecido', () => {
    assert.deepEqual(validarPedidoDoBotaoAz({ tipo: 'insercao', metodo: 'colagem', motivo: null }), {
      tipo: 'insercao',
      metodo: 'colagem',
      motivo: null,
    });
    assert.equal(validarPedidoDoBotaoAz({ tipo: 'insercao', metodo: 'outro', motivo: null }), null);
  });

  it('recusa pedido sem tipo conhecido', () => {
    assert.equal(validarPedidoDoBotaoAz({ x: 1 }), null);
    assert.equal(validarPedidoDoBotaoAz(null), null);
  });
});

describe('montarDiagnosticoBotaoAz', () => {
  const agora = new Date(2026, 9, 16, 14, 5, 9);

  it('traz a data no formato DD/MM/YYYY HH:mm:ss e uma linha por dado', () => {
    const texto = montarDiagnosticoBotaoAz(
      {
        cliqueNoBotao: true,
        centro: { tag: 'DIV', testid: null, eOBotao: true },
        posicao: { x: 412, y: 655 },
        quantidadeDeItens: 12,
        escolhido: { indice: 3, tamanho: 148 },
        metodo: 'execCommand',
        presente: true,
        motivo: null,
      },
      agora
    );
    assert.match(texto, /Gravado em: 16\/10\/2026 14:05:09/);
    assert.match(texto, /Clique recebido no botão: sim/);
    assert.match(texto, /Elemento no centro do botão: DIV \(data-testid: nenhum\), é o próprio botão: sim/);
    assert.match(texto, /Posição enviada ao menu: x 412, y 655/);
    assert.match(texto, /Itens no menu: 12/);
    assert.match(texto, /Item escolhido: posição 3 \(0 = primeiro\), 148 caracteres/);
    assert.match(texto, /Método de inserção: execCommand/);
    assert.match(texto, /Texto presente após a verificação: sim/);
    assert.match(texto, /Motivo da falha: nenhum/);
  });

  it('mostra o que não aconteceu como não enviado ou não tentado, com o motivo', () => {
    const texto = montarDiagnosticoBotaoAz(
      {
        cliqueNoBotao: false,
        centro: { tag: 'SPAN', testid: 'x', eOBotao: false },
        posicao: null,
        quantidadeDeItens: null,
        escolhido: null,
        metodo: null,
        presente: null,
        motivo: 'a caixa de texto não está na página',
      },
      agora
    );
    assert.match(texto, /Clique recebido no botão: não/);
    assert.match(texto, /Elemento no centro do botão: SPAN \(data-testid: x\), é o próprio botão: não/);
    assert.match(texto, /Posição enviada ao menu: não enviada/);
    assert.match(texto, /Itens no menu: não montado/);
    assert.match(texto, /Método de inserção: não tentado/);
    assert.match(texto, /Motivo da falha: a caixa de texto não está na página/);
  });
});

describe('posicaoDoCliqueNaJanela', () => {
  it('soma o canto da vista da conta ao clique, para o menu abrir onde a pessoa clicou', () => {
    assert.deepEqual(posicaoDoCliqueNaJanela({ x: 64, y: 0 }, { x: 300, y: 200 }), { x: 364, y: 200 });
  });

  it('arredonda para pixels inteiros', () => {
    assert.deepEqual(posicaoDoCliqueNaJanela({ x: 64.4, y: 10 }, { x: 10.3, y: 20.6 }), { x: 75, y: 31 });
  });
});
