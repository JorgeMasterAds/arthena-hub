import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deveTrocarFoto, fotoDaConta, fotoTemTamanhoMinimo, imagemSemConteudo } from '../../src/core/contas';
import { ErroApp } from '../../src/core/erros';
import type { Caminhos } from '../../src/desktop/caminhos';
import { criarServicoContas, fotoPerfilValida, urlFotoPerfilValida } from '../../src/desktop/contas-servico';
import { criarServicoContasInsta } from '../../src/insta/principal/contas-servico';

const FOTO_WHATSAPP = 'data:image/jpeg;base64,V0hBVFNBUFA=';
const FOTO_PROPRIA = 'data:image/jpeg;base64,UFJPUFJJQQ==';
/** Foto lida depois: outro conteúdo, para o teste ver a troca. */
const FOTO_NOVA = 'data:image/jpeg;base64,Tm92YUZvdG8=';

function caminhosDeTeste(pasta: string): Caminhos {
  return { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
}

/** Roda o teste numa pasta temporária, que é apagada no fim, mesmo quando o teste falha. */
async function comPastaDeTeste(teste: (pasta: string) => Promise<void>): Promise<void> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-contas-foto-'));
  try {
    await teste(pasta);
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

describe('fotoPerfilValida', () => {
  it('aceita miniatura em JPEG, PNG ou WebP', () => {
    assert.equal(fotoPerfilValida('data:image/jpeg;base64,AAAA+/=='), 'data:image/jpeg;base64,AAAA+/==');
    assert.equal(fotoPerfilValida('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
    assert.equal(fotoPerfilValida('data:image/webp;base64,UklGRg=='), 'data:image/webp;base64,UklGRg==');
  });

  it('recusa o que não é imagem em data URL, texto comum e valores de tipo errado', () => {
    assert.equal(fotoPerfilValida('https://pps.whatsapp.net/foto.jpg'), null);
    assert.equal(fotoPerfilValida('data:text/html;base64,PGgxPg=='), null);
    assert.equal(fotoPerfilValida('data:image/svg+xml;base64,PHN2Zy8+'), null);
    assert.equal(fotoPerfilValida('data:image/png;base64,abc<script>'), null);
    assert.equal(fotoPerfilValida(42), null);
    assert.equal(fotoPerfilValida(undefined), null);
  });

  it('endereço da foto só vale se for https de um host de foto do WhatsApp (a mesma regra da busca)', () => {
    assert.equal(urlFotoPerfilValida('https://pps.whatsapp.net/v/t61.24694-24/foto.jpg?oe=1'), 'https://pps.whatsapp.net/v/t61.24694-24/foto.jpg?oe=1');
    assert.equal(
      urlFotoPerfilValida('https://media-gru2-1.cdn.whatsapp.net/v/t61.24694-24/x.jpg?oh=1'),
      'https://media-gru2-1.cdn.whatsapp.net/v/t61.24694-24/x.jpg?oh=1'
    );
    assert.equal(urlFotoPerfilValida('https://whatsapp.net/x.jpg'), null);
    assert.equal(urlFotoPerfilValida('http://pps.whatsapp.net/foto.jpg'), null);
    assert.equal(urlFotoPerfilValida('https://pps.whatsapp.net.evil.com/foto.jpg'), null);
    assert.equal(urlFotoPerfilValida('https://exemplo.com/foto.jpg'), null);
    assert.equal(urlFotoPerfilValida('file:///C:/segredo.jpg'), null);
    assert.equal(urlFotoPerfilValida(undefined), null);
  });

  it('recusa imagem maior que o limite de 60 mil caracteres', () => {
    const grande = `data:image/png;base64,${'A'.repeat(60_000)}`;
    assert.equal(fotoPerfilValida(grande), null);
  });
});

describe('lista de contas gravada', () => {
  it('nome, cor e fotos continuam depois de abrir um serviço novo sobre a mesma pasta', () =>
    comPastaDeTeste(async (pasta) => {
      const antes = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await antes.criar();
      await antes.renomear(conta.id, 'Vendas');
      await antes.mudarCor(conta.id, 'indigo');
      await antes.salvarFotoPerfil(conta.id, FOTO_WHATSAPP);
      await antes.definirFotoPersonalizada(conta.id, FOTO_PROPRIA);

      const depois = criarServicoContas(caminhosDeTeste(pasta));
      const lida = (await depois.listar()).find((item) => item.id === conta.id);
      assert.equal(lida?.nome, 'Vendas');
      assert.equal(lida?.cor, 'indigo');
      assert.equal(lida?.fotoPerfil, FOTO_WHATSAPP);
      assert.equal(lida?.fotoPersonalizada, FOTO_PROPRIA);
    }));
});

describe('criar conta: nome e cor automáticos, foto do perfil', () => {
  it('criar({ nome }) grava o nome e dá cor automática, a primeira livre da paleta', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const primeira = await servico.criar({ nome: 'Vendas' });
      const segunda = await servico.criar({ nome: 'Suporte' });
      assert.equal(primeira.nome, 'Vendas');
      assert.equal(primeira.cor, 'verde-azulado');
      assert.equal(segunda.cor, 'indigo');
      const lida = (await servico.listar()).find((item) => item.id === primeira.id);
      assert.equal(lida?.nome, 'Vendas');
      assert.equal(lida?.cor, 'verde-azulado');
    }));

  it('criar de Instagram e Telegram dá a cor da plataforma sem perguntar: Instagram rosa, Telegram nunca rosa', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const insta = await servico.criar({ plataforma: 'instagram', nome: 'Instagram' });
      const telegram = await servico.criar({ plataforma: 'telegram' });
      assert.equal(insta.cor, 'rosa');
      assert.notEqual(telegram.cor, 'rosa');
      assert.equal(telegram.nome, 'Telegram');
    }));

  it('criar({ nome: "   " }) recusa nome vazio com NOME_INVALIDO e não grava nada', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      await assert.rejects(
        servico.criar({ nome: '   ' }),
        (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'NOME_INVALIDO'
      );
      assert.equal(existsSync(join(pasta, 'dados', 'contas.json')), false);
    }));

  it('criar() sem dados segue com "WhatsApp" e depois "WhatsApp 2"', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const primeira = await servico.criar();
      const segunda = await servico.criar();
      assert.equal(primeira.nome, 'WhatsApp');
      assert.equal(segunda.nome, 'WhatsApp 2');
    }));

  it('criar ignora cor e foto que não vêm mais do painel: a conta sai com cor automática e sem foto própria', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar({ nome: 'Atendimento', cor: 'roxo', fotoPersonalizada: FOTO_PROPRIA } as unknown as Parameters<typeof servico.criar>[0]);
      assert.equal(conta.cor, 'verde-azulado');
      assert.equal(conta.fotoPersonalizada, undefined);
    }));

  it('a foto vem do perfil conectado: criar não grava foto, e fotoDaConta segue nula até a leitura trazer a foto', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar({ nome: 'Suporte' });
      assert.equal(fotoDaConta(conta), null);
      const comFoto = await servico.salvarFotoPerfil(conta.id, FOTO_WHATSAPP);
      assert.equal(fotoDaConta(comFoto), FOTO_WHATSAPP);
    }));
});

