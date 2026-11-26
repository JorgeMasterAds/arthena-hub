import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { resolve } from 'node:path';
import { CANAIS as CANAIS_NUCLEO } from '../../src/core/canais';
import { CANAIS_WHATSAPP } from '../../src/whatsapp/canais-locais';
import { ESTILO_PAGINA_VERTICAL, ESTILO_SEM_BARRAS_DE_ROLAGEM } from '../../src/whatsapp/injecao/estilos';
import { SELETORES } from '../../src/whatsapp/seletores';
import {
  ATRIBUTO_BOTAO_VOLTAR,
  ATRIBUTO_COLUNA_VERTICAL,
  ATRIBUTO_GAVETA_VERTICAL,
  ATRIBUTO_MODO_VERTICAL,
  ATRIBUTO_TELA_VERTICAL,
  VALOR_GAVETA_ABERTA,
  VALOR_MODO_VERTICAL,
  deveVoltarComEsc,
  ehModoVertical,
  gavetaVisivel,
  proximaPedida,
  telaVisivel,
} from '../../src/whatsapp/injecao/vertical-regras';

describe('ehModoVertical: só vertical e celular pedem o modo app', () => {
  it('vertical e celular valem', () => {
    assert.equal(ehModoVertical('vertical'), true);
    assert.equal(ehModoVertical('celular'), true);
  });

  it('largo, valores desconhecidos e não texto ficam de fora', () => {
    assert.equal(ehModoVertical('largo'), false);
    assert.equal(ehModoVertical('VERTICAL'), false);
    assert.equal(ehModoVertical(undefined), false);
    assert.equal(ehModoVertical(null), false);
    assert.equal(ehModoVertical({ modo: 'vertical' }), false, 'o objeto de evento é lido antes, na página');
  });
});

describe('telaVisivel: sem conversa aberta, a tela é sempre a lista', () => {
  it('sem conversa, a lista aparece mesmo com a conversa pedida', () => {
    assert.equal(telaVisivel(false, 'conversa'), 'lista');
    assert.equal(telaVisivel(false, 'lista'), 'lista');
  });

  it('com conversa, a conversa aparece só quando ela foi pedida', () => {
    assert.equal(telaVisivel(true, 'conversa'), 'conversa');
    assert.equal(telaVisivel(true, 'lista'), 'lista');
  });
});

describe('proximaPedida: abrir pede a conversa; voltar e fechar pedem a lista', () => {
  it('clicar numa linha, trocar de conversa e entrar no modo pedem a conversa', () => {
    assert.equal(proximaPedida('linhaDaListaClicada'), 'conversa');
    assert.equal(proximaPedida('conversaTrocada'), 'conversa');
    assert.equal(proximaPedida('modoMudou'), 'conversa');
  });

  it('voltar e a conversa fechada pedem a lista', () => {
    assert.equal(proximaPedida('voltarPedido'), 'lista');
    assert.equal(proximaPedida('conversaFechada'), 'lista');
  });

  it('voltar e clicar de novo na mesma linha reabre a conversa, sem trocar de conversa', () => {
    let pedida = proximaPedida('modoMudou');
    assert.equal(telaVisivel(true, pedida), 'conversa');
    pedida = proximaPedida('voltarPedido');
    assert.equal(telaVisivel(true, pedida), 'lista', 'a conversa continua aberta no WhatsApp, mas a tela é a lista');
    pedida = proximaPedida('linhaDaListaClicada');
    assert.equal(telaVisivel(true, pedida), 'conversa');
  });
});

describe('deveVoltarComEsc: o Esc volta só da conversa, sem campo de texto e sem diálogo ou menu aberto', () => {
  it('volta da conversa', () => {
    assert.equal(deveVoltarComEsc({ tela: 'conversa', emCampoDeTexto: false, dialogoAberto: false }), true);
  });

  it('na lista não há para onde voltar', () => {
    assert.equal(deveVoltarComEsc({ tela: 'lista', emCampoDeTexto: false, dialogoAberto: false }), false);
  });

  it('com o foco num campo de texto, o Esc é do campo', () => {
    assert.equal(deveVoltarComEsc({ tela: 'conversa', emCampoDeTexto: true, dialogoAberto: false }), false);
  });

  it('com diálogo ou menu aberto, o Esc fecha ele primeiro', () => {
    assert.equal(deveVoltarComEsc({ tela: 'conversa', emCampoDeTexto: false, dialogoAberto: true }), false);
  });
});

describe('canais: a página e o processo principal usam o mesmo nome', () => {
  it('o modo do layout e o pedido dele têm o mesmo nome nos dois lados', () => {
    assert.equal(CANAIS_WHATSAPP.modoLayout, CANAIS_NUCLEO.whatsapp.modoLayout);
    assert.equal(CANAIS_WHATSAPP.pedirModoLayout, CANAIS_NUCLEO.whatsapp.pedirModoLayout);
  });
});

