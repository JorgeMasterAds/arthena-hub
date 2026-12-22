import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import { CAMINHOS_API, type ClienteApi, type RespostaApi } from '../../src/insta/nucleo/api-instagram';
import { LIMITE_HISTORICO, criarServicoBaixar, type DepsBaixar } from '../../src/insta/nucleo/baixar-servico';
import {
  codigoParaIdMidia,
  ehRotaDeMidia,
  hostDeMidiaAceito,
  lerLink,
  lerMidia,
  lerStories,
  nomeDoArquivo,
} from '../../src/insta/nucleo/midia';
import type { ArquivoMidia, MidiaInsta, RegistroDownload } from '../../src/insta/nucleo/tipos';

const CONTA = 'c0123456789ab';
const PASTA = '/downloads/ARTHENA Insta/Conta A';
/** 27/10/2026 às 12:00 em Brasília (15:00 UTC). */
const TIRADA = segundos('2026-10-27T15:00:00Z');

function segundos(iso: string): number {
  return Date.parse(iso) / 1000;
}

function erroDe(codigo: string) {
  return (erro: unknown): boolean => erro instanceof ErroApp && erro.codigo === codigo;
}

/** Espera uma falha e devolve o ErroApp, para conferir código e mensagem. */
async function capturarErro(promessa: Promise<unknown>): Promise<ErroApp> {
  const resultado: unknown = await promessa.then(
    () => null,
    (erro: unknown) => erro,
  );
  assert.ok(resultado instanceof ErroApp, `esperava ErroApp, veio ${String(resultado)}`);
  return resultado;
}

/** Item de /api/v1/media/{id}/info/ com os campos comuns. `extra` sobrescreve o que for preciso. */
function itemMidia(codigo: string, extra: Record<string, unknown>): Record<string, unknown> {
  return { code: codigo, user: { username: 'jorge' }, caption: { text: 'Oi' }, taken_at: TIRADA, ...extra };
}

function respostaMidia(item: Record<string, unknown>): Record<string, unknown> {
  return { items: [item], status: 'ok' };
}

function foto(nome: string): Record<string, unknown> {
  return {
    media_type: 1,
    image_versions2: { candidates: [{ width: 1080, height: 1080, url: `https://scontent.cdninstagram.com/${nome}.jpg` }] },
  };
}

function video(nome: string): Record<string, unknown> {
  return {
    media_type: 2,
    video_versions: [{ width: 720, height: 720, url: `https://video.cdninstagram.com/${nome}.mp4` }],
  };
}

function caminhoMidia(codigo: string): string {
  return CAMINHOS_API.midia(codigoParaIdMidia(codigo));
}

// ---------- Código, links e respostas (midia.ts) ----------

describe('codigoParaIdMidia', () => {
  it('converte o código na base 64 do alfabeto do Instagram', () => {
    assert.equal(codigoParaIdMidia('B'), '1');
    assert.equal(codigoParaIdMidia('BA'), '64');
    assert.equal(codigoParaIdMidia('BB'), '65');
    assert.equal(codigoParaIdMidia('ZZ'), '1625');
    assert.equal(codigoParaIdMidia('a'), '26');
    assert.equal(codigoParaIdMidia('0'), '52');
    assert.equal(codigoParaIdMidia('-'), '62');
    assert.equal(codigoParaIdMidia('__'), '4095');
  });

  it('não perde precisão em código longo', () => {
    // B seguido de 10 A: 1 x 64 elevado a 10 = 2 elevado a 60.
    assert.equal(codigoParaIdMidia('BAAAAAAAAAA'), '1152921504606846976');
  });

  it('recusa caractere fora do alfabeto e código vazio', () => {
    for (const codigo of ['', 'AB+C', 'ab cd', 'AB/C', 'é']) {
      assert.throws(() => codigoParaIdMidia(codigo), erroDe('IG_LINK'), codigo);
    }
  });
});

