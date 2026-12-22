import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ehAcaoDeComentario,
  ehBotaoDeAcaoDaNotificacao,
  ehBotaoVerMais,
  ehElementoInterativo,
  encontrarLinkDaNotificacao,
  encontrarLinkParaMenuContexto,
  estaNoPainelDeNotificacoes,
  extrairUsuarioDeNotificacaoSeguidor,
} from '../../src/insta/pagina/notificacoes-regras';

/** Mock simples de elemento DOM para testar as regras de interação do Instagram. */
class ElementoFalso {
  tagName: string;
  textContent: string | null;
  href?: string;
  parentElement: ElementoFalso | null = null;
  children: ElementoFalso[] = [];
  atributos: Record<string, string> = {};

  constructor(tag: string, texto: string | null = '', atributos: Record<string, string> = {}) {
    this.tagName = tag.toUpperCase();
    this.textContent = texto;
    this.atributos = { ...atributos };
    if (this.tagName === 'A' && atributos.href) {
      this.href = atributos.href;
    }
  }

  getAttribute(nome: string): string | null {
    return this.atributos[nome] ?? null;
  }

  setAttribute(nome: string, valor: string): void {
    this.atributos[nome] = valor;
    if (this.tagName === 'A' && nome === 'href') {
      this.href = valor;
    }
  }

  appendChild<T extends ElementoFalso>(filho: T): T {
    filho.parentElement = this;
    this.children.push(filho);
    return filho;
  }

  closest(seletor: string): ElementoFalso | null {
    let atual: ElementoFalso | null = this;
    while (atual) {
      if (atual.corresponde(seletor)) return atual;
      atual = atual.parentElement;
    }
    return null;
  }

  querySelector(seletor: string): ElementoFalso | null {
    for (const filho of this.children) {
      if (filho.corresponde(seletor)) return filho;
      const achado = filho.querySelector(seletor);
      if (achado) return achado;
    }
    return null;
  }

  corresponde(seletor: string): boolean {
    const seletores = seletor.split(',').map((s) => s.trim().toLowerCase());
    const tag = this.tagName.toLowerCase();

    for (const sel of seletores) {
      if (sel === tag) return true;
      if (sel === 'article' && tag === 'article') return true;
      if (sel === '[role="dialog"]' && this.getAttribute('role') === 'dialog') return true;
      if (sel === '[role="region"]' && this.getAttribute('role') === 'region') return true;
      if (sel === '[data-testid="post-container"]' && this.getAttribute('data-testid') === 'post-container') return true;
      if (sel === 'a' && tag === 'a') return true;
      if (sel === 'button' && tag === 'button') return true;
      if (sel === 'input' && tag === 'input') return true;
      if (sel === 'textarea' && tag === 'textarea') return true;
      if (sel === 'select' && tag === 'select') return true;
      if (sel === 'form' && tag === 'form') return true;
      if (sel === '[contenteditable="true"]' && this.getAttribute('contenteditable') === 'true') return true;
      if (sel === '[role="button"]' && this.getAttribute('role') === 'button') return true;
      if (sel === '[role="menuitem"]' && this.getAttribute('role') === 'menuitem') return true;
      if (sel === '[role="tab"]' && this.getAttribute('role') === 'tab') return true;
      if (sel === '[role="switch"]' && this.getAttribute('role') === 'switch') return true;
      if (sel === '[role="textbox"]' && this.getAttribute('role') === 'textbox') return true;
      if (sel.startsWith('a[href*="') && tag === 'a') {
        const trecho = sel.slice(9, -2);
        if (this.href && this.href.includes(trecho)) return true;
      }
      if (sel === 'a[href]' && tag === 'a' && Boolean(this.href)) return true;
    }
    return false;
  }
}

