import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { type AcaoDaLeitura, montarScriptDaLeitura } from '../../src/insta/pagina/leitura-seguidores';

/** Cliques que o documento falso recebeu ("TAG:texto"). Zerado antes de cada teste. */
let CLIQUES: string[] = [];
/** Teclas que o documento falso recebeu. Zerado antes de cada teste. */
let TECLAS: string[] = [];

beforeEach(() => {
  CLIQUES = [];
  TECLAS = [];
});

/** Evento de teclado do documento falso: só a tecla importa. */
class EventoFalso {
  readonly key: string;
  constructor(
    readonly tipo: string,
    opcoes: { key?: string; bubbles?: boolean } = {}
  ) {
    this.key = opcoes.key ?? '';
  }
}

interface Seletor {
  tag: string | null;
  atributos: [string, string | null][];
}

/** Só o que o script usa: tag, [atributo] e [atributo="valor"], em lista separada por vírgula. */
function lerSeletores(texto: string): Seletor[] {
  return texto.split(',').map((parte) => {
    const limpo = parte.trim();
    const tag = /^[a-zA-Z*]+/.exec(limpo)?.[0] ?? null;
    const atributos: [string, string | null][] = [];
    for (const achado of limpo.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
      atributos.push([achado[1], achado[2] ?? null]);
    }
    return { tag: tag === null || tag === '*' ? null : tag.toLowerCase(), atributos };
  });
}

function casa(elemento: ElementoFalso, seletor: Seletor): boolean {
  if (seletor.tag !== null && elemento.tagName.toLowerCase() !== seletor.tag) return false;
  return seletor.atributos.every(([nome, valor]) => {
    const atual = elemento.atributos[nome];
    if (atual === undefined) return false;
    return valor === null || atual === valor;
  });
}

function descrever(elemento: ElementoFalso): string {
  return `${elemento.tagName}:${elemento.texto || elemento.getAttribute('aria-label') || elemento.getAttribute('href') || ''}`;
}

/** Elemento de página falso: filhos, atributos, texto, rolagem, clique e teclas. Só o que o script usa. */
class ElementoFalso {
  readonly tagName: string;
  readonly atributos: Record<string, string>;
  readonly filhos: ElementoFalso[] = [];
  pai: ElementoFalso | null = null;
  texto: string;
  overflowY = 'visible';
  clientHeight = 0;
  scrollHeight = 0;
  /** Elemento escondido não tem caixa na tela. */
  visivel = true;
  /** Clique: o link pode abrir um diálogo, o botão pode fechá-lo. */
  aoClicar: (() => void) | null = null;
  /** Tecla recebida (Escape, por exemplo). Chega por bolha: do próprio elemento até a raiz. */
  aoTecla: ((tecla: string) => void) | null = null;
  /** Rolagem: o Instagram carrega mais pessoas quando a lista desce. */
  aoRolar: ((elemento: ElementoFalso) => void) | null = null;
  private rolagem = 0;

  constructor(tag: string, atributos: Record<string, string> = {}, texto = '', filhos: ElementoFalso[] = []) {
    this.tagName = tag.toUpperCase();
    this.atributos = atributos;
    this.texto = texto;
    this.adicionar(...filhos);
  }

  get children(): ElementoFalso[] {
    return this.filhos;
  }

  get parentElement(): ElementoFalso | null {
    return this.pai;
  }

  /** Ligado à página: sobe pelos pais e chega ao corpo. Removido (sem pai) não está ligado. */
  get isConnected(): boolean {
    let atual: ElementoFalso = this;
    while (atual.pai !== null) atual = atual.pai;
    return atual.tagName === 'BODY';
  }

  get textContent(): string {
    return [this.texto, ...this.filhos.map((filho) => filho.textContent)].join(' ').trim();
  }

  get scrollTop(): number {
    return this.rolagem;
  }

  set scrollTop(valor: number) {
    this.rolagem = valor;
    this.aoRolar?.(this);
  }

