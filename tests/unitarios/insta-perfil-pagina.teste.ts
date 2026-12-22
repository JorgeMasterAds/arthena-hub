import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  analisarLinksDePerfil,
  contagensDaPaginaValidas,
  deveLerPerfilAgora,
  ehPaginaDoPerfilDaConta,
  fotoDePerfilAceita,
  INTERVALO_DA_FOTO_MS,
  montarScriptDoPerfilDaPagina,
  perfilDaPaginaValido,
  usuarioDoLinkDePerfil,
  usuarioValido,
} from '../../src/insta/nucleo/perfil';
import {
  definirPastaDeDados,
  montarLinhaDoPerfilDaPagina,
  registrarPerfilDaPaginaSemUsuario,
} from '../../src/insta/principal/diagnostico';

const FOTO_DO_CDN = 'https://scontent-gru2-1.cdninstagram.com/v/t51.2885-19/44884218_345707102882519.jpg';
/** Seletor da barra lateral: é o primeiro que o script consulta. */
const SELETOR_DA_BARRA = 'nav a[href], [role="navigation"] a[href]';
/** Janela de 1280 px: o terço esquerdo vai até 426,67 px. */
const JANELA = 1280;
/** 28/10/2026 10:05 em Brasília (13:05 UTC). */
const AGORA = new Date('2026-10-28T13:05:00.000Z');

/** Link como o script o enxerga: href, imagem dentro dele (se houver) e a caixa na janela. */
interface LinkFalso {
  href: string;
  foto?: string;
  /** Borda esquerda na janela. Padrão: 0. */
  esquerda?: number;
  /** Tamanho do link. Padrão: 40 x 40. */
  largura?: number;
  altura?: number;
}

/** Página falsa: links da barra lateral, links fora dela, quantos nav há e a largura da janela. */
interface PaginaFalsa {
  /** Links da barra lateral. Também aparecem em "a[href]", como numa página real. */
  barra?: LinkFalso[];
  /** Links fora da barra lateral. */
  fora?: LinkFalso[];
  navs?: number;
  janela?: number;
}

function linkFalso(link: LinkFalso) {
  return {
    getAttribute: (nome: string) => (nome === 'href' ? link.href : null),
    querySelector: (seletor: string) => (link.foto !== undefined && seletor === 'img[src]' ? { src: link.foto } : null),
    getBoundingClientRect: () => ({ left: link.esquerda ?? 0, width: link.largura ?? 40, height: link.altura ?? 40 }),
  };
}

/**
 * Roda o script da página contra a página falsa (sem navegador). Devolve o resultado e os seletores consultados,
 * na ordem em que o script os pediu.
 */
function rodarScriptNaPagina(pagina: PaginaFalsa): { resultado: unknown; seletores: string[] } {
  const barra = pagina.barra ?? [];
  const fora = pagina.fora ?? [];
  const seletores: string[] = [];
  const documento = {
    querySelectorAll(seletor: string): unknown[] {
      seletores.push(seletor);
      if (seletor === SELETOR_DA_BARRA) return barra.map(linkFalso);
      if (seletor === 'a[href]') return [...barra, ...fora].map(linkFalso);
      if (seletor === 'nav') return Array.from({ length: pagina.navs ?? 0 }, () => ({}));
      return [];
    },
  };
  const janela = { innerWidth: pagina.janela ?? JANELA };
  const resultado: unknown = new Function('document', 'window', `return ${montarScriptDoPerfilDaPagina()};`)(
    documento,
    janela,
  );
  return { resultado, seletores };
}