describe('estilos: o modo app não esconde a coluna de ícones e não fixa a largura das telas', () => {
  const blocos = ESTILO_PAGINA_VERTICAL.split('}');

  it('o CSS usa as marcas que a página põe no HTML', () => {
    assert.equal(VALOR_MODO_VERTICAL, 'vertical');
    for (const atributo of [ATRIBUTO_MODO_VERTICAL, ATRIBUTO_TELA_VERTICAL, ATRIBUTO_COLUNA_VERTICAL, ATRIBUTO_BOTAO_VOLTAR]) {
      assert.ok(ESTILO_PAGINA_VERTICAL.includes(atributo), `falta ${atributo} no CSS`);
    }
  });

  it('nenhuma regra esconde a coluna de navegação (ícones do WhatsApp)', () => {
    for (const bloco of blocos) {
      if (bloco.includes('navegacao')) assert.doesNotMatch(bloco, /display:\s*none/);
    }
  });

  it('as colunas de lista e conversa não têm largura em pixels: recebem o que sobra', () => {
    for (const bloco of blocos) {
      if (bloco.includes('[data-arthena-vertical="lista"]') || bloco.includes('[data-arthena-vertical="conversa"]')) {
        assert.doesNotMatch(bloco, /width:\s*\d+px/);
      }
    }
  });
});

describe('gavetaVisivel: a gaveta do contato só ocupa a conversa quando ela está na frente e com largura', () => {
  it('conversa na frente e gaveta com largura vale', () => {
    assert.equal(gavetaVisivel('conversa', 240), true);
  });

  it('gaveta fechada (largura zero) ou lista na frente não valem', () => {
    assert.equal(gavetaVisivel('conversa', 0), false);
    assert.equal(gavetaVisivel('lista', 240), false);
  });

  it('a marca da raiz tem o nome que o CSS usa', () => {
    assert.equal(ATRIBUTO_GAVETA_VERTICAL, 'data-arthena-gaveta');
    assert.equal(VALOR_GAVETA_ABERTA, 'aberta');
    assert.ok(ESTILO_PAGINA_VERTICAL.includes(`[${ATRIBUTO_GAVETA_VERTICAL}="${VALOR_GAVETA_ABERTA}"]`));
  });
});

describe('barras de rolagem: somem em todas as telas, sem tirar a rolagem', () => {
  it('a barra some (scrollbar-width e ::-webkit-scrollbar), sem regra que corte a rolagem', () => {
    assert.ok(ESTILO_SEM_BARRAS_DE_ROLAGEM.includes('scrollbar-width: none'));
    assert.ok(/::-webkit-scrollbar\s*\{[^}]*display:\s*none/.test(ESTILO_SEM_BARRAS_DE_ROLAGEM));
    assert.doesNotMatch(ESTILO_SEM_BARRAS_DE_ROLAGEM, /overflow(-x|-y)?:\s*hidden/);
  });
});

describe('estilos do modo app: linha das colunas, cabeçalho, gaveta e bordas vazias', () => {
  it('a linha das colunas perde a largura mínima de 748 px que o WhatsApp põe nela', () => {
    assert.ok(/:has\(> \[data-arthena-vertical\]\)\s*\{[^}]*min-width:\s*0 !important/.test(ESTILO_PAGINA_VERTICAL));
  });

  it('o bloco vazio do cabeçalho some, para o nome da conversa caber', () => {
    assert.ok(/#main header > div:empty\s*\{[^}]*display:\s*none/.test(ESTILO_PAGINA_VERTICAL));
  });

  it('a gaveta do contato, quando aberta, ocupa a área da conversa e fica dentro da janela', () => {
    assert.ok(/drawer-right"\]\s*\{[^}]*right:\s*0 !important/.test(ESTILO_PAGINA_VERTICAL));
    assert.ok(SELETORES.gavetaDoContato.includes('[data-testid="drawer-right"]'));
  });

  it('as camadas vazias da gaveta perdem a borda clara (a linha branca)', () => {
    assert.ok(/drawer-middle"\]\s*\{[^}]*border:\s*0 !important/.test(ESTILO_PAGINA_VERTICAL));
  });
});

describe('seletores do modo app: barra de ícones e coluna da conversa do WhatsApp atual', () => {
  it('a barra de ícones é achada pelo data-testid navbar-, porque o WhatsApp atual não tem tag nav', () => {
    assert.ok(SELETORES.barraDeIcones.includes('[data-testid^="navbar-"]'));
  });

  it('a coluna da conversa vale com a conversa aberta (#main) e sem conversa (painel de boas-vindas)', () => {
    assert.equal(SELETORES.colunaDaConversa[0], '#main');
    assert.ok(SELETORES.colunaDaConversa.includes('[data-testid="intro-panel"]'));
  });

  it('a página simulada tem a barra de ícones, a lista e a conversa, para os seletores casarem nos testes', () => {
    const html = readFileSync(resolve(process.cwd(), 'tests/e2e/fixtures/whatsapp-simulado.html'), 'utf8');
    assert.ok(html.includes('data-testid="navbar-primary-section"'));
    assert.ok(html.includes('id="pane-side"'));
    assert.ok(html.includes('id="main"'));
  });
});