  adicionar(...novos: ElementoFalso[]): this {
    for (const filho of novos) {
      filho.remover();
      filho.pai = this;
      this.filhos.push(filho);
    }
    return this;
  }

  remover(): void {
    if (this.pai !== null) {
      const indice = this.pai.filhos.indexOf(this);
      if (indice >= 0) this.pai.filhos.splice(indice, 1);
    }
    this.pai = null;
  }

  getAttribute(nome: string): string | null {
    return this.atributos[nome] ?? null;
  }

  getClientRects(): unknown[] {
    return this.visivel ? [{}] : [];
  }

  matches(seletor: string): boolean {
    return lerSeletores(seletor).some((s) => casa(this, s));
  }

  closest(seletor: string): ElementoFalso | null {
    const seletores = lerSeletores(seletor);
    for (let atual: ElementoFalso | null = this; atual !== null; atual = atual.pai) {
      if (seletores.some((s) => casa(atual, s))) return atual;
    }
    return null;
  }

  querySelectorAll(seletor: string): ElementoFalso[] {
    const seletores = lerSeletores(seletor);
    const achados: ElementoFalso[] = [];
    const percorrer = (elemento: ElementoFalso): void => {
      for (const filho of elemento.filhos) {
        if (seletores.some((s) => casa(filho, s))) achados.push(filho);
        percorrer(filho);
      }
    };
    percorrer(this);
    return achados;
  }

  querySelector(seletor: string): ElementoFalso | null {
    return this.querySelectorAll(seletor)[0] ?? null;
  }

  click(): void {
    CLIQUES.push(descrever(this));
    this.aoClicar?.();
  }

  dispatchEvent(evento: EventoFalso): boolean {
    TECLAS.push(evento.key);
    for (let atual: ElementoFalso | null = this; atual !== null; atual = atual.pai) atual.aoTecla?.(evento.key);
    return true;
  }
}

interface PaginaFalsa {
  corpo: ElementoFalso;
  documento: {
    querySelectorAll(seletor: string): ElementoFalso[];
    querySelector(seletor: string): ElementoFalso | null;
    dispatchEvent(evento: EventoFalso): boolean;
  };
  janela: { getComputedStyle(elemento: ElementoFalso): { overflowY: string } };
}

function novaPagina(): PaginaFalsa {
  const corpo = new ElementoFalso('body');
  return {
    corpo,
    documento: {
      querySelectorAll: (seletor) => corpo.querySelectorAll(seletor),
      querySelector: (seletor) => corpo.querySelector(seletor),
      dispatchEvent: (evento) => corpo.dispatchEvent(evento)
    },
    janela: { getComputedStyle: (elemento) => ({ overflowY: elemento.overflowY }) }
  };
}

/** Roda o script montado contra a página falsa, como a página faria. A janela guarda o estado entre as chamadas. */
async function rodar(pagina: PaginaFalsa, acao: AcaoDaLeitura): Promise<Record<string, unknown>> {
  const funcao = new Function(
    'window',
    'document',
    'KeyboardEvent',
    'setTimeout',
    `return ${montarScriptDaLeitura(acao)};`
  ) as (...argumentos: unknown[]) => Promise<Record<string, unknown>>;
  return funcao(pagina.janela, pagina.documento, EventoFalso, setTimeout);
}

/** Ações com esperas zeradas, para o teste não esperar o Instagram. */
const abrirSeguidores = (): AcaoDaLeitura => ({
  tipo: 'abrir',
  lista: 'seguidores',
  usuario: 'exemplo',
  prazoLinkMs: 0,
  prazoDialogoMs: 0
});
const RODADA: AcaoDaLeitura = { tipo: 'rodada', esperaMinMs: 0, esperaMaxMs: 0 };
const FECHAR: AcaoDaLeitura = { tipo: 'fechar' };