describe('lerLink', () => {
  it('lê post, reel, reels e tv (que conta como reel), com ou sem barra final', () => {
    assert.deepEqual(lerLink('https://www.instagram.com/p/ABC123/'), { tipo: 'post', codigo: 'ABC123' });
    assert.deepEqual(lerLink('https://instagram.com/p/ABC123'), { tipo: 'post', codigo: 'ABC123' });
    assert.deepEqual(lerLink('https://www.instagram.com/reel/XYZ_9-q/'), { tipo: 'reel', codigo: 'XYZ_9-q' });
    assert.deepEqual(lerLink('https://www.instagram.com/reels/XYZ/'), { tipo: 'reel', codigo: 'XYZ' });
    assert.deepEqual(lerLink('https://www.instagram.com/tv/TV1/'), { tipo: 'reel', codigo: 'TV1' });
  });

  it('lê o link que traz o @usuário na frente', () => {
    assert.deepEqual(lerLink('https://www.instagram.com/usuario.exemplo/p/ABC123/'), {
      tipo: 'post',
      codigo: 'ABC123',
      usuario: 'usuario.exemplo',
    });
    assert.deepEqual(lerLink('https://www.instagram.com/jorge_s/reel/XYZ/'), {
      tipo: 'reel',
      codigo: 'XYZ',
      usuario: 'jorge_s',
    });
  });

  it('lê o story: codigo é o id do story e usuario vem preenchido', () => {
    assert.deepEqual(lerLink('https://www.instagram.com/stories/jorge/3123456789012345678/'), {
      tipo: 'story',
      codigo: '3123456789012345678',
      usuario: 'jorge',
    });
  });

  it('ignora query e fragmento', () => {
    assert.deepEqual(lerLink('https://www.instagram.com/p/ABC123/?igsh=abc&utm=1#topo'), {
      tipo: 'post',
      codigo: 'ABC123',
    });
  });

  it('recusa o que não é link de mídia', () => {
    for (const link of [
      '',
      'não é um link',
      'http://www.instagram.com/p/ABC123/',
      'https://m.instagram.com/p/ABC123/',
      'https://instagram.com.evil.com/p/ABC123/',
      'https://evil.com/p/ABC123/',
      'https://user@www.instagram.com/p/ABC123/',
      'https://www.instagram.com:8443/p/ABC123/',
      'https://www.instagram.com/jorge/',
      'https://www.instagram.com/p/',
      'https://www.instagram.com/p/ABC123/extra/',
      'https://www.instagram.com/p/AB$C/',
      'https://www.instagram.com/stories/jorge/abc/',
    ]) {
      assert.equal(lerLink(link), null, link);
    }
  });

  it('destaque de story não é story: /stories/highlights/<id> fica de fora', () => {
    assert.equal(lerLink('https://www.instagram.com/stories/highlights/3123456789012345678/'), null);
  });
});

describe('ehRotaDeMidia', () => {
  it('aceita post, reel, reels, tv, story com usuário e id, e post de usuário', () => {
    for (const caminho of ['/p/ABC123/', '/reel/XYZ/', '/reels/XYZ/', '/tv/TV1/', '/stories/jorge/3123/', '/jorge/p/ABC/', '/jorge/reel/XYZ/']) {
      assert.equal(ehRotaDeMidia(caminho), true, caminho);
    }
  });

  it('recusa destaque, seção sem código e páginas que não são mídia', () => {
    for (const caminho of ['/', '/jorge/', '/stories/', '/stories/highlights/3123/', '/stories/jorge/', '/reels/', '/reel/', '/p/', '/explore/']) {
      assert.equal(ehRotaDeMidia(caminho), false, caminho);
    }
  });
});

describe('hostDeMidiaAceito', () => {
  it('aceita https nos domínios de mídia do Instagram e do Facebook', () => {
    assert.equal(hostDeMidiaAceito('https://scontent-gru2-1.cdninstagram.com/v/t51/foto.jpg'), true);
    assert.equal(hostDeMidiaAceito('https://scontent.xx.fbcdn.net/v/video.mp4'), true);
    assert.equal(hostDeMidiaAceito('https://www.instagram.com/p/ABC/'), true);
  });

  it('recusa http, outros domínios e truques de nome', () => {
    for (const url of [
      'http://scontent.cdninstagram.com/foto.jpg',
      'https://evil.com/foto.jpg',
      'https://cdninstagram.com.evil.com/foto.jpg',
      'https://evilcdninstagram.com/foto.jpg',
      'https://user@scontent.cdninstagram.com/foto.jpg',
      'javascript:alert(1)',
      'não é url',
      '',
    ]) {
      assert.equal(hostDeMidiaAceito(url), false, url);
    }
  });
});