describe('usuarioDoLinkDePerfil', () => {
  it('lê o usuário do href relativo ou absoluto do próprio Instagram', () => {
    assert.equal(usuarioDoLinkDePerfil('/contaexemplo/'), 'contaexemplo');
    assert.equal(usuarioDoLinkDePerfil('/contaexemplo'), 'contaexemplo');
    assert.equal(usuarioDoLinkDePerfil('https://www.instagram.com/conta.exemplo_2/'), 'conta.exemplo_2');
    assert.equal(usuarioDoLinkDePerfil('https://instagram.com/Exemplo/'), 'Exemplo');
    assert.equal(usuarioDoLinkDePerfil('//www.instagram.com/exemplo/'), 'exemplo');
  });

  it('ignora query, fragmento e barra final', () => {
    assert.equal(usuarioDoLinkDePerfil('/exemplo/?hl=pt-br'), 'exemplo');
    assert.equal(usuarioDoLinkDePerfil('https://www.instagram.com/exemplo#topo'), 'exemplo');
  });

  it('recusa caminhos que não são perfil', () => {
    const caminhos = ['/direct/inbox/', '/direct/', '/explore/', '/reels/', '/accounts/edit/', '/accounts/', '/p/ABC123/', '/exemplo/reels/', '/'];
    for (const href of caminhos) {
      assert.equal(usuarioDoLinkDePerfil(href), null, href);
    }
  });

  it('recusa outros sites, outro protocolo, porta, credenciais e javascript:', () => {
    const links = [
      'https://evil.com/exemplo/',
      'https://www.instagram.com.evil.com/exemplo/',
      'http://www.instagram.com/exemplo/',
      'https://www.instagram.com:444/exemplo/',
      'https://usuario:senha@www.instagram.com/exemplo/',
      'javascript:alert(1)',
    ];
    for (const href of links) {
      assert.equal(usuarioDoLinkDePerfil(href), null, href);
    }
  });

  it('recusa nomes fora do formato do Instagram', () => {
    assert.equal(usuarioDoLinkDePerfil('/exemplo%20consorcio/'), null);
    assert.equal(usuarioDoLinkDePerfil('/rau@ber/'), null);
    assert.equal(usuarioDoLinkDePerfil('/ação/'), null);
    assert.equal(usuarioDoLinkDePerfil(`/${'a'.repeat(30)}/`), 'a'.repeat(30));
    assert.equal(usuarioDoLinkDePerfil(`/${'a'.repeat(31)}/`), null);
  });

  it('recusa valor vazio ou ausente', () => {
    assert.equal(usuarioDoLinkDePerfil(null), null);
    assert.equal(usuarioDoLinkDePerfil(''), null);
  });
});

describe('usuarioValido', () => {
  it('aceita letras, números, ponto e sublinhado, até 30 caracteres', () => {
    assert.equal(usuarioValido('conta.exemplo_2'), true);
    assert.equal(usuarioValido('a'.repeat(30)), true);
    assert.equal(usuarioValido('a'.repeat(31)), false);
  });

  it('recusa vazio, espaço, arroba, acento, barra e marcação', () => {
    for (const usuario of ['', 'a b', 'a@b', 'joão', 'a/b', '<script>']) {
      assert.equal(usuarioValido(usuario), false, usuario);
    }
  });
});

describe('perfilDaPaginaValido', () => {
  it('aceita usuário e foto do CDN do Instagram vindos da barra lateral', () => {
    assert.deepEqual(perfilDaPaginaValido({ usuario: 'contaexemplo', fotoUrl: FOTO_DO_CDN, origem: 'barra' }, null), {
      usuario: 'contaexemplo',
      fotoUrl: FOTO_DO_CDN,
    });
  });

  it('tira a foto que não é de host de mídia aceito e mantém o usuário', () => {
    assert.deepEqual(
      perfilDaPaginaValido({ usuario: 'contaexemplo', fotoUrl: 'https://evil.com/foto.jpg', origem: 'barra' }, null),
      { usuario: 'contaexemplo', fotoUrl: null },
    );
    assert.deepEqual(
      perfilDaPaginaValido({ usuario: 'contaexemplo', fotoUrl: 'http://scontent.cdninstagram.com/foto.jpg', origem: 'barra' }, null),
      { usuario: 'contaexemplo', fotoUrl: null },
    );
    assert.deepEqual(perfilDaPaginaValido({ usuario: 'contaexemplo', fotoUrl: null, origem: 'barra' }, null), {
      usuario: 'contaexemplo',
      fotoUrl: null,
    });
  });

  it('recusa usuário inválido, falta de usuário e resposta que não é objeto', () => {
    assert.equal(perfilDaPaginaValido({ usuario: 'exemplo<img>', fotoUrl: FOTO_DO_CDN, origem: 'barra' }, null), null);
    assert.equal(perfilDaPaginaValido({ fotoUrl: FOTO_DO_CDN, origem: 'barra' }, null), null);
    assert.equal(perfilDaPaginaValido(null, null), null);
    assert.equal(perfilDaPaginaValido('exemplo', null), null);
  });
});

