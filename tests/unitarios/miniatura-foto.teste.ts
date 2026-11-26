import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NativeImage } from 'electron';
import { ErroApp } from '../../src/core/erros';
import {
  escolherFotoDoArquivo,
  LIMITE_BYTES_FOTO_ESCOLHIDA,
  miniaturaDaFoto,
  miniaturaDeFotoBaixada,
} from '../../src/desktop/miniatura-foto';

interface Retangulo {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RegistroDaImagem {
  crop: Retangulo[];
  resize: Array<{ width: number; height: number }>;
  toJPEG: number[];
}

/**
 * NativeImage de mentira, com só os métodos que a miniatura usa. Não precisa do Electron: o teste roda no node puro.
 * O registro guarda as chamadas, para ver o recorte, o tamanho e a qualidade pedidos.
 */
/** Pixels BGRA de um quadrado: metade preta e metade branca, ou seja, uma imagem com conteúdo. */
function duasMetades(lado: number): Buffer {
  const pixels = Buffer.alloc(lado * lado * 4, 0);
  pixels.fill(255, (lado * lado * 4) / 2);
  return pixels;
}

function imagemFalsa({ vazia = false, largura = 200, altura = 100, bitmap = duasMetades(96) } = {}): {
  imagem: NativeImage;
  registro: RegistroDaImagem;
} {
  const registro: RegistroDaImagem = { crop: [], resize: [], toJPEG: [] };
  const imagem = {
    isEmpty: () => vazia,
    getSize: () => ({ width: largura, height: altura }),
    crop(retangulo: Retangulo) {
      registro.crop.push(retangulo);
      return imagem;
    },
    resize(tamanho: { width: number; height: number }) {
      registro.resize.push(tamanho);
      return imagem;
    },
    toBitmap: () => bitmap,
    toJPEG(qualidade: number) {
      registro.toJPEG.push(qualidade);
      return Buffer.from('jpeg-falso');
    },
  };
  return { imagem: imagem as unknown as NativeImage, registro };
}

/** Dependências de mentira do seletor: o caminho escolhido, o tamanho do arquivo e a imagem que ele traria. */
function dependenciasDeTeste(opcoes: { caminho?: string | null; tamanho?: number; imagem?: NativeImage } = {}) {
  const medidos: string[] = [];
  const lidos: string[] = [];
  return {
    medidos,
    lidos,
    dependencias: {
      escolherCaminho: async () => (opcoes.caminho === undefined ? 'C:/fotos/foto.png' : opcoes.caminho),
      tamanhoDoArquivo: async (caminho: string) => {
        medidos.push(caminho);
        return opcoes.tamanho ?? 1024;
      },
      lerImagem: (caminho: string) => {
        lidos.push(caminho);
        return opcoes.imagem ?? imagemFalsa().imagem;
      },
    },
  };
}

describe('miniaturaDaFoto', () => {
  it('imagem vazia não vira miniatura, e nada é recortado', () => {
    const { imagem, registro } = imagemFalsa({ vazia: true });
    assert.equal(miniaturaDaFoto(imagem), null);
    assert.equal(registro.crop.length, 0);
  });

  it('imagem com tamanho zero não vira miniatura, mesmo sem estar marcada como vazia', () => {
    const { imagem, registro } = imagemFalsa({ largura: 0, altura: 0 });
    assert.equal(miniaturaDaFoto(imagem), null);
    assert.equal(registro.crop.length, 0);
  });

  it('imagem retangular vira quadrado de 96x96 tirado do centro, em JPEG de qualidade 85', () => {
    const { imagem, registro } = imagemFalsa({ largura: 200, altura: 100 });
    assert.equal(miniaturaDaFoto(imagem), 'data:image/jpeg;base64,anBlZy1mYWxzbw==');
    assert.deepEqual(registro.crop, [{ x: 50, y: 0, width: 100, height: 100 }]);
    assert.deepEqual(registro.resize, [{ width: 96, height: 96 }]);
    assert.deepEqual(registro.toJPEG, [85]);
  });
});

describe('miniaturaDeFotoBaixada', () => {
  it('imagem vazia não vira foto', () => {
    const { imagem, registro } = imagemFalsa({ vazia: true, largura: 150, altura: 150 });
    assert.equal(miniaturaDeFotoBaixada(imagem), null);
    assert.equal(registro.crop.length, 0);
  });

  it('imagem pequena demais (placeholder de 1 px ou miniatura de 31 px) não vira foto, e nada é recortado', () => {
    for (const lado of [1, 31]) {
      const { imagem, registro } = imagemFalsa({ largura: lado, altura: lado });
      assert.equal(miniaturaDeFotoBaixada(imagem), null);
      assert.equal(registro.crop.length, 0);
    }
  });

  it('o mínimo vale nos dois lados: 32 px de largura com 150 de altura passa; 150 de largura com 31 de altura não', () => {
    assert.equal(miniaturaDeFotoBaixada(imagemFalsa({ largura: 32, altura: 150 }).imagem), 'data:image/jpeg;base64,anBlZy1mYWxzbw==');
    assert.equal(miniaturaDeFotoBaixada(imagemFalsa({ largura: 150, altura: 31 }).imagem), null);
  });

  it('imagem de uma cor só (placeholder de carregamento) não vira foto', () => {
    const { imagem } = imagemFalsa({ largura: 150, altura: 150, bitmap: Buffer.alloc(96 * 96 * 4, 180) });
    assert.equal(miniaturaDeFotoBaixada(imagem), null);
  });

  it('foto com conteúdo vira a miniatura 96x96 do centro, em JPEG, como a miniatura comum', () => {
    const { imagem, registro } = imagemFalsa({ largura: 150, altura: 150 });
    assert.equal(miniaturaDeFotoBaixada(imagem), 'data:image/jpeg;base64,anBlZy1mYWxzbw==');
    assert.deepEqual(registro.crop, [{ x: 0, y: 0, width: 150, height: 150 }]);
    assert.deepEqual(registro.resize, [{ width: 96, height: 96 }]);
    assert.deepEqual(registro.toJPEG, [85]);
  });
});

describe('escolherFotoDoArquivo', () => {
  it('cancelar o seletor devolve null, sem medir nem ler nenhum arquivo', async () => {
    const { dependencias, medidos, lidos } = dependenciasDeTeste({ caminho: null });
    assert.equal(await escolherFotoDoArquivo(dependencias), null);
    assert.deepEqual(medidos, []);
    assert.deepEqual(lidos, []);
  });

  it('arquivo maior que 10 MB é recusado com FOTO_GRANDE antes de ser decodificado', async () => {
    const { dependencias, lidos } = dependenciasDeTeste({ tamanho: LIMITE_BYTES_FOTO_ESCOLHIDA + 1 });
    await assert.rejects(
      escolherFotoDoArquivo(dependencias),
      (erro: unknown) =>
        erro instanceof ErroApp &&
        erro.codigo === 'FOTO_GRANDE' &&
        erro.message === 'A foto passa de 10 MB. Escolha uma menor.'
    );
    assert.deepEqual(lidos, []);
  });

  it('arquivo de exatamente 10 MB ainda é aceito', async () => {
    const { dependencias, lidos } = dependenciasDeTeste({ tamanho: LIMITE_BYTES_FOTO_ESCOLHIDA });
    assert.equal(await escolherFotoDoArquivo(dependencias), 'data:image/jpeg;base64,anBlZy1mYWxzbw==');
    assert.equal(lidos.length, 1);
  });

  it('arquivo que não é PNG nem JPG (imagem vazia depois de decodificar) é recusado com FOTO_INVALIDA', async () => {
    const { dependencias } = dependenciasDeTeste({ imagem: imagemFalsa({ vazia: true }).imagem });
    await assert.rejects(
      escolherFotoDoArquivo(dependencias),
      (erro: unknown) =>
        erro instanceof ErroApp &&
        erro.codigo === 'FOTO_INVALIDA' &&
        erro.message === 'Não consegui abrir essa imagem. Escolha um arquivo PNG ou JPG.'
    );
  });

  it('imagem válida vira a miniatura de 96x96 em data URL', async () => {
    const { dependencias } = dependenciasDeTeste({ imagem: imagemFalsa({ largura: 300, altura: 300 }).imagem });
    assert.equal(await escolherFotoDoArquivo(dependencias), 'data:image/jpeg;base64,anBlZy1mYWxzbw==');
  });
});