function usuariosDe(resultado: Record<string, unknown>): string[] {
  return (resultado.pessoas as { usuario: string }[]).map((pessoa) => pessoa.usuario);
}

/** Link da lista na página do perfil. O clique abre o diálogo dada, como o Instagram faz sem trocar de página. */
function acrescentarLink(pagina: PaginaFalsa, href: string, texto: string, dialogo: ElementoFalso | null): ElementoFalso {
  const link = new ElementoFalso('a', { href }, texto);
  if (dialogo !== null) link.aoClicar = () => pagina.corpo.adicionar(dialogo);
  pagina.corpo.adicionar(link);
  return link;
}

/** Linha de uma pessoa no diálogo: link do perfil, nome ao lado, foto (se houver), selo (se houver) e o botão Seguir. */
function linhaDePessoa(
  usuario: string,
  nome: string,
  extras: { foto?: string; verificado?: boolean } = {}
): ElementoFalso {
  const bloco = new ElementoFalso('div', {}, '', [
    new ElementoFalso('a', { href: `/${usuario}/` }, usuario),
    new ElementoFalso('span', {}, nome)
  ]);
  const filhos: ElementoFalso[] = [bloco];
  if (extras.foto !== undefined) filhos.push(new ElementoFalso('img', { src: extras.foto }));
  if (extras.verificado) filhos.push(new ElementoFalso('svg', { 'aria-label': 'Verificado' }));
  filhos.push(new ElementoFalso('button', {}, 'Seguir'));
  return new ElementoFalso('div', {}, '', filhos);
}

interface OpcoesDialogo {
  alturaVisivel?: number;
  alturaTotal?: number;
  aoRolar?: (lista: ElementoFalso) => void;
  texto?: string;
  botoes?: ElementoFalso[];
}

/** Diálogo com o contêiner que rola (a lista). Devolve o diálogo e a lista. */
function montarDialogo(
  linhas: ElementoFalso[],
  opcoes: OpcoesDialogo = {}
): { dialogo: ElementoFalso; lista: ElementoFalso } {
  const lista = new ElementoFalso('div', {}, '', linhas);
  lista.overflowY = 'auto';
  lista.clientHeight = opcoes.alturaVisivel ?? 200;
  lista.scrollHeight = opcoes.alturaTotal ?? 200;
  lista.aoRolar = opcoes.aoRolar ?? null;
  const filhos: ElementoFalso[] = [lista, ...(opcoes.botoes ?? [])];
  // O aviso fica numa folha de texto, como na página real (o texto de um bloco de lista não é aviso).
  if (opcoes.texto !== undefined) filhos.push(new ElementoFalso('span', {}, opcoes.texto));
  const dialogo = new ElementoFalso('div', { role: 'dialog' }, '', filhos);
  return { dialogo, lista };
}

/** Página com o link da lista seguidores já ligado ao diálogo dado. Devolve o diálogo. */
function paginaComSeguidores(dialogo: ElementoFalso): PaginaFalsa {
  const pagina = novaPagina();
  acrescentarLink(pagina, '/exemplo/followers/', 'Seguidores', dialogo);
  return pagina;
}