describe('perfilDaPaginaValido: a identidade da página tem que ser a da conta', () => {
  it('o link da barra lateral é o próprio login: vale sem @ guardado, e também quando o @ guardado é outro', () => {
    const barra = { usuario: 'conta.lancamentos', fotoUrl: FOTO_DO_CDN, origem: 'barra' };
    assert.deepEqual(perfilDaPaginaValido(barra, null), { usuario: 'conta.lancamentos', fotoUrl: FOTO_DO_CDN });
    assert.deepEqual(perfilDaPaginaValido(barra, 'conta.antiga'), { usuario: 'conta.lancamentos', fotoUrl: FOTO_DO_CDN });
  });

  it('link da coluna esquerda sem @ guardado não vale: pode ser o feed, uma sugestão ou o stories de outra pessoa', () => {
    assert.equal(perfilDaPaginaValido({ usuario: 'outra.pessoa', fotoUrl: FOTO_DO_CDN, origem: 'pagina' }, null), null);
  });

  it('link da coluna esquerda só vale quando é o @ guardado, sem diferença de maiúsculas', () => {
    assert.deepEqual(
      perfilDaPaginaValido({ usuario: 'Conta.Lancamentos', fotoUrl: FOTO_DO_CDN, origem: 'pagina' }, 'conta.lancamentos'),
      { usuario: 'Conta.Lancamentos', fotoUrl: FOTO_DO_CDN },
    );
    assert.equal(perfilDaPaginaValido({ usuario: 'outra.pessoa', fotoUrl: FOTO_DO_CDN, origem: 'pagina' }, 'conta.lancamentos'), null);
  });

  it('resposta sem origem, ou com origem desconhecida, não vale, mesmo com o @ guardado', () => {
    assert.equal(perfilDaPaginaValido({ usuario: 'exemplo', fotoUrl: FOTO_DO_CDN }, 'exemplo'), null);
    assert.equal(perfilDaPaginaValido({ usuario: 'exemplo', fotoUrl: FOTO_DO_CDN, origem: 'stories' }, 'exemplo'), null);
  });

  it('o script marca de onde veio o link: a coluna esquerda de outra pessoa não passa, e a própria conta passa', () => {
    const naBarra = rodarScriptNaPagina({ barra: [{ href: '/minha.conta/', foto: FOTO_DO_CDN }] }).resultado;
    assert.deepEqual(naBarra, { usuario: 'minha.conta', fotoUrl: FOTO_DO_CDN, origem: 'barra' });
    const naColuna = rodarScriptNaPagina({ fora: [{ href: '/outra.pessoa/', foto: FOTO_DO_CDN, esquerda: 12 }] }).resultado;
    assert.equal(perfilDaPaginaValido(naColuna, 'minha.conta'), null);
    assert.equal(perfilDaPaginaValido(naColuna, null), null);
    const propria = rodarScriptNaPagina({ fora: [{ href: '/minha.conta/', foto: FOTO_DO_CDN, esquerda: 12 }] }).resultado;
    assert.deepEqual(perfilDaPaginaValido(propria, 'minha.conta'), { usuario: 'minha.conta', fotoUrl: FOTO_DO_CDN });
  });
});