describe('lerMidia', () => {
  it('foto leva a imagem de maior área', () => {
    const midia = lerMidia(
      respostaMidia(
        itemMidia('ABC123', {
          media_type: 1,
          image_versions2: {
            candidates: [
              { width: 640, height: 800, url: 'https://scontent.cdninstagram.com/media-640.jpg' },
              { width: 1080, height: 1350, url: 'https://scontent.cdninstagram.com/media-1080.jpg' },
              { width: 320, height: 400, url: 'https://scontent.cdninstagram.com/media-320.jpg' },
            ],
          },
        }),
      ),
      'post',
    );
    assert.deepEqual(midia, {
      codigo: 'ABC123',
      autor: 'jorge',
      legenda: 'Oi',
      tiradaEm: TIRADA,
      tipo: 'post',
      arquivos: [
        {
          tipo: 'foto',
          url: 'https://scontent.cdninstagram.com/media-1080.jpg',
          largura: 1080,
          altura: 1350,
          extensao: 'jpg',
        },
      ],
    });
  });

  it('vídeo leva a versão de maior largura e mantém o tipo pedido', () => {
    const midia = lerMidia(
      respostaMidia(
        itemMidia('REEL01', {
          media_type: 2,
          video_versions: [
            { width: 360, height: 640, url: 'https://video.cdninstagram.com/v-360.mp4' },
            { width: 720, height: 1280, url: 'https://video.cdninstagram.com/v-720.mp4' },
          ],
        }),
      ),
      'reel',
    );
    assert.equal(midia?.tipo, 'reel');
    assert.deepEqual(midia?.arquivos, [
      { tipo: 'video', url: 'https://video.cdninstagram.com/v-720.mp4', largura: 720, altura: 1280, extensao: 'mp4' },
    ]);
  });

  it('carrossel leva um arquivo por item, na ordem, e pula item sem endereço', () => {
    const midia = lerMidia(
      respostaMidia(
        itemMidia('CAR001', {
          media_type: 8,
          carousel_media: [
            foto('a'),
            video('b'),
            { media_type: 1, image_versions2: { candidates: [{ width: 1080, height: 1080, url: '' }] } },
          ],
        }),
      ),
      'post',
    );
    assert.deepEqual(
      midia?.arquivos.map((arquivo) => arquivo.tipo),
      ['foto', 'video'],
    );
  });

  it('tolera campos faltando: legenda nula vira vazia e data ausente vira 0', () => {
    const midia = lerMidia(
      respostaMidia({
        code: 'X',
        user: null,
        caption: null,
        media_type: 1,
        image_versions2: { candidates: [{ width: 1, height: 1, url: 'https://scontent.cdninstagram.com/x.jpg' }] },
      }),
      'post',
    );
    assert.deepEqual(midia, {
      codigo: 'X',
      autor: '',
      legenda: '',
      tiradaEm: 0,
      tipo: 'post',
      arquivos: [{ tipo: 'foto', url: 'https://scontent.cdninstagram.com/x.jpg', largura: 1, altura: 1, extensao: 'jpg' }],
    });
  });

  it('devolve null sem item, com lista vazia ou sem nenhum arquivo', () => {
    assert.equal(lerMidia({}, 'post'), null);
    assert.equal(lerMidia({ items: [] }, 'post'), null);
    assert.equal(lerMidia(respostaMidia(itemMidia('ABC123', { media_type: 1 })), 'post'), null);
  });
});