describe('abrir a lista', () => {
  it('clica só no link da lista da própria conta, nunca em outro link', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')]);
    const seguindo = montarDialogo([linhaDePessoa('bruno', 'Bruno')]);
    const pagina = novaPagina();
    acrescentarLink(pagina, '/exemplo/followers/', 'Seguidores', seguidores.dialogo);
    acrescentarLink(pagina, '/exemplo/following/', 'Seguindo', seguindo.dialogo);
    acrescentarLink(pagina, '/outra/followers/', 'Outra conta', seguidores.dialogo);
    acrescentarLink(pagina, 'https://evil.com/exemplo/followers/', 'Fora', seguidores.dialogo);

    const resultado = await rodar(pagina, abrirSeguidores());

    assert.equal(resultado.aviso, null);
    assert.deepEqual(CLIQUES, ['A:Seguidores']);
  });

  it('aceita o link absoluto do Instagram para a lista da própria conta', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')]);
    const pagina = novaPagina();
    acrescentarLink(pagina, 'https://www.instagram.com/exemplo/followers/', 'Seguidores', seguidores.dialogo);

    const resultado = await rodar(pagina, abrirSeguidores());

    assert.equal(resultado.aviso, null);
    assert.deepEqual(CLIQUES, ['A:Seguidores']);
  });

  it('nunca clica em Seguir nem em "Carregar mais" fora do diálogo', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    pagina.corpo.adicionar(new ElementoFalso('button', {}, 'Seguir'), new ElementoFalso('button', {}, 'Carregar mais'));

    await rodar(pagina, abrirSeguidores());

    assert.deepEqual(CLIQUES, ['A:Seguidores']);
  });

  it('sem o link da lista, avisa sem-lista e não clica em nada', async () => {
    const pagina = novaPagina();
    pagina.corpo.adicionar(new ElementoFalso('button', {}, 'Seguir'));

    const resultado = await rodar(pagina, abrirSeguidores());

    assert.equal(resultado.aviso, 'sem-lista');
    assert.deepEqual(CLIQUES, []);
  });

  it('o link que não abre diálogo nenhum avisa sem-lista', async () => {
    const pagina = novaPagina();
    acrescentarLink(pagina, '/exemplo/followers/', 'Seguidores', null);

    const resultado = await rodar(pagina, abrirSeguidores());

    assert.equal(resultado.aviso, 'sem-lista');
  });

  it('fecha o diálogo que já estava aberto antes de abrir a lista pedida', async () => {
    const antigo = new ElementoFalso('div', { role: 'dialog' }, 'Notificações', [new ElementoFalso('span', {}, 'Avisos')]);
    antigo.aoTecla = (tecla) => {
      if (tecla === 'Escape') antigo.remover();
    };
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    pagina.corpo.adicionar(antigo);

    const resultado = await rodar(pagina, abrirSeguidores());
    const leitura = await rodar(pagina, RODADA);

    assert.equal(resultado.aviso, null);
    assert.equal(antigo.pai, null, 'o diálogo antigo saiu da página');
    assert.deepEqual(usuariosDe(leitura), ['ana']);
  });

  for (const texto of ['Não foi possível carregar a lista', 'Por favor, ESPERAR um pouco', 'Tente novamente mais tarde']) {
    it(`texto de carregamento "${texto}" devolve carregamento, sem trecho de limite, e a rodada não lê nada`, async () => {
      const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { texto });
      const pagina = paginaComSeguidores(seguidores.dialogo);

      const resultado = await rodar(pagina, abrirSeguidores());
      const depois = await rodar(pagina, RODADA);

      assert.equal(resultado.aviso, 'carregamento', 'falha genérica do Instagram não é espera da conta');
      assert.equal(resultado.trecho, null);
      assert.equal(depois.aviso, 'carregamento', 'o diálogo ainda mostra o aviso');
      assert.deepEqual(usuariosDe(depois), []);
    });
  }

  for (const [texto, trecho] of [
    ['Please wait a few minutes before you try again.', 'wait a few minutes'],
    ['Aguarde alguns minutos antes de tentar de novo.', 'aguarde alguns minutos']
  ] as const) {
    it(`aviso de limite "${texto}" pausa: devolve espera com o trecho "${trecho}", e a rodada não lê nada`, async () => {
      const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { texto });
      const pagina = paginaComSeguidores(seguidores.dialogo);

      const resultado = await rodar(pagina, abrirSeguidores());
      const depois = await rodar(pagina, RODADA);

      assert.equal(resultado.aviso, 'espera');
      assert.equal(resultado.trecho, trecho);
      assert.equal(depois.aviso, 'espera', 'o diálogo ainda mostra o aviso');
      assert.deepEqual(usuariosDe(depois), []);
    });
  }

  it('aviso ao abrir: o fechamento tira da página o diálogo de aviso', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { texto: 'Tente novamente mais tarde' });
    seguidores.dialogo.aoTecla = (tecla) => {
      if (tecla === 'Escape') seguidores.dialogo.remover();
    };
    const pagina = paginaComSeguidores(seguidores.dialogo);

    const resultado = await rodar(pagina, abrirSeguidores());
    await rodar(pagina, FECHAR);

    assert.equal(resultado.aviso, 'carregamento');
    assert.equal(seguidores.dialogo.pai, null, 'o diálogo de aviso não ficou aberto na conta');
  });

  it('@usuário ou nome com a palavra "esperar" não é aviso: só o texto fora dos links conta', async () => {
    const seguidores = montarDialogo([linhaDePessoa('esperar_depois', 'Ana')], { texto: 'Seguidores' });
    const pagina = paginaComSeguidores(seguidores.dialogo);

    const resultado = await rodar(pagina, abrirSeguidores());
    const leitura = await rodar(pagina, RODADA);

    assert.equal(resultado.aviso, null);
    assert.deepEqual(usuariosDe(leitura), ['esperar_depois']);
  });

  it('nome com a palavra "esperar" ao lado do link (fora do link) não é aviso e não trava a leitura', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Quero esperar a vez')]);
    const pagina = paginaComSeguidores(seguidores.dialogo);

    const resultado = await rodar(pagina, abrirSeguidores());
    const leitura = await rodar(pagina, RODADA);

    assert.equal(resultado.aviso, null);
    assert.equal(leitura.aviso, null);
    assert.deepEqual(usuariosDe(leitura), ['ana']);
  });

  it('aviso que aparece junto com pessoa nova não para a leitura; numa rodada sem pessoa nova, para', async () => {
    const chegando = [linhaDePessoa('carla', 'Carla')];
    let rolagens = 0;
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], {
      alturaVisivel: 200,
      alturaTotal: 400,
      aoRolar: (lista) => {
        rolagens += 1;
        if (chegando.length > 0) lista.adicionar(...chegando.splice(0));
        if (rolagens === 1 && lista.pai !== null) {
          lista.pai.adicionar(new ElementoFalso('span', {}, 'Tente novamente mais tarde'));
        }
      }
    });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const comPessoaNova = await rodar(pagina, RODADA);
    const semPessoaNova = await rodar(pagina, RODADA);

    assert.equal(comPessoaNova.aviso, null, 'a rodada trouxe pessoa nova: o aviso não é procurado');
    assert.deepEqual(usuariosDe(comPessoaNova), ['ana', 'carla']);
    assert.equal(semPessoaNova.aviso, 'carregamento');
    assert.deepEqual(usuariosDe(semPessoaNova), []);
  });

  it('texto comum do diálogo não é aviso', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { texto: 'Seguidores Pesquisar' });
    const pagina = paginaComSeguidores(seguidores.dialogo);

    const resultado = await rodar(pagina, abrirSeguidores());

    assert.equal(resultado.aviso, null);
  });
});