describe('foto própria da conta', () => {
  it('definirFotoPersonalizada grava, e fotoDaConta prefere a foto própria à do WhatsApp', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      await servico.salvarFotoPerfil(conta.id, FOTO_WHATSAPP);
      const comPropria = await servico.definirFotoPersonalizada(conta.id, FOTO_PROPRIA);
      assert.equal(comPropria.fotoPersonalizada, FOTO_PROPRIA);
      assert.equal(fotoDaConta(comPropria), FOTO_PROPRIA);
    }));

  it('com null volta para a foto do WhatsApp', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      await servico.salvarFotoPerfil(conta.id, FOTO_WHATSAPP);
      await servico.definirFotoPersonalizada(conta.id, FOTO_PROPRIA);
      const voltou = await servico.definirFotoPersonalizada(conta.id, null);
      assert.equal(voltou.fotoPersonalizada, undefined);
      assert.equal(fotoDaConta(voltou), FOTO_WHATSAPP);
    }));

  it('sem nenhuma foto, fotoDaConta devolve null', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      assert.equal(fotoDaConta(conta), null);
    }));

  it('recusa o que não é JPEG em data URL, ou passa de 60 mil caracteres, com FOTO_INVALIDA, sem gravar', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      const png = 'data:image/png;base64,UFJPUFJJQQ==';
      const grande = `data:image/jpeg;base64,${'A'.repeat(60_000)}`;
      for (const invalida of [png, 'https://pps.whatsapp.net/foto.jpg', grande]) {
        await assert.rejects(
          servico.definirFotoPersonalizada(conta.id, invalida),
          (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'FOTO_INVALIDA'
        );
      }
      const lida = (await servico.listar()).find((item) => item.id === conta.id);
      assert.equal(lida?.fotoPersonalizada, undefined);
    }));
});

