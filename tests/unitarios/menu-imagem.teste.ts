import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decodificarDataUrl,
  extensaoDaImagem,
  lerPontoDaImagem,
  nomeDaImagem,
  scriptLerImagem,
  tipoDeImagem,
} from '../../src/desktop/menu-imagem';

describe('tipoDeImagem', () => {
  it('reconhece imagem e canvas e ignora o resto', () => {
    assert.equal(tipoDeImagem('image'), 'imagem');
    assert.equal(tipoDeImagem('canvas'), 'canvas');
    assert.equal(tipoDeImagem('none'), null);
    assert.equal(tipoDeImagem('video'), null);
  });
});

describe('extensaoDaImagem', () => {
  it('reconhece o formato pelos primeiros bytes', () => {
    assert.equal(extensaoDaImagem(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), ''), 'png');
    assert.equal(extensaoDaImagem(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), ''), 'jpg');
    assert.equal(extensaoDaImagem(Buffer.from('GIF89a', 'ascii'), ''), 'gif');
    assert.equal(extensaoDaImagem(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]), ''), 'webp');
    assert.equal(extensaoDaImagem(Buffer.from('BM', 'ascii'), ''), 'bmp');
  });

  it('usa o tipo MIME quando os bytes não mostram o formato, e PNG por último', () => {
    assert.equal(extensaoDaImagem(Buffer.from([1, 2, 3]), 'image/jpeg; charset=binary'), 'jpg');
    assert.equal(extensaoDaImagem(Buffer.from([1, 2, 3]), 'image/webp'), 'webp');
    assert.equal(extensaoDaImagem(Buffer.from([1, 2, 3]), 'application/octet-stream'), 'png');
    assert.equal(extensaoDaImagem(Buffer.alloc(0), ''), 'png');
  });
});

describe('decodificarDataUrl', () => {
  it('lê o tipo e os bytes de um data URL em base64', () => {
    const resultado = decodificarDataUrl('data:image/png;base64,iVBORw0KGgo=');
    assert.equal(resultado?.mime, 'image/png');
    assert.deepEqual([...(resultado?.bytes ?? [])], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it('recusa texto que não é data URL em base64 ou que não traz bytes', () => {
    assert.equal(decodificarDataUrl('https://exemplo.com/imagem.png'), null);
    assert.equal(decodificarDataUrl('data:image/png,abc'), null);
    assert.equal(decodificarDataUrl('data:image/png;base64,'), null);
    assert.equal(decodificarDataUrl('data:,'), null);
  });
});

describe('nomeDaImagem', () => {
  it('monta o nome com a data e a hora de Brasília, sem caracteres que o Windows não aceita', () => {
    // 18:30 UTC é 15:30 em Brasília (UTC-3, sem horário de verão).
    assert.equal(nomeDaImagem(new Date('2026-11-11T18:30:00Z'), 'jpg'), 'Imagem WhatsApp 2026-11-11 15h30.jpg');
  });
});

describe('lerPontoDaImagem', () => {
  it('arredonda um ponto válido', () => {
    assert.deepEqual(lerPontoDaImagem({ x: 10.4, y: 20.6 }), { x: 10, y: 21 });
  });

  it('recusa coordenada fora do formato', () => {
    assert.equal(lerPontoDaImagem(null), null);
    assert.equal(lerPontoDaImagem({ x: Number.NaN, y: 1 }), null);
    assert.equal(lerPontoDaImagem({ x: -1, y: 1 }), null);
    assert.equal(lerPontoDaImagem({ x: 1, y: 20_000 }), null);
    assert.equal(lerPontoDaImagem({ x: '5', y: 1 }), null);
    assert.equal(lerPontoDaImagem({ x: 5 }), null);
  });
});

describe('scriptLerImagem', () => {
  it('leva o ponto já arredondado para a página e lê o elemento que está sob ele', () => {
    const codigo = scriptLerImagem(12.7, 34.2);
    assert.ok(codigo.includes('{"x":13,"y":34}'));
    assert.ok(codigo.includes('document.elementFromPoint(ponto.x, ponto.y)'));
  });
});