describe('rodada: pessoas, rolagem e fim', () => {
  it('devolve cada pessoa com @, nome, foto e selo de verificado', async () => {
    const seguidores = montarDialogo([
      linhaDePessoa('ana.souza', 'Ana Souza', { foto: 'https://cdn.exemplo.test/ana.jpg', verificado: true }),
      linhaDePessoa('bruno', 'Bruno Lima')
    ]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const leitura = await rodar(pagina, RODADA);

    assert.deepEqual(leitura.pessoas, [
      { usuario: 'ana.souza', nome: 'Ana Souza', foto: 'https://cdn.exemplo.test/ana.jpg', verificado: true },
      { usuario: 'bruno', nome: 'Bruno Lima', foto: null, verificado: false }
    ]);
    assert.equal(leitura.total, 2);
    assert.equal(leitura.fim, false);
    assert.equal(leitura.aviso, null);
  });

  it('filtra links que não são perfil e aceita o link absoluto do Instagram', async () => {
    const seguidores = montarDialogo([
      linhaDePessoa('ana', 'Ana'),
      new ElementoFalso('div', {}, '', [new ElementoFalso('a', { href: '/explore/' }, 'Explorar')]),
      new ElementoFalso('div', {}, '', [new ElementoFalso('a', { href: '/exemplo/followers/' }, 'exemplo')]),
      new ElementoFalso('div', {}, '', [new ElementoFalso('a', { href: 'https://evil.com/fulano/' }, 'fulano')]),
      new ElementoFalso('div', {}, '', [new ElementoFalso('a', { href: 'https://www.instagram.com/carla/' }, 'Carla')])
    ]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const leitura = await rodar(pagina, RODADA);

    assert.deepEqual(usuariosDe(leitura), ['ana', 'carla']);
  });

  it('ignora as contas do bloco "Sugestões para você" no fim da lista', async () => {
    const seguidores = montarDialogo([
      linhaDePessoa('ana', 'Ana'),
      linhaDePessoa('bruno', 'Bruno'),
      new ElementoFalso('div', {}, '', [new ElementoFalso('span', {}, 'Sugestões para você')]),
      linhaDePessoa('sugerido1', 'Sugerido Um'),
      linhaDePessoa('sugerido2', 'Sugerido Dois')
    ]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const leitura = await rodar(pagina, RODADA);

    assert.deepEqual(usuariosDe(leitura), ['ana', 'bruno']);
  });

  it('não conta a mesma pessoa duas vezes, mesmo com @ em outra caixa ou em outra linha', async () => {
    const seguidores = montarDialogo([
      linhaDePessoa('ana', 'Ana'),
      linhaDePessoa('Ana', 'Ana'),
      linhaDePessoa('bruno', 'Bruno')
    ]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const leitura = await rodar(pagina, RODADA);

    assert.deepEqual(usuariosDe(leitura), ['ana', 'bruno']);
    assert.equal(leitura.total, 2);
  });

  it('rola até o fim do contêiner, espera e devolve só as pessoas que chegaram', async () => {
    const chegando = [linhaDePessoa('carla', 'Carla'), linhaDePessoa('dani', 'Dani')];
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana'), linhaDePessoa('bruno', 'Bruno')], {
      alturaVisivel: 200,
      alturaTotal: 400,
      aoRolar: (lista) => {
        if (chegando.length > 0) lista.adicionar(...chegando.splice(0));
        lista.scrollHeight += 200;
      }
    });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const primeira = await rodar(pagina, RODADA);
    const segunda = await rodar(pagina, RODADA);

    assert.deepEqual(usuariosDe(primeira), ['ana', 'bruno', 'carla', 'dani']);
    assert.equal(primeira.total, 4);
    assert.deepEqual(usuariosDe(segunda), [], 'rodada sem chegada não repete ninguém');
    assert.equal(segunda.total, 4);
    assert.ok(seguidores.lista.scrollTop > 0, 'a lista foi rolada');
  });

  it('rola o contêiner que tem rolagem vertical, não o cabeçalho do diálogo', async () => {
    const cabecalho = new ElementoFalso('div', {}, 'Seguidores');
    cabecalho.scrollHeight = 500;
    cabecalho.clientHeight = 100;
    const lista = new ElementoFalso('div', {}, '', [linhaDePessoa('ana', 'Ana')]);
    lista.overflowY = 'auto';
    lista.scrollHeight = 400;
    lista.clientHeight = 200;
    const dialogo = new ElementoFalso('div', { role: 'dialog' }, '', [cabecalho, lista]);
    const pagina = paginaComSeguidores(dialogo);
    await rodar(pagina, abrirSeguidores());

    await rodar(pagina, RODADA);

    assert.ok(lista.scrollTop > 0, 'a lista rolou');
    assert.equal(cabecalho.scrollTop, 0, 'o cabeçalho sem rolagem vertical não foi rolado');
  });

  it('lista completa: fim só depois de 8 rodadas seguidas sem pessoa nova e com a altura parada', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana'), linhaDePessoa('bruno', 'Bruno')]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const primeira = await rodar(pagina, RODADA);
    assert.deepEqual(usuariosDe(primeira), ['ana', 'bruno']);
    const fins: unknown[] = [];
    for (let i = 0; i < 8; i += 1) fins.push((await rodar(pagina, RODADA)).fim);

    assert.deepEqual(fins, [false, false, false, false, false, false, false, true], 'só a oitava rodada vazia fecha a lista');
  });

  it('botão "Carregar mais" pendente no diálogo: nenhuma rodada conta para o fim', async () => {
    const carregarMais = new ElementoFalso('button', {}, 'Carregar mais');
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { botoes: [carregarMais] });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const pendentes: unknown[] = [];
    for (let i = 0; i < 10; i += 1) pendentes.push((await rodar(pagina, RODADA)).fim);
    assert.deepEqual(pendentes, Array(10).fill(false), 'com o botão pendente, a lista não acabou');

    carregarMais.remover();
    const depois: unknown[] = [];
    for (let i = 0; i < 8; i += 1) depois.push((await rodar(pagina, RODADA)).fim);
    assert.deepEqual(depois, [false, false, false, false, false, false, false, true], 'sem o botão, oito rodadas vazias acabam a lista');
  });

  it('altura que cresce sem pessoa nova não é fim', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], {
      alturaVisivel: 200,
      alturaTotal: 400,
      aoRolar: (lista) => {
        lista.scrollHeight += 100;
      }
    });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const fins: unknown[] = [];
    for (let i = 0; i < 4; i += 1) fins.push((await rodar(pagina, RODADA)).fim);

    assert.deepEqual(fins, [false, false, false, false]);
  });

  it('aviso que aparece numa rodada sem pessoa nova: para, e o que já foi lido fica', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { alturaVisivel: 200, alturaTotal: 400 });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());
    const primeira = await rodar(pagina, RODADA);

    seguidores.dialogo.adicionar(new ElementoFalso('span', {}, 'Tente novamente mais tarde'));
    const leitura = await rodar(pagina, RODADA);

    assert.deepEqual(usuariosDe(primeira), ['ana']);
    assert.equal(leitura.aviso, 'carregamento');
    assert.deepEqual(usuariosDe(leitura), []);
  });

  it('diálogo fechado no meio da leitura avisa fechou', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], {
      alturaVisivel: 200,
      alturaTotal: 400,
      aoRolar: (lista) => {
        if (lista.pai !== null) lista.pai.remover();
      }
    });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    const leitura = await rodar(pagina, RODADA);

    assert.equal(leitura.aviso, 'fechou');
    assert.deepEqual(usuariosDe(leitura), ['ana']);
  });

  it('sem leitura aberta, a rodada devolve falha e não clica em nada', async () => {
    const pagina = novaPagina();

    const leitura = await rodar(pagina, RODADA);

    assert.equal(leitura.aviso, 'falha');
    assert.deepEqual(CLIQUES, []);
  });
});