describe('deveTrocarFoto', () => {
  it('troca quando a foto lida é outra e a conta não tem foto própria, inclusive na primeira foto', () => {
    assert.equal(deveTrocarFoto(FOTO_WHATSAPP, FOTO_NOVA, undefined), true);
    assert.equal(deveTrocarFoto(undefined, FOTO_NOVA, null), true);
    assert.equal(deveTrocarFoto(null, FOTO_NOVA, ''), true);
  });

  it('não troca quando a foto lida é igual à guardada', () => {
    assert.equal(deveTrocarFoto(FOTO_WHATSAPP, FOTO_WHATSAPP, undefined), false);
  });

  it('nunca troca quando a conta tem foto própria, mesmo que a foto lida seja outra', () => {
    assert.equal(deveTrocarFoto(FOTO_WHATSAPP, FOTO_NOVA, FOTO_PROPRIA), false);
    assert.equal(deveTrocarFoto(undefined, FOTO_NOVA, FOTO_PROPRIA), false);
  });

  it('leitura que falhou (null, undefined ou vazia) nunca apaga a foto guardada', () => {
    for (const falha of [null, undefined, '']) {
      assert.equal(deveTrocarFoto(FOTO_WHATSAPP, falha, undefined), false);
    }
  });
});

describe('salvar a foto segue a regra de troca', () => {
  it('WhatsApp: salvarFotoPerfil troca a guardada pela nova quando é outra e não há foto própria', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      await servico.salvarFotoPerfil(conta.id, FOTO_WHATSAPP);
      const trocada = await servico.salvarFotoPerfil(conta.id, FOTO_NOVA);
      assert.equal(trocada.fotoPerfil, FOTO_NOVA);
    }));

  it('WhatsApp: com foto própria, salvarFotoPerfil não troca a guardada e a foto mostrada segue a própria', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      await servico.salvarFotoPerfil(conta.id, FOTO_WHATSAPP);
      await servico.definirFotoPersonalizada(conta.id, FOTO_PROPRIA);
      const depois = await servico.salvarFotoPerfil(conta.id, FOTO_NOVA);
      assert.equal(depois.fotoPerfil, FOTO_WHATSAPP);
      assert.equal(fotoDaConta(depois), FOTO_PROPRIA);
    }));

  it('Instagram: salvarPerfil troca a foto guardada, e uma leitura sem foto (null) mantém a guardada', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContasInsta({
        usuario: pasta,
        dados: join(pasta, 'dados'),
        downloads: join(pasta, 'downloads'),
        exportacoes: join(pasta, 'exportacoes')
      });
      const conta = await servico.criar({ nome: 'usuario.exemplo' });
      await servico.salvarPerfil(conta.id, { usuario: 'usuario.exemplo', fotoPerfil: FOTO_WHATSAPP, nomeAutomatico: false });
      const trocada = await servico.salvarPerfil(conta.id, { usuario: 'usuario.exemplo', fotoPerfil: FOTO_NOVA, nomeAutomatico: false });
      assert.equal(trocada.fotoPerfil, FOTO_NOVA);
      const semFoto = await servico.salvarPerfil(conta.id, { usuario: 'usuario.exemplo', fotoPerfil: null, nomeAutomatico: false });
      assert.equal(semFoto.fotoPerfil, FOTO_NOVA);
    }));

  it('Instagram: com foto própria, salvarPerfil não troca a foto guardada', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContasInsta({
        usuario: pasta,
        dados: join(pasta, 'dados'),
        downloads: join(pasta, 'downloads'),
        exportacoes: join(pasta, 'exportacoes')
      });
      const conta = await servico.criar({ nome: 'usuario.exemplo' });
      await servico.salvarPerfil(conta.id, { usuario: 'usuario.exemplo', fotoPerfil: FOTO_WHATSAPP, nomeAutomatico: false });
      await servico.definirFotoPersonalizada(conta.id, FOTO_PROPRIA);
      const depois = await servico.salvarPerfil(conta.id, { usuario: 'usuario.exemplo', fotoPerfil: FOTO_NOVA, nomeAutomatico: false });
      assert.equal(depois.fotoPerfil, FOTO_WHATSAPP);
      assert.equal(fotoDaConta(depois), FOTO_PROPRIA);
    }));
});