describe('lerStories', () => {
  const reel = {
    id: '1234567890',
    user: { username: 'jorge' },
    items: [
      {
        pk: '3111',
        id: '3111_1234567890',
        media_type: 1,
        taken_at: TIRADA,
        image_versions2: { candidates: [{ width: 1080, height: 1920, url: 'https://scontent.cdninstagram.com/s1.jpg' }] },
      },
      {
        pk: '3222',
        id: '3222_1234567890',
        media_type: 2,
        taken_at: TIRADA,
        video_versions: [{ width: 720, height: 1280, url: 'https://video.cdninstagram.com/s2.mp4' }],
      },
    ],
  };

  it('acha o story pelo pk e devolve tipo story, com o id como código', () => {
    assert.deepEqual(lerStories({ reels_media: [reel] }, '3222'), {
      codigo: '3222',
      autor: 'jorge',
      legenda: '',
      tiradaEm: TIRADA,
      tipo: 'story',
      arquivos: [{ tipo: 'video', url: 'https://video.cdninstagram.com/s2.mp4', largura: 720, altura: 1280, extensao: 'mp4' }],
    });
  });

  it('acha pela parte antes do _ do campo id quando o pk falta', () => {
    const json = {
      reels_media: [
        {
          user: { username: 'jorge' },
          items: [
            {
              id: '3333_1234567890',
              media_type: 1,
              taken_at: TIRADA,
              image_versions2: { candidates: [{ width: 1, height: 1, url: 'https://scontent.cdninstagram.com/s3.jpg' }] },
            },
          ],
        },
      ],
    };
    const midia = lerStories(json, '3333');
    assert.equal(midia?.codigo, '3333');
    assert.equal(midia?.arquivos.length, 1);
  });

  it('aceita reels como objeto indexado pelo id do usuário', () => {
    assert.equal(lerStories({ reels: { '1234567890': reel } }, '3111')?.arquivos[0].tipo, 'foto');
  });

  it('devolve null quando o story não existe ou não tem arquivo', () => {
    assert.equal(lerStories({ reels_media: [reel] }, '9999'), null);
    assert.equal(lerStories({ reels_media: [] }, '3111'), null);
    assert.equal(lerStories({ reels_media: [{ items: [{ pk: '5', media_type: 1, taken_at: TIRADA }] }] }, '5'), null);
  });
});

describe('nomeDoArquivo', () => {
  const arquivoFoto: ArquivoMidia = {
    tipo: 'foto',
    url: 'https://scontent.cdninstagram.com/a.jpg',
    largura: 1080,
    altura: 1350,
    extensao: 'jpg',
  };
  const arquivoVideo: ArquivoMidia = {
    tipo: 'video',
    url: 'https://video.cdninstagram.com/b.mp4',
    largura: 720,
    altura: 1280,
    extensao: 'mp4',
  };
  const midiaBase: MidiaInsta = {
    codigo: 'ABC-_1',
    autor: 'usuario.exemplo',
    legenda: '',
    tiradaEm: TIRADA,
    tipo: 'post',
    arquivos: [arquivoFoto],
  };

  it('monta autor_codigo_data.ext com a data de Brasília', () => {
    assert.equal(nomeDoArquivo(midiaBase, 0, arquivoFoto), 'usuario.exemplo_ABC-_1_20261027.jpg');
  });

  it('usa o dia de Brasília: 22:30 de 27/10 (01:30 UTC de 28/10) ainda é 27/10', () => {
    const midia = { ...midiaBase, tiradaEm: segundos('2026-10-28T01:30:00Z') };
    assert.equal(nomeDoArquivo(midia, 0, arquivoFoto), 'usuario.exemplo_ABC-_1_20261027.jpg');
  });

  it('numera _01, _02, _03 quando a mídia tem vários arquivos', () => {
    const midia = { ...midiaBase, arquivos: [arquivoFoto, arquivoVideo, arquivoFoto] };
    assert.deepEqual(
      midia.arquivos.map((arquivo, indice) => nomeDoArquivo(midia, indice, arquivo)),
      [
        'usuario.exemplo_ABC-_1_20261027_01.jpg',
        'usuario.exemplo_ABC-_1_20261027_02.mp4',
        'usuario.exemplo_ABC-_1_20261027_03.jpg',
      ],
    );
  });

  it('sem data da mídia usa 00000000', () => {
    assert.equal(nomeDoArquivo({ ...midiaBase, tiradaEm: 0 }, 0, arquivoFoto), 'usuario.exemplo_ABC-_1_00000000.jpg');
  });

  it('tira barras e pontos repetidos do autor e do código', () => {
    const midia = { ...midiaBase, autor: '../etc/conta', codigo: 'a\\b/c' };
    assert.equal(nomeDoArquivo(midia, 0, arquivoFoto), 'etcconta_abc_20261027.jpg');
  });

  it('sem autor usa sem-autor', () => {
    assert.equal(nomeDoArquivo({ ...midiaBase, autor: '' }, 0, arquivoFoto), 'sem-autor_ABC-_1_20261027.jpg');
  });
});