describe('fotoDePerfilAceita', () => {
  it('aceita a foto de host de mídia do Instagram', () => {
    assert.equal(fotoDePerfilAceita(FOTO_DO_CDN), true);
  });

  it('recusa o host static (ícones e foto padrão do site), o caminho rsrc.php e o nome default', () => {
    assert.equal(fotoDePerfilAceita('https://static.cdninstagram.com/rsrc.php/v3/yy/r/abc.png'), false);
    assert.equal(fotoDePerfilAceita('https://scontent.cdninstagram.com/rsrc.php/v3/x.jpg'), false);
    assert.equal(fotoDePerfilAceita('https://scontent-gru2-1.cdninstagram.com/v/default_profile_pic.jpg'), false);
  });

  it('recusa data URL, outro site, http e endereço que não é de host de mídia', () => {
    assert.equal(fotoDePerfilAceita('data:image/gif;base64,R0lGODlhAQABAAAAACw='), false);
    assert.equal(fotoDePerfilAceita('https://evil.com/foto.jpg'), false);
    assert.equal(fotoDePerfilAceita('http://scontent.cdninstagram.com/foto.jpg'), false);
  });
});

describe('montarScriptDoPerfilDaPagina: barra lateral', () => {
  it('devolve o próprio perfil da barra lateral, com a foto dele', () => {
    const { resultado } = rodarScriptNaPagina({
      barra: [
        { href: '/direct/inbox/', foto: FOTO_DO_CDN },
        { href: '/contaexemplo/', foto: FOTO_DO_CDN },
      ],
    });
    assert.deepEqual(resultado, { usuario: 'contaexemplo', fotoUrl: FOTO_DO_CDN, origem: 'barra' });
  });

  it('não devolve link de perfil sem imagem: ícone da barra lateral não é o perfil', () => {
    const { resultado } = rodarScriptNaPagina({ barra: [{ href: 'https://www.instagram.com/conta.lancamentos/' }] });
    assert.equal(perfilDaPaginaValido(resultado, null), null);
  });

  it('pula o ícone sem imagem e devolve o perfil com foto', () => {
    const { resultado } = rodarScriptNaPagina({
      barra: [{ href: '/vibes/' }, { href: '/conta.lancamentos/', foto: FOTO_DO_CDN }],
    });
    assert.deepEqual(resultado, { usuario: 'conta.lancamentos', fotoUrl: FOTO_DO_CDN, origem: 'barra' });
  });

  it('sem link de perfil em lugar nenhum, não devolve usuário', () => {
    const naBarra = rodarScriptNaPagina({ barra: [{ href: '/explore/', foto: FOTO_DO_CDN }, { href: '/reels/' }] });
    assert.equal(perfilDaPaginaValido(naBarra.resultado, null), null);
    assert.equal(perfilDaPaginaValido(rodarScriptNaPagina({}).resultado, null), null);
  });

  it('com o perfil na barra lateral, consulta só a barra e não a página inteira', () => {
    const { seletores } = rodarScriptNaPagina({ barra: [{ href: '/contaexemplo/', foto: FOTO_DO_CDN }] });
    assert.deepEqual(seletores, [SELETOR_DA_BARRA]);
  });

  it('a barra lateral vem antes da página: se ela tem o perfil, vence o da coluna esquerda', () => {
    const { resultado, seletores } = rodarScriptNaPagina({
      barra: [{ href: '/minha.conta/', foto: FOTO_DO_CDN }],
      fora: [{ href: '/outra.pessoa/', foto: FOTO_DO_CDN, esquerda: 5 }],
    });
    assert.deepEqual(resultado, { usuario: 'minha.conta', fotoUrl: FOTO_DO_CDN, origem: 'barra' });
    assert.deepEqual(seletores, [SELETOR_DA_BARRA]);
  });

  it('a função de usuário vai inteira para a página, sem nada de fora dela', () => {
    const copia: unknown = new Function(`return (${usuarioDoLinkDePerfil.toString()});`)();
    assert.equal(typeof copia, 'function');
    assert.equal((copia as typeof usuarioDoLinkDePerfil)('/exemplo/'), 'exemplo');
  });
});