describe('deveTrocarFoto: só imagem em data URL', () => {
  it('endereço de CDN nunca é guardado (ele expira), nem texto que não é imagem', () => {
    assert.equal(deveTrocarFoto(FOTO_WHATSAPP, 'https://pps.whatsapp.net/v/foto.jpg?oe=1', undefined), false);
    assert.equal(deveTrocarFoto(undefined, 'data:text/plain;base64,AAAA', undefined), false);
  });
});

describe('fotoTemTamanhoMinimo', () => {
  it('exige pelo menos 32 px nos dois lados: 32 passa; 31 e placeholder de 1 px não', () => {
    assert.equal(fotoTemTamanhoMinimo(32, 32), true);
    assert.equal(fotoTemTamanhoMinimo(150, 150), true);
    assert.equal(fotoTemTamanhoMinimo(31, 150), false);
    assert.equal(fotoTemTamanhoMinimo(150, 31), false);
    assert.equal(fotoTemTamanhoMinimo(1, 1), false);
    assert.equal(fotoTemTamanhoMinimo(0, 0), false);
  });
});

describe('imagemSemConteudo', () => {
  /** Pixels BGRA de um quadrado, com um tom na metade de cima e outro na de baixo (ou só um tom, se forem iguais). */
  function pixelsEmDuasMetades(primeiro: number, segundo: number, lado = 96): Uint8ClampedArray {
    const pixels = new Uint8ClampedArray(lado * lado * 4);
    const metade = (lado * lado) / 2;
    for (let indice = 0; indice < lado * lado; indice += 1) {
      const tom = indice < metade ? primeiro : segundo;
      pixels.fill(tom, indice * 4, indice * 4 + 3);
      pixels[indice * 4 + 3] = 255;
    }
    return pixels;
  }

  it('uma cor só (placeholder em branco ou cinza) não tem conteúdo', () => {
    assert.equal(imagemSemConteudo(pixelsEmDuasMetades(200, 200), 4), true);
    assert.equal(imagemSemConteudo(new Uint8ClampedArray(96 * 96 * 4).fill(255), 4), true);
  });

  it('variação mínima de tom também não tem conteúdo', () => {
    assert.equal(imagemSemConteudo(pixelsEmDuasMetades(200, 202), 4), true);
  });

  it('imagem com contraste tem conteúdo, inclusive quando é grande e a conta usa amostra', () => {
    assert.equal(imagemSemConteudo(pixelsEmDuasMetades(0, 255), 4), false);
    assert.equal(imagemSemConteudo(pixelsEmDuasMetades(0, 255, 400), 4), false);
  });

  it('sem pixel, ou com canais que não dá para ler, conta como sem conteúdo', () => {
    assert.equal(imagemSemConteudo(new Uint8ClampedArray(0), 4), true);
    assert.equal(imagemSemConteudo(pixelsEmDuasMetades(0, 255), 2), true);
  });
});

describe('salvarFotoPerfil: só foto em data URL de imagem', () => {
  it('endereço de CDN não é guardado: a conta segue sem foto', () =>
    comPastaDeTeste(async (pasta) => {
      const servico = criarServicoContas(caminhosDeTeste(pasta));
      const conta = await servico.criar();
      const salva = await servico.salvarFotoPerfil(conta.id, 'https://pps.whatsapp.net/v/foto.jpg?oe=1');
      assert.equal(salva.fotoPerfil, undefined);
    }));
});