// ---------- Serviço de download (baixar-servico.ts), com API e disco falsos ----------

interface Gravacao {
  url: string;
  caminho: string;
  contaId: string;
}

interface OpcoesFalso {
  /** Respostas da API pelo caminho pedido. Caminho sem resposta vira 404. */
  respostas?: Record<string, unknown>;
  /** Número da gravação de arquivo que deve falhar (1 = a primeira). */
  falhaNaGravacao?: number;
  historicoInicial?: RegistroDownload[];
  /** A conta ainda existe? Padrão: sim. */
  contaExiste?: () => boolean;
}

interface Falso {
  deps: DepsBaixar;
  chamadas: string[];
  gravacoes: Gravacao[];
  /** Cada vez que o histórico foi gravado (a lista inteira, depois de acrescentar e cortar). */
  gravacoesHistorico: RegistroDownload[][];
  /** Registros pedidos ao acrescentar, na ordem. Um por download. */
  pedidosDeHistorico: RegistroDownload[];
  historicoAtual(): RegistroDownload[];
}

function falso(opcoes: OpcoesFalso = {}): Falso {
  const chamadas: string[] = [];
  const gravacoes: Gravacao[] = [];
  const gravacoesHistorico: RegistroDownload[][] = [];
  const pedidosDeHistorico: RegistroDownload[] = [];
  const respostas = opcoes.respostas ?? {};
  let historico: RegistroDownload[] = [...(opcoes.historicoInicial ?? [])];
  let tentativas = 0;
  let contador = 0;

  const cliente: ClienteApi = {
    async obter(caminho: string): Promise<RespostaApi> {
      chamadas.push(caminho);
      if (!(caminho in respostas)) return { status: 404, json: { message: 'Not found' } };
      return { status: 200, json: respostas[caminho] };
    },
  };

  const deps: DepsBaixar = {
    cliente: () => cliente,
    async gravarArquivo(url, caminho, contaId) {
      tentativas += 1;
      if (tentativas === opcoes.falhaNaGravacao) throw new Error('rede caiu');
      gravacoes.push({ url, caminho, contaId });
    },
    async pastaDaConta() {
      return PASTA;
    },
    async lerHistorico() {
      return [...historico];
    },
    async acrescentarHistorico(_contaId, registro) {
      pedidosDeHistorico.push(registro);
      historico = [registro, ...historico].slice(0, LIMITE_HISTORICO);
      gravacoesHistorico.push(historico);
      return [...historico];
    },
    contaExiste: opcoes.contaExiste,
    agora: () => new Date('2026-10-27T15:00:00Z'),
    novoId: () => `r${++contador}`,
    juntar: (...partes) => partes.join('/'),
  };

  return { deps, chamadas, gravacoes, gravacoesHistorico, pedidosDeHistorico, historicoAtual: () => historico };
}

function registroFalso(indice: number): RegistroDownload {
  return {
    id: `h${indice}`,
    contaId: CONTA,
    em: new Date(Date.UTC(2026, 0, 1) + indice * 60_000).toISOString(),
    autor: 'jorge',
    codigo: `C${indice}`,
    arquivos: [],
    pasta: PASTA,
  };
}