describe('montarScriptDoPerfilDaPagina: busca na página quando a barra lateral não tem o perfil', () => {
  it('pega o perfil com foto na coluna esquerda, com href relativo', () => {
    const { resultado, seletores } = rodarScriptNaPagina({
      fora: [{ href: '/conta.lancamentos/', foto: FOTO_DO_CDN, esquerda: 12 }],
    });
    assert.deepEqual(resultado, { usuario: 'conta.lancamentos', fotoUrl: FOTO_DO_CDN, origem: 'pagina' });
    assert.deepEqual(seletores, [SELETOR_DA_BARRA, 'a[href]']);
  });

  it('href absoluto do Instagram também vale na coluna esquerda', () => {
    const { resultado } = rodarScriptNaPagina({
      fora: [{ href: 'https://www.instagram.com/conta.lancamentos/', foto: FOTO_DO_CDN, esquerda: 12 }],
    });
    assert.deepEqual(resultado, { usuario: 'conta.lancamentos', fotoUrl: FOTO_DO_CDN, origem: 'pagina' });
  });

  it('link de perfil fora da coluna esquerda não é escolhido (stories, sugestões e posts)', () => {
    const { resultado } = rodarScriptNaPagina({
      fora: [{ href: '/outra.pessoa/', foto: FOTO_DO_CDN, esquerda: 700 }],
    });
    assert.equal(perfilDaPaginaValido(resultado, null), null);
    assert.equal(JSON.stringify(resultado).includes('outra.pessoa'), false);
  });

  it('o primeiro da coluna esquerda, com foto e com tamanho, é o que vale', () => {
    const { resultado } = rodarScriptNaPagina({
      fora: [
        { href: '/sem.foto/', esquerda: 5 },
        { href: '/oculto/', foto: FOTO_DO_CDN, esquerda: 6, largura: 0, altura: 0 },
        { href: '/primeiro/', foto: FOTO_DO_CDN, esquerda: 7 },
        { href: '/segundo/', foto: FOTO_DO_CDN, esquerda: 8 },
      ],
    });
    assert.deepEqual(resultado, { usuario: 'primeiro', fotoUrl: FOTO_DO_CDN, origem: 'pagina' });
  });
});

describe('montarScriptDoPerfilDaPagina: diagnóstico quando não acha o perfil', () => {
  it('devolve só contagens: sem nome de usuário nem endereço', () => {
    const { resultado, seletores } = rodarScriptNaPagina({
      navs: 1,
      fora: [
        { href: 'https://www.instagram.com/conta.lancamentos/', foto: FOTO_DO_CDN, esquerda: 700 },
        { href: '/vibes/', esquerda: 0 },
      ],
    });
    assert.deepEqual(resultado, { navs: 1, linksDePerfil: 2, comImagem: 1, naColunaEsquerda: 0, larguraJanela: JANELA });
    assert.doesNotMatch(JSON.stringify(resultado), /exemplo|vibes|instagram|https?:/);
    assert.deepEqual(seletores, [SELETOR_DA_BARRA, 'a[href]', 'nav']);
  });

  it('link na coluna esquerda sem tamanho aparece em naColunaEsquerda, e o resultado segue sem usuário', () => {
    const { resultado } = rodarScriptNaPagina({
      navs: 2,
      fora: [{ href: '/oculto/', foto: FOTO_DO_CDN, esquerda: 0, largura: 0, altura: 0 }],
    });
    assert.deepEqual(resultado, { navs: 2, linksDePerfil: 1, comImagem: 1, naColunaEsquerda: 1, larguraJanela: JANELA });
    assert.equal(perfilDaPaginaValido(resultado), null);
  });

  it('página sem nenhum link de perfil devolve contagens zeradas', () => {
    const { resultado } = rodarScriptNaPagina({ fora: [] });
    assert.deepEqual(resultado, { navs: 0, linksDePerfil: 0, comImagem: 0, naColunaEsquerda: 0, larguraJanela: JANELA });
  });

  it('a largura da janela entra nas contagens', () => {
    const { resultado } = rodarScriptNaPagina({ janela: 900 });
    assert.equal((resultado as { larguraJanela: number }).larguraJanela, 900);
  });
});

