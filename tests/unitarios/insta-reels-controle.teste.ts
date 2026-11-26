import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { devePausarReelAoClicar, alternarPlayPausaReel } from '../../src/insta/pagina/reels-controle';

/** Mock simples de elemento DOM para testar as regras de clique no Reels. */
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

  corresponde(seletor: string): boolean {
    const seletores = seletor.split(',').map((s) => s.trim().toLowerCase());
    const tag = this.tagName.toLowerCase();

    for (const sel of seletores) {
      if (sel === tag) return true;
      if (sel === 'a' && tag === 'a') return true;
      if (sel === 'button' && tag === 'button') return true;
      if (sel === 'form' && tag === 'form') return true;
      if (sel === 'textarea' && tag === 'textarea') return true;
      if (sel === 'input' && tag === 'input') return true;
      if (sel === '[role="button"]' && this.getAttribute('role') === 'button') return true;
      if (sel === '[role="dialog"]' && this.getAttribute('role') === 'dialog') return true;
      if (sel.includes('aria-label*="coment"') && (this.getAttribute('aria-label') || '').toLowerCase().includes('coment')) return true;
      if (sel.includes('aria-label*="curtir"') && (this.getAttribute('aria-label') || '').toLowerCase().includes('curtir')) return true;
      if (sel.includes('aria-label*="som"') && (this.getAttribute('aria-label') || '').toLowerCase().includes('som')) return true;
    }
    return false;
  }
}

describe('Controles de Reels no Instagram Desktop', () => {
  const videoMock = {
    tagName: 'VIDEO',
    paused: false,
    playChamado: false,
    pauseChamado: false,
    play() {
      this.playChamado = true;
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.pauseChamado = true;
      this.paused = true;
    },
    parentElement: null,
    getBoundingClientRect() {
      return { top: 100, bottom: 700, left: 200, right: 600, width: 400, height: 600 };
    },
  } as unknown as HTMLVideoElement;

  describe('devePausarReelAoClicar', () => {
    it('clicar no meio do vídeo ou overlay deve retornar true para pausar/despausar', () => {
      const overlayDoReel = new ElementoFalso('div');
      assert.equal(devePausarReelAoClicar(overlayDoReel as unknown as HTMLElement, videoMock), true);
    });

    it('clicar no link do autor (<a href="/perfil/">) retorna false para abrir o perfil nativamente', () => {
      const linkAutor = new ElementoFalso('a', 'nome_do_autor', { href: 'https://www.instagram.com/nome_do_autor/' });
      const avatarImg = new ElementoFalso('img');
      linkAutor.appendChild(avatarImg);

      assert.equal(devePausarReelAoClicar(avatarImg as unknown as HTMLElement, videoMock), false);
      assert.equal(devePausarReelAoClicar(linkAutor as unknown as HTMLElement, videoMock), false);
    });

    it('clicar na ação de comentários (ícone, balão, contagem) retorna false para abrir os comentários', () => {
      const botaoComentarios = new ElementoFalso('button', '', { 'aria-label': 'Comentar' });
      const svgIcone = new ElementoFalso('svg');
      botaoComentarios.appendChild(svgIcone);

      assert.equal(devePausarReelAoClicar(svgIcone as unknown as HTMLElement, videoMock), false);
      assert.equal(devePausarReelAoClicar(botaoComentarios as unknown as HTMLElement, videoMock), false);
    });

    it('clicar no botão "... mais" da legenda retorna false para expandir a legenda', () => {
      const botaoMais = new ElementoFalso('span', '... mais');
      assert.equal(devePausarReelAoClicar(botaoMais as unknown as HTMLElement, videoMock), false);
    });

    it('clicar no botão Curtir ou Som retorna false para acionar a ação correspondente', () => {
      const botaoCurtir = new ElementoFalso('button', '', { 'aria-label': 'Curtir' });
      const botaoSom = new ElementoFalso('button', '', { 'aria-label': 'Ativar som' });

      assert.equal(devePausarReelAoClicar(botaoCurtir as unknown as HTMLElement, videoMock), false);
      assert.equal(devePausarReelAoClicar(botaoSom as unknown as HTMLElement, videoMock), false);
    });
  });

  describe('alternarPlayPausaReel', () => {
    it('pausa o vídeo se ele estiver tocando', () => {
      const v = {
        paused: false,
        playChamado: false,
        pauseChamado: false,
        play() {
          this.playChamado = true;
          this.paused = false;
          return Promise.resolve();
        },
        pause() {
          this.pauseChamado = true;
          this.paused = true;
        },
        parentElement: null,
      } as unknown as HTMLVideoElement;

      alternarPlayPausaReel(v);
      assert.equal(v.paused, true);
      assert.equal((v as any).pauseChamado, true);
    });

    it('dá play no vídeo se ele estiver pausado', () => {
      const v = {
        paused: true,
        playChamado: false,
        pauseChamado: false,
        play() {
          this.playChamado = true;
          this.paused = false;
          return Promise.resolve();
        },
        pause() {
          this.pauseChamado = true;
          this.paused = true;
        },
        parentElement: null,
      } as unknown as HTMLVideoElement;

      alternarPlayPausaReel(v);
      assert.equal(v.paused, false);
      assert.equal((v as any).playChamado, true);
    });
  });
});