describe('criarServicoBaixar', () => {
  it('legenda vai para um .txt com o nome da mídia, na pasta do @', async () => {
    const f = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const textos: { caminho: string; texto: string }[] = [];
    f.deps.gravarTexto = async (caminho, texto) => {
      textos.push({ caminho, texto });
    };
    await criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.deepEqual(textos, [{ caminho: `${PASTA}/jorge/jorge_ABC123_20261027.txt`, texto: 'Oi' }]);
  });

  it('post sem legenda não cria .txt; falha no .txt não desfaz a mídia', async () => {
    const semLegenda = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', { ...foto('foto'), caption: null })) },
    });
    let chamadas = 0;
    semLegenda.deps.gravarTexto = async () => {
      chamadas += 1;
    };
    await criarServicoBaixar(semLegenda.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.equal(chamadas, 0);

    const comFalha = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    comFalha.deps.gravarTexto = async () => {
      throw new Error('disco cheio');
    };
    const registro = await criarServicoBaixar(comFalha.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.deepEqual(registro.arquivos, [`${PASTA}/jorge/jorge_ABC123_20261027.jpg`]);
  });

  it('post com foto: grava com o nome da mídia e registra no histórico', async () => {
    const f = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const registro = await criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.deepEqual(f.gravacoes, [
      {
        url: 'https://scontent.cdninstagram.com/foto.jpg',
        caminho: `${PASTA}/jorge/jorge_ABC123_20261027.jpg`,
        contaId: CONTA,
      },
    ]);
    assert.deepEqual(registro, {
      id: 'r1',
      contaId: CONTA,
      em: '2026-10-27T15:00:00.000Z',
      autor: 'jorge',
      codigo: 'ABC123',
      arquivos: [`${PASTA}/jorge/jorge_ABC123_20261027.jpg`],
      pasta: `${PASTA}/jorge`,
    });
    assert.deepEqual(f.historicoAtual(), [registro]);
  });

  it('reel com vídeo: sai como mp4', async () => {
    const f = falso({
      respostas: { [caminhoMidia('REEL01')]: respostaMidia(itemMidia('REEL01', video('reel'))) },
    });
    await criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/reel/REEL01/');
    assert.equal(f.gravacoes[0].caminho, `${PASTA}/jorge/jorge_REEL01_20261027.mp4`);
  });

  it('carrossel de 3 arquivos grava _01, _02 e _03, na ordem', async () => {
    const f = falso({
      respostas: {
        [caminhoMidia('CAR001')]: respostaMidia(
          itemMidia('CAR001', { media_type: 8, carousel_media: [foto('a'), video('b'), foto('c')] }),
        ),
      },
    });
    const registro = await criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/CAR001/');
    assert.deepEqual(
      f.gravacoes.map((gravacao) => gravacao.caminho),
      [
        `${PASTA}/jorge/jorge_CAR001_20261027_01.jpg`,
        `${PASTA}/jorge/jorge_CAR001_20261027_02.mp4`,
        `${PASTA}/jorge/jorge_CAR001_20261027_03.jpg`,
      ],
    );
    assert.equal(registro.arquivos.length, 3);
  });

  it('story: pede o perfil para achar o id numérico, depois o story', async () => {
    const f = falso({
      respostas: {
        [CAMINHOS_API.perfil('jorge')]: { data: { user: { id: '1234567890', username: 'jorge' } }, status: 'ok' },
        [CAMINHOS_API.stories('1234567890')]: {
          reels_media: [
            {
              user: { username: 'jorge' },
              items: [
                {
                  pk: '3222',
                  id: '3222_1234567890',
                  media_type: 2,
                  taken_at: TIRADA,
                  video_versions: [{ width: 720, height: 1280, url: 'https://video.cdninstagram.com/story.mp4' }],
                },
              ],
            },
          ],
        },
      },
    });
    const registro = await criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/stories/jorge/3222/');
    assert.deepEqual(f.chamadas, [CAMINHOS_API.perfil('jorge'), CAMINHOS_API.stories('1234567890')]);
    assert.equal(registro.codigo, '3222');
    assert.deepEqual(f.gravacoes, [
      { url: 'https://video.cdninstagram.com/story.mp4', caminho: `${PASTA}/jorge/jorge_3222_20261027.mp4`, contaId: CONTA },
    ]);
  });

  it('link que não é de mídia: IG_LINK, sem falar com o Instagram', async () => {
    const f = falso();
    const erro = await capturarErro(criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://evil.com/p/ABC123/'));
    assert.equal(erro.codigo, 'IG_LINK');
    assert.deepEqual(f.chamadas, []);
    assert.deepEqual(f.gravacoes, []);
  });

  it('endereço de arquivo fora da regra: IG_URL_RECUSADA e nada é gravado', async () => {
    const f = falso({
      respostas: {
        [caminhoMidia('CAR002')]: respostaMidia(
          itemMidia('CAR002', {
            media_type: 8,
            carousel_media: [
              foto('ok'),
              { media_type: 1, image_versions2: { candidates: [{ width: 1, height: 1, url: 'https://evil.com/b.jpg' }] } },
            ],
          }),
        ),
      },
    });
    const erro = await capturarErro(criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/CAR002/'));
    assert.equal(erro.codigo, 'IG_URL_RECUSADA');
    assert.deepEqual(f.gravacoes, []);
    assert.deepEqual(f.historicoAtual(), []);
  });

  it('falha no meio do carrossel: diz quantos foram salvos e registra só os salvos', async () => {
    const f = falso({
      falhaNaGravacao: 2,
      respostas: {
        [caminhoMidia('CAR003')]: respostaMidia(
          itemMidia('CAR003', { media_type: 8, carousel_media: [foto('a'), video('b'), foto('c')] }),
        ),
      },
    });
    const erro = await capturarErro(criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/CAR003/'));
    assert.equal(erro.codigo, 'IG_DOWNLOAD_PARCIAL');
    assert.match(erro.message, /Salvei 1 de 3/);
    assert.equal(f.gravacoes.length, 1);
    assert.equal(f.historicoAtual().length, 1);
    assert.equal(f.historicoAtual()[0].arquivos.length, 1);
  });

  it('falha no primeiro arquivo: IG_DOWNLOAD_PARCIAL e nenhum histórico vazio gravado', async () => {
    const f = falso({
      falhaNaGravacao: 1,
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const erro = await capturarErro(criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/'));
    assert.equal(erro.codigo, 'IG_DOWNLOAD_PARCIAL');
    assert.match(erro.message, /Não consegui baixar nada/);
    assert.deepEqual(f.gravacoesHistorico, []);
  });

  it('baixar do que está aberto: post aberto na conta é baixado', async () => {
    const f = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const registro = await criarServicoBaixar(f.deps).baixarDoUrlAberto(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.deepEqual(registro.arquivos, [`${PASTA}/jorge/jorge_ABC123_20261027.jpg`]);
  });

  it('baixar do que está aberto: sem link de mídia vira IG_NADA_ABERTO', async () => {
    const servico = criarServicoBaixar(falso().deps);
    for (const urlAtual of [null, '', 'https://www.instagram.com/jorge/', 'https://evil.com/p/ABC123/']) {
      const erro = await capturarErro(servico.baixarDoUrlAberto(CONTA, urlAtual));
      assert.equal(erro.codigo, 'IG_NADA_ABERTO', String(urlAtual));
      assert.equal(erro.message, 'Abra um post, reel ou story na conta para baixar.');
    }
  });

  it('baixar do que está aberto com a lista de seguidores aberta: aponta para Extrair lista aberta', async () => {
    const servico = criarServicoBaixar(falso().deps);
    const erro = await capturarErro(servico.baixarDoUrlAberto(CONTA, 'https://www.instagram.com/fulano/followers/'));
    assert.equal(erro.codigo, 'IG_LISTA_ABERTA');
    assert.match(erro.message, /@fulano/);
    assert.match(erro.message, /Extrair lista aberta/);
  });

  it('cada download entra no histórico numa operação só, com o registro que foi devolvido', async () => {
    const f = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const registro = await criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.deepEqual(f.pedidosDeHistorico, [registro]);
  });

  it('conta removida antes de gravar: CONTA_NAO_ENCONTRADA, nada é gravado nem registrado', async () => {
    const f = falso({
      contaExiste: () => false,
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const erro = await capturarErro(criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/'));
    assert.equal(erro.codigo, 'CONTA_NAO_ENCONTRADA');
    assert.deepEqual(f.gravacoes, []);
    assert.deepEqual(f.pedidosDeHistorico, []);
  });

  it('conta removida no meio do carrossel: para no arquivo seguinte e não registra nada', async () => {
    const f: Falso = falso({
      contaExiste: () => f.gravacoes.length === 0,
      respostas: {
        [caminhoMidia('CAR003')]: respostaMidia(
          itemMidia('CAR003', { media_type: 8, carousel_media: [foto('a'), video('b'), foto('c')] }),
        ),
      },
    });
    const erro = await capturarErro(criarServicoBaixar(f.deps).baixarLink(CONTA, 'https://www.instagram.com/p/CAR003/'));
    assert.equal(erro.codigo, 'CONTA_NAO_ENCONTRADA');
    assert.equal(f.gravacoes.length, 1);
    assert.deepEqual(f.pedidosDeHistorico, []);
  });

  it('histórico: mais novo primeiro e no máximo 200 registros', async () => {
    const antigos = Array.from({ length: 250 }, (_, indice) => registroFalso(indice));
    const f = falso({
      historicoInicial: antigos,
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const servico = criarServicoBaixar(f.deps);

    const lista = await servico.historico(CONTA);
    assert.equal(lista.length, LIMITE_HISTORICO);
    assert.equal(lista[0].id, 'h249');
    assert.equal(lista[LIMITE_HISTORICO - 1].id, 'h50');

    // Um download novo entra na frente e o histórico guardado continua no limite.
    await servico.baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.equal(f.historicoAtual().length, LIMITE_HISTORICO);
    assert.equal(f.historicoAtual()[0].id, 'r1');
  });

  it('mesmo arquivo enquanto o primeiro download roda: o pedido seguinte é recusado e o primeiro termina', { timeout: 5000 }, async () => {
    const f = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    let gravando: () => void = () => undefined;
    const emGravacao = new Promise<void>((resolver) => {
      gravando = () => resolver();
    });
    let soltar: () => void = () => undefined;
    const liberado = new Promise<void>((resolver) => {
      soltar = () => resolver();
    });
    const servico = criarServicoBaixar({
      ...f.deps,
      async gravarArquivo() {
        gravando();
        await liberado;
      },
    });

    const primeiro = servico.baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    await emGravacao;
    // Mesmo post pelo link de reel: é o mesmo arquivo, então a trava é pelo código da mídia, não pelo tipo de link.
    const erro = await capturarErro(servico.baixarLink(CONTA, 'https://www.instagram.com/reel/ABC123/'));
    assert.equal(erro.codigo, 'IG_JA_BAIXANDO');
    assert.equal(erro.message, 'Este arquivo já está sendo baixado. Espere terminar.');

    soltar();
    const registro = await primeiro;
    assert.equal(registro.arquivos.length, 1);
  });

  it('depois que o download termina, o mesmo arquivo pode ser pedido de novo', async () => {
    const f = falso({
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const servico = criarServicoBaixar(f.deps);
    await servico.baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    const novo = await servico.baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.equal(novo.arquivos.length, 1);
    assert.equal(f.historicoAtual().length, 2);
  });

  it('download que falha também solta a trava: o pedido seguinte é aceito', async () => {
    const f = falso({
      falhaNaGravacao: 1,
      respostas: { [caminhoMidia('ABC123')]: respostaMidia(itemMidia('ABC123', foto('foto'))) },
    });
    const servico = criarServicoBaixar(f.deps);
    const erro = await capturarErro(servico.baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/'));
    assert.equal(erro.codigo, 'IG_DOWNLOAD_PARCIAL');
    const registro = await servico.baixarLink(CONTA, 'https://www.instagram.com/p/ABC123/');
    assert.equal(registro.arquivos.length, 1);
  });
});

describe('links de compartilhar (/share/)', () => {
  it('não viram post nem reel de um usuário "share", e não mostram o Baixar', () => {
    assert.equal(lerLink('https://www.instagram.com/share/reel/BAbc123xyz/'), null);
    assert.equal(lerLink('https://www.instagram.com/share/p/BAbc123xyz/'), null);
    assert.equal(ehRotaDeMidia('/share/reel/BAbc123xyz/'), false);
    assert.notEqual(lerLink('https://www.instagram.com/fulano/reel/ABC123/'), null);
  });
});