describe('analisarLinksDePerfil', () => {
  const link = (usuario: string, fotoUrl: string | null, esquerda: number, largura = 40, altura = 40) => ({
    usuario,
    fotoUrl,
    esquerda,
    largura,
    altura,
  });

  it('escolhe o primeiro link com imagem, com tamanho e no terço esquerdo', () => {
    const analise = analisarLinksDePerfil(
      [link('vibes', null, 0), link('exemplo', FOTO_DO_CDN, 12), link('outra', FOTO_DO_CDN, 14)],
      JANELA,
    );
    assert.deepEqual(analise, {
      escolhido: { usuario: 'exemplo', fotoUrl: FOTO_DO_CDN },
      linksDePerfil: 3,
      comImagem: 2,
      naColunaEsquerda: 2,
    });
  });

  it('link fora da coluna esquerda não é escolhido', () => {
    const analise = analisarLinksDePerfil([link('ana', FOTO_DO_CDN, 700)], JANELA);
    assert.deepEqual(analise, { escolhido: null, linksDePerfil: 1, comImagem: 1, naColunaEsquerda: 0 });
  });

  it('o limite é o terço da janela: a borda exatamente no limite fica de fora', () => {
    assert.equal(analisarLinksDePerfil([link('ana', FOTO_DO_CDN, JANELA / 3)], JANELA).escolhido, null);
    assert.equal(analisarLinksDePerfil([link('ana', FOTO_DO_CDN, JANELA / 3 - 1)], JANELA).escolhido?.usuario, 'ana');
  });

  it('link na coluna esquerda sem tamanho não é escolhido, mas conta em naColunaEsquerda', () => {
    const analise = analisarLinksDePerfil([link('ana', FOTO_DO_CDN, 0, 0, 40)], JANELA);
    assert.deepEqual(analise, { escolhido: null, linksDePerfil: 1, comImagem: 1, naColunaEsquerda: 1 });
  });

  it('link sem imagem não é escolhido', () => {
    const analise = analisarLinksDePerfil([link('ana', null, 0)], JANELA);
    assert.deepEqual(analise, { escolhido: null, linksDePerfil: 1, comImagem: 0, naColunaEsquerda: 0 });
  });

  it('lista vazia não escolhe nada', () => {
    assert.deepEqual(analisarLinksDePerfil([], JANELA), {
      escolhido: null,
      linksDePerfil: 0,
      comImagem: 0,
      naColunaEsquerda: 0,
    });
  });

  it('a função vai inteira para a página, sem nada de fora dela', () => {
    const copia: unknown = new Function(`return (${analisarLinksDePerfil.toString()});`)();
    assert.equal(typeof copia, 'function');
    const analise = (copia as typeof analisarLinksDePerfil)([link('ana', FOTO_DO_CDN, 0)], JANELA);
    assert.deepEqual(analise.escolhido, { usuario: 'ana', fotoUrl: FOTO_DO_CDN });
  });
});