describe('regra de clique: nunca Seguir nem outra ação de perfil', () => {
  it('botões de ação do diálogo nunca são clicados; só "Carregar mais" é clicado', async () => {
    const botoes = [
      new ElementoFalso('button', {}, 'Seguir'),
      new ElementoFalso('button', {}, 'Seguindo'),
      new ElementoFalso('button', {}, 'Remover'),
      new ElementoFalso('button', {}, 'Deixar de seguir'),
      new ElementoFalso('button', {}, 'Restringir'),
      new ElementoFalso('button', {}, 'Bloquear'),
      new ElementoFalso('div', { role: 'button' }, 'Seguir'),
      new ElementoFalso('button', {}, 'Carregar mais')
    ];
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { botoes });
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    await rodar(pagina, RODADA);

    assert.deepEqual([...new Set(CLIQUES)], ['A:Seguidores', 'BUTTON:Carregar mais']);
  });

  it('fechar: com Escape que fecha o diálogo, nenhum botão é clicado', async () => {
    const botoes = [new ElementoFalso('button', {}, 'Seguir'), new ElementoFalso('button', { 'aria-label': 'Fechar' })];
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { botoes });
    seguidores.dialogo.aoTecla = (tecla) => {
      if (tecla === 'Escape') seguidores.dialogo.remover();
    };
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    await rodar(pagina, FECHAR);

    assert.equal(seguidores.dialogo.pai, null, 'o diálogo saiu da página');
    assert.deepEqual(CLIQUES, ['A:Seguidores'], 'só o link da lista foi clicado');
    assert.ok(TECLAS.includes('Escape'));
  });

  it('fechar: se Escape não fecha, clica só no botão Fechar', async () => {
    const fechar = new ElementoFalso('button', { 'aria-label': 'Fechar' });
    const botoes = [new ElementoFalso('button', {}, 'Seguir'), fechar];
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { botoes });
    fechar.aoClicar = () => seguidores.dialogo.remover();
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    await rodar(pagina, FECHAR);

    assert.equal(seguidores.dialogo.pai, null, 'o botão Fechar fechou o diálogo');
    assert.deepEqual(CLIQUES.filter((clique) => clique !== 'A:Seguidores'), ['BUTTON:Fechar']);
  });

  it('fechar: o rótulo Fechar pode estar no ícone dentro do botão', async () => {
    const fechar = new ElementoFalso('div', { role: 'button' }, '', [new ElementoFalso('svg', { 'aria-label': 'Fechar' })]);
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')], { botoes: [fechar] });
    fechar.aoClicar = () => seguidores.dialogo.remover();
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());

    await rodar(pagina, FECHAR);

    assert.equal(seguidores.dialogo.pai, null, 'o ícone Fechar dentro do botão fechou o diálogo');
    assert.deepEqual(CLIQUES.filter((clique) => clique !== 'A:Seguidores'), ['DIV:']);
  });

  it('fechar sem diálogo aberto não clica em nada', async () => {
    const pagina = novaPagina();
    pagina.corpo.adicionar(new ElementoFalso('button', { 'aria-label': 'Fechar' }));

    const resultado = await rodar(pagina, FECHAR);

    assert.equal(resultado.aviso, null);
    assert.deepEqual(CLIQUES, []);
  });
});