describe('regras de interação do Instagram (legenda, posts, comentários e notificações)', () => {
  describe('estaNoPainelDeNotificacoes', () => {
    it('retorna false para elementos dentro de posts (<article>)', () => {
      const artigo = new ElementoFalso('article');
      const botaoComentarios = new ElementoFalso('span', 'Ver todos os 25 comentários');
      artigo.appendChild(botaoComentarios);

      assert.equal(estaNoPainelDeNotificacoes(botaoComentarios), false);
    });

    it('retorna false para elementos dentro do diálogo/modal de comentários ([role="dialog"])', () => {
      const modal = new ElementoFalso('div', '', { role: 'dialog' });
      const verMais = new ElementoFalso('span', 'Ver mais comentários');
      const responder = new ElementoFalso('span', 'Responder');
      modal.appendChild(verMais);
      modal.appendChild(responder);

      assert.equal(estaNoPainelDeNotificacoes(verMais), false);
      assert.equal(estaNoPainelDeNotificacoes(responder), false);
    });

    it('retorna true para elementos dentro da gaveta lateral de notificações', () => {
      const gaveta = new ElementoFalso('div', '', { 'aria-label': 'Notificações' });
      const item = new ElementoFalso('div');
      const texto = new ElementoFalso('span', 'maria comentou: Adorei!');
      item.appendChild(texto);
      gaveta.appendChild(item);

      assert.equal(estaNoPainelDeNotificacoes(texto), true);
    });

    it('com a gaveta aberta, clique em outra parte da página não conta como gaveta', () => {
      const raiz = new ElementoFalso('div');
      const gaveta = raiz.appendChild(new ElementoFalso('div'));
      gaveta.appendChild(new ElementoFalso('h2', 'Notificações'));
      const itemDaGaveta = gaveta.appendChild(new ElementoFalso('div')).appendChild(new ElementoFalso('span', 'ana curtiu sua foto'));
      const conteudo = raiz.appendChild(new ElementoFalso('main'));
      const sugestao = conteudo.appendChild(new ElementoFalso('div')).appendChild(new ElementoFalso('span', 'Sugestões para você'));

      assert.equal(estaNoPainelDeNotificacoes(itemDaGaveta), true, 'item da gaveta continua valendo');
      assert.equal(estaNoPainelDeNotificacoes(sugestao), false, 'conteúdo principal nunca é gaveta');
    });

    it('título "Notificações" lá no fundo de um ancestral grande não vale', () => {
      const pagina = new ElementoFalso('div');
      const coluna = pagina.appendChild(new ElementoFalso('div'));
      const bloco = coluna.appendChild(new ElementoFalso('div'));
      bloco.appendChild(new ElementoFalso('div')).appendChild(new ElementoFalso('div')).appendChild(new ElementoFalso('h2', 'Notificações'));
      const texto = pagina.appendChild(new ElementoFalso('div')).appendChild(new ElementoFalso('span', 'texto qualquer'));

      assert.equal(estaNoPainelDeNotificacoes(texto), false);
    });
  });

  describe('ehAcaoDeComentario', () => {
    it('identifica todas as variações de "ver comentários"', () => {
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'Ver todos os 25 comentários')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'Ver todos os comentários')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'Ver mais comentários')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'View all 10 comments')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'View more comments')), true);
    });

    it('identifica botões de responder e ver respostas', () => {
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'Responder')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'reply')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('button', 'Ver respostas (3)')), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('span', 'view replies')), true);
    });

    it('identifica pelo aria-label do ícone de comentário', () => {
      assert.equal(ehAcaoDeComentario(new ElementoFalso('svg', '', { 'aria-label': 'Comentar' })), true);
      assert.equal(ehAcaoDeComentario(new ElementoFalso('svg', '', { 'aria-label': 'Comment' })), true);
    });
  });

  describe('ehBotaoVerMais', () => {
    it('identifica texto "mais", "... mais", "...mais", "ver mais" e "ler mais"', () => {
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', 'mais')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', '... mais')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', '...mais')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', 'ver mais')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', 'ler mais')), true);
    });

    it('identifica em inglês "more", "... more", "...more", "see more" e "read more"', () => {
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', 'more')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', '... more')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', '...more')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', 'see more')), true);
      assert.equal(ehBotaoVerMais(new ElementoFalso('span', 'read more')), true);
    });
  });

  describe('encontrarLinkDaNotificacao', () => {
    it('retorna null para qualquer clique no feed ou post (deixa o React nativo agir)', () => {
      const artigo = new ElementoFalso('article');
      const verComentarios = new ElementoFalso('span', 'Ver todos os 25 comentários');
      artigo.appendChild(verComentarios);

      assert.equal(encontrarLinkDaNotificacao(verComentarios), null);
    });

    it('retorna null para qualquer clique no modal de comentários (deixa o React nativo agir)', () => {
      const modal = new ElementoFalso('div', '', { role: 'dialog' });
      const verMais = new ElementoFalso('span', 'Ver mais comentários');
      modal.appendChild(verMais);

      assert.equal(encontrarLinkDaNotificacao(verMais), null);
    });

    it('na gaveta de notificações: encontra o link do post ao clicar no texto da notificação', () => {
      const gaveta = new ElementoFalso('div', '', { 'aria-label': 'Notificações' });
      const linha = new ElementoFalso('div');
      gaveta.appendChild(linha);

      const avatar = new ElementoFalso('a', 'amigo', { href: 'https://www.instagram.com/amigo/' });
      const texto = new ElementoFalso('span', 'amigo comentou na sua foto: Parabéns!');
      const thumbnail = new ElementoFalso('a', 'thumb', { href: 'https://www.instagram.com/p/DF111222/' });

      linha.appendChild(avatar);
      linha.appendChild(texto);
      linha.appendChild(thumbnail);

      const resultado = encontrarLinkDaNotificacao(texto);
      assert.ok(resultado);
      assert.equal(resultado?.href, 'https://www.instagram.com/p/DF111222/');
    });

    it('na gaveta de notificações: se for notificação de novo seguidor, encontra o perfil do seguidor', () => {
      const gaveta = new ElementoFalso('div', '', { 'aria-label': 'Notificações' });
      const linha = new ElementoFalso('div');
      gaveta.appendChild(linha);

      const avatar = new ElementoFalso('a', 'novo_seguidor', { href: 'https://www.instagram.com/novo_seguidor/' });
      const texto = new ElementoFalso('span', 'novo_seguidor começou a seguir você.');
      const botaoSeguir = new ElementoFalso('button', 'Seguir de volta');

      linha.appendChild(avatar);
      linha.appendChild(texto);
      linha.appendChild(botaoSeguir);

      const resultado = encontrarLinkDaNotificacao(texto);
      assert.ok(resultado);
      assert.equal(resultado?.href, 'https://www.instagram.com/novo_seguidor/');

      // Clicar no botão 'Seguir de volta' não intercepta (retorna null)
      assert.equal(encontrarLinkDaNotificacao(botaoSeguir), null);
    });

    it('na gaveta com role="button" na linha inteira (ex.: perfilexemplo começou a seguir você): abre o perfil e preserva Seguir de volta', () => {
      const gaveta = new ElementoFalso('div', '', { role: 'dialog', 'aria-label': 'Notificações' });
      const linha = new ElementoFalso('div', '', { role: 'button' });
      gaveta.appendChild(linha);

      const linkPerfil = new ElementoFalso('a', 'perfilexemplo', { href: 'https://www.instagram.com/perfilexemplo/' });
      const texto = new ElementoFalso('span', 'perfilexemplo começou a seguir você. 20h');
      const botaoSeguirDeVolta = new ElementoFalso('div', 'Seguir de volta', { role: 'button' });

      linha.appendChild(linkPerfil);
      linha.appendChild(texto);
      linha.appendChild(botaoSeguirDeVolta);

      // Linha inteira NÃO é tratada como botão Seguir
      assert.equal(ehBotaoDeAcaoDaNotificacao(texto), false);
      assert.equal(ehBotaoDeAcaoDaNotificacao(linkPerfil), false);
      // O botão "Seguir de volta" em si É tratado como botão de ação
      assert.equal(ehBotaoDeAcaoDaNotificacao(botaoSeguirDeVolta), true);

      // Clicar no texto ou no @ retorna o link do perfil
      assert.equal(encontrarLinkDaNotificacao(texto)?.href, 'https://www.instagram.com/perfilexemplo/');
      assert.equal(encontrarLinkDaNotificacao(linkPerfil)?.href, 'https://www.instagram.com/perfilexemplo/');
      // Clicar em "Seguir de volta" retorna null
      assert.equal(encontrarLinkDaNotificacao(botaoSeguirDeVolta), null);
    });

    it('extrai @usuario quando o Instagram renderiza linha de seguidor sem tag <a>', () => {
      const gaveta = new ElementoFalso('div', '', { 'aria-label': 'Notificações' });
      const linha = new ElementoFalso('div', 'perfilexemplo começou a seguir você. 20h', { role: 'button' });
      const span = new ElementoFalso('span', 'perfilexemplo começou a seguir você. 20h');
      gaveta.appendChild(linha);
      linha.appendChild(span);

      assert.equal(extrairUsuarioDeNotificacaoSeguidor(span), 'perfilexemplo');
    });
  });

  describe('encontrarLinkParaMenuContexto', () => {
    it('em post (<article>): encontra o link da postagem para menu de contexto', () => {
      const artigo = new ElementoFalso('article');
      const linkDoPost = new ElementoFalso('a', '1 h', { href: 'https://www.instagram.com/p/DF998877/' });
      artigo.appendChild(linkDoPost);

      const imagem = new ElementoFalso('img');
      artigo.appendChild(imagem);

      const resultado = encontrarLinkParaMenuContexto(imagem);
      assert.ok(resultado);
      assert.equal(resultado?.href, 'https://www.instagram.com/p/DF998877/');
    });

    it('em ações de comentários ("ver todos os comentários", "responder"): retorna null', () => {
      const artigo = new ElementoFalso('article');
      const verComentarios = new ElementoFalso('span', 'Ver todos os 25 comentários');
      artigo.appendChild(verComentarios);

      assert.equal(encontrarLinkParaMenuContexto(verComentarios), null);
    });
  });
});