describe('contagensDaPaginaValidas', () => {
  const contagens = { navs: 1, linksDePerfil: 2, comImagem: 1, naColunaEsquerda: 0, larguraJanela: JANELA };

  it('devolve só as cinco contagens: usuário ou foto que venham junto ficam de fora', () => {
    assert.deepEqual(contagensDaPaginaValidas({ ...contagens, usuario: 'exemplo', fotoUrl: FOTO_DO_CDN }), contagens);
  });

  it('recusa o que não é objeto, contagem faltando, negativa, fracionada ou que não é número', () => {
    assert.equal(contagensDaPaginaValidas(null), null);
    assert.equal(contagensDaPaginaValidas([contagens]), null);
    assert.equal(contagensDaPaginaValidas({ ...contagens, navs: undefined }), null);
    assert.equal(contagensDaPaginaValidas({ ...contagens, navs: -1 }), null);
    assert.equal(contagensDaPaginaValidas({ ...contagens, comImagem: 1.5 }), null);
    assert.equal(contagensDaPaginaValidas({ ...contagens, larguraJanela: '1280' }), null);
    assert.equal(contagensDaPaginaValidas({ ...contagens, linksDePerfil: NaN }), null);
  });
});

describe('diagnóstico do perfil da página (perfil-da-pagina.txt)', () => {
  const contagens = { navs: 1, linksDePerfil: 2, comImagem: 1, naColunaEsquerda: 0, larguraJanela: JANELA };

  it('monta uma linha com a hora de Brasília e só as contagens', () => {
    assert.equal(
      montarLinhaDoPerfilDaPagina(contagens, AGORA),
      '28/10/2026 10:05 (horário de Brasília): nav 1, links de perfil 2, com imagem 1, na coluna esquerda 0, largura da janela 1280',
    );
  });

  it('a linha não traz nome de usuário nem endereço', () => {
    assert.doesNotMatch(montarLinhaDoPerfilDaPagina(contagens, AGORA), /https?:|www\.|instagram|exemplo/i);
  });

  it('acrescenta uma linha a cada registro, sem apagar as anteriores', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'perfil-pagina-'));
    try {
      definirPastaDeDados(pasta);
      await registrarPerfilDaPaginaSemUsuario(contagens, AGORA);
      await registrarPerfilDaPaginaSemUsuario({ ...contagens, navs: 0 }, AGORA);
      const linhas = readFileSync(join(pasta, 'diagnostico', 'perfil-da-pagina.txt'), 'utf8')
        .split('\r\n')
        .filter((linha) => linha !== '');
      assert.equal(linhas.length, 2);
      assert.equal(linhas[0], montarLinhaDoPerfilDaPagina(contagens, AGORA));
      assert.match(linhas[1], /: nav 0, /);
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it('falha de gravação é ignorada: não lança', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'perfil-pagina-'));
    try {
      // A "pasta de dados" é um arquivo: criar diagnostico dentro dele falha.
      const bloqueio = join(pasta, 'arquivo-no-lugar-da-pasta');
      writeFileSync(bloqueio, 'x');
      definirPastaDeDados(bloqueio);
      await assert.doesNotReject(registrarPerfilDaPaginaSemUsuario(contagens, AGORA));
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });
});