describe('fechar a leitura', () => {
  it('depois de fechar, a rodada não lê mais nada sem abrir a lista de novo', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')]);
    const pagina = paginaComSeguidores(seguidores.dialogo);
    await rodar(pagina, abrirSeguidores());
    await rodar(pagina, FECHAR);

    const depois = await rodar(pagina, RODADA);

    assert.equal(depois.aviso, 'falha');
    assert.deepEqual(usuariosDe(depois), []);
  });
});

describe('texto do link da lista no perfil', () => {
  it('devolve o texto do link da própria conta e não clica em nada', async () => {
    const seguidores = montarDialogo([linhaDePessoa('ana', 'Ana')]);
    const pagina = novaPagina();
    acrescentarLink(pagina, '/exemplo/followers/', '1.234 seguidores', seguidores.dialogo);

    const resultado = await rodar(pagina, { tipo: 'texto-do-link', lista: 'seguidores', usuario: 'exemplo' });

    assert.equal(resultado.texto, '1.234 seguidores');
    assert.deepEqual(CLIQUES, []);
  });

  it('sem o link da lista na página, devolve nulo', async () => {
    const pagina = novaPagina();

    const resultado = await rodar(pagina, { tipo: 'texto-do-link', lista: 'seguidores', usuario: 'exemplo' });

    assert.equal(resultado.texto, null);
  });
});