describe('deveLerPerfilAgora', () => {
  const MINUTO = 60_000;
  const agora = Date.parse('2026-11-10T13:00:00.000Z');

  it('a primeira leitura (sem leitura anterior) sempre pode', () => {
    assert.equal(deveLerPerfilAgora({ usuarioEFotoGuardados: true, motivo: 'pagina', ultimaLeitura: 0, agora }), true);
  });

  it('com @ e foto guardados, espera 10 minutos entre uma leitura e outra', () => {
    const base = { usuarioEFotoGuardados: true, motivo: 'pagina' as const, agora };
    assert.equal(INTERVALO_DA_FOTO_MS, 10 * MINUTO);
    assert.equal(deveLerPerfilAgora({ ...base, ultimaLeitura: agora - 9 * MINUTO }), false);
    assert.equal(deveLerPerfilAgora({ ...base, ultimaLeitura: agora - 10 * MINUTO }), true);
  });

  it('sem @ ou sem foto guardados, a página comum espera só 1 minuto', () => {
    const base = { usuarioEFotoGuardados: false, motivo: 'pagina' as const, agora };
    assert.equal(deveLerPerfilAgora({ ...base, ultimaLeitura: agora - 30_000 }), false);
    assert.equal(deveLerPerfilAgora({ ...base, ultimaLeitura: agora - MINUTO }), true);
  });

  it('o relógio lê a cada 10 minutos, mesmo sem @ ou foto guardados (não repete a leitura a cada minuto)', () => {
    const semGuardados = { usuarioEFotoGuardados: false, motivo: 'periodica' as const, agora };
    assert.equal(deveLerPerfilAgora({ ...semGuardados, ultimaLeitura: agora - MINUTO }), false);
    assert.equal(deveLerPerfilAgora({ ...semGuardados, ultimaLeitura: agora - 10 * MINUTO }), true);
    const comGuardados = { usuarioEFotoGuardados: true, motivo: 'periodica' as const, agora };
    assert.equal(deveLerPerfilAgora({ ...comGuardados, ultimaLeitura: agora - 9 * MINUTO }), false);
    assert.equal(deveLerPerfilAgora({ ...comGuardados, ultimaLeitura: agora - 10 * MINUTO }), true);
  });

  it('na página do próprio perfil lê com 1 minuto, mesmo com @ e foto guardados', () => {
    const base = { usuarioEFotoGuardados: true, motivo: 'perfil-proprio' as const, agora };
    assert.equal(deveLerPerfilAgora({ ...base, ultimaLeitura: agora - 30_000 }), false);
    assert.equal(deveLerPerfilAgora({ ...base, ultimaLeitura: agora - MINUTO }), true);
  });

  it('a nova tentativa sempre pode (quem chama limita quantas são)', () => {
    assert.equal(
      deveLerPerfilAgora({ usuarioEFotoGuardados: true, motivo: 'nova-tentativa', ultimaLeitura: agora - 1_000, agora }),
      true
    );
  });
});

describe('ehPaginaDoPerfilDaConta', () => {
  it('reconhece o próprio perfil, com ou sem www, com barra final, sem diferença de maiúsculas e nas subpáginas', () => {
    assert.equal(ehPaginaDoPerfilDaConta('https://www.instagram.com/usuario.exemplo/', 'usuario.exemplo'), true);
    assert.equal(ehPaginaDoPerfilDaConta('https://instagram.com/usuario.exemplo', 'usuario.exemplo'), true);
    assert.equal(ehPaginaDoPerfilDaConta('https://www.instagram.com/Usuario.Exemplo/', 'usuario.exemplo'), true);
    assert.equal(ehPaginaDoPerfilDaConta('https://www.instagram.com/usuario.exemplo/saved/', 'usuario.exemplo'), true);
  });

  it('não reconhece outro perfil, a página inicial, outro site, http, conta sem @ ou endereço inválido', () => {
    assert.equal(ehPaginaDoPerfilDaConta('https://www.instagram.com/outra.conta/', 'usuario.exemplo'), false);
    assert.equal(ehPaginaDoPerfilDaConta('https://www.instagram.com/', 'usuario.exemplo'), false);
    assert.equal(ehPaginaDoPerfilDaConta('https://www.instagram.com/usuario.exemplo/', null), false);
    assert.equal(ehPaginaDoPerfilDaConta('http://www.instagram.com/usuario.exemplo/', 'usuario.exemplo'), false);
    assert.equal(ehPaginaDoPerfilDaConta('https://evil.com/usuario.exemplo/', 'usuario.exemplo'), false);
    assert.equal(ehPaginaDoPerfilDaConta('nao-e-um-endereco', 'usuario.exemplo'), false);
  });
});
