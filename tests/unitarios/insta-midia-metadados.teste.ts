import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { leitorDeBuffer, lerMedidasDeImagem, lerMetadadosDeVideo } from '../../src/insta/nucleo/midia-metadados';

/** PNG mínimo: assinatura e o bloco IHDR com largura e altura. */
function png(largura: number, altura: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(largura, 16);
  bytes.writeUInt32BE(altura, 20);
  return bytes;
}

/** JPEG mínimo: marcador SOI, um segmento APP1 com EXIF de orientação (opcional) e o SOF0 com as medidas. */
function jpeg(largura: number, altura: number, orientacao?: number): Buffer {
  const partes: Buffer[] = [Buffer.from([0xff, 0xd8])];
  if (orientacao !== undefined) {
    // TIFF em little-endian: cabeçalho, IFD0 no byte 8 e uma entrada (tag 0x0112, tipo SHORT, um valor).
    const tiff = Buffer.alloc(26);
    tiff.write('II', 0, 'latin1');
    tiff.writeUInt16LE(42, 2);
    tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(1, 8);
    tiff.writeUInt16LE(0x0112, 10);
    tiff.writeUInt16LE(3, 12);
    tiff.writeUInt32LE(1, 14);
    tiff.writeUInt16LE(orientacao, 18);
    tiff.writeUInt32LE(0, 22);
    const corpo = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const cabecalho = Buffer.alloc(4);
    cabecalho[0] = 0xff;
    cabecalho[1] = 0xe1;
    cabecalho.writeUInt16BE(corpo.length + 2, 2);
    partes.push(cabecalho, corpo);
  }
  const sof = Buffer.alloc(13);
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof.writeUInt16BE(11, 2);
  sof[4] = 8;
  sof.writeUInt16BE(altura, 5);
  sof.writeUInt16BE(largura, 7);
  sof[9] = 1;
  sof[10] = 1;
  sof[11] = 0x11;
  partes.push(sof);
  return Buffer.concat(partes);
}

/** WEBP com o primeiro bloco do tipo pedido ('VP8X', 'VP8L' ou 'VP8 ') e as medidas gravadas do jeito que o formato manda. */
function webp(tipo: 'VP8X' | 'VP8L' | 'VP8 ', largura: number, altura: number): Buffer {
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(22, 4);
  bytes.write('WEBP', 8, 'latin1');
  bytes.write(tipo, 12, 'latin1');
  bytes.writeUInt32LE(10, 16);
  if (tipo === 'VP8X') {
    bytes.writeUIntLE(largura - 1, 24, 3);
    bytes.writeUIntLE(altura - 1, 27, 3);
  } else if (tipo === 'VP8L') {
    bytes[20] = 0x2f;
    const valor = (largura - 1) | ((altura - 1) << 14);
    bytes[21] = valor & 0xff;
    bytes[22] = (valor >>> 8) & 0xff;
    bytes[23] = (valor >>> 16) & 0xff;
    bytes[24] = (valor >>> 24) & 0xff;
  } else {
    bytes[23] = 0x9d;
    bytes[24] = 0x01;
    bytes[25] = 0x2a;
    bytes.writeUInt16LE(largura, 26);
    bytes.writeUInt16LE(altura, 28);
  }
  return bytes;
}

/** Caixa do formato ISO de mídia: tamanho, tipo de quatro letras e conteúdo. */
function caixa(tipo: string, ...partes: Buffer[]): Buffer {
  const corpo = Buffer.concat(partes);
  const cabecalho = Buffer.alloc(8);
  cabecalho.writeUInt32BE(8 + corpo.length, 0);
  cabecalho.write(tipo, 4, 'latin1');
  return Buffer.concat([cabecalho, corpo]);
}

/** mvhd na versão 0: escala de tempo (unidades por segundo) e duração nessa escala. */
function mvhd(escala: number, duracao: number): Buffer {
  const corpo = Buffer.alloc(100);
  corpo.writeUInt32BE(escala, 12);
  corpo.writeUInt32BE(duracao, 16);
  return caixa('mvhd', corpo);
}

/** tkhd na versão 0: largura e altura em 16.16 e a matriz de rotação (a e d zerados = vídeo girado em 90 graus). */
function tkhd(largura: number, altura: number, girado: boolean): Buffer {
  const corpo = Buffer.alloc(84);
  if (girado) {
    corpo.writeInt32BE(0, 40);
    corpo.writeInt32BE(65536, 44);
    corpo.writeInt32BE(-65536, 52);
    corpo.writeInt32BE(0, 56);
  } else {
    corpo.writeInt32BE(65536, 40);
    corpo.writeInt32BE(65536, 56);
  }
  corpo.writeUInt32BE(largura * 65536, 76);
  corpo.writeUInt32BE(altura * 65536, 80);
  return caixa('tkhd', corpo);
}

function hdlr(tipo: 'vide' | 'soun'): Buffer {
  const corpo = Buffer.alloc(24);
  corpo.write(tipo, 8, 'latin1');
  return caixa('hdlr', corpo);
}

/** stsd com uma entrada cujo formato é o codec (avc1 = H.264, mp4a = AAC). */
function stsd(codec: string): Buffer {
  const corpo = Buffer.alloc(8);
  corpo.writeUInt32BE(1, 4);
  const entrada = Buffer.alloc(16);
  entrada.writeUInt32BE(16, 0);
  entrada.write(codec, 4, 'latin1');
  return caixa('stsd', corpo, entrada);
}

function trilha(tipo: 'vide' | 'soun', codec: string, dimensoes?: { largura: number; altura: number; girado: boolean }): Buffer {
  const partes: Buffer[] = [];
  if (dimensoes !== undefined) partes.push(tkhd(dimensoes.largura, dimensoes.altura, dimensoes.girado));
  partes.push(caixa('mdia', caixa('mdhd', Buffer.alloc(24)), hdlr(tipo), caixa('minf', caixa('stbl', stsd(codec)))));
  return caixa('trak', ...partes);
}

/** MP4 com o índice (moov) depois do bloco de dados, como as câmeras gravam. */
function mp4(largura: number, altura: number, girado: boolean, codecVideo = 'avc1', comAudio = true): Buffer {
  const ftyp = caixa('ftyp', Buffer.from('isom0000isommp41', 'latin1'));
  const dados = caixa('mdat', Buffer.alloc(4000, 7));
  const pistas = [trilha('vide', codecVideo, { largura, altura, girado })];
  if (comAudio) pistas.push(trilha('soun', 'mp4a'));
  const moov = caixa('moov', mvhd(1000, 90_000), ...pistas);
  return Buffer.concat([ftyp, dados, moov]);
}

describe('Publicar: medidas de fotos pelo cabeçalho', () => {
  it('lê largura e altura de PNG', () => {
    assert.deepEqual(lerMedidasDeImagem(png(1080, 1350)), { largura: 1080, altura: 1350 });
  });

  it('lê largura e altura de JPEG sem orientação', () => {
    assert.deepEqual(lerMedidasDeImagem(jpeg(1920, 1080)), { largura: 1920, altura: 1080 });
  });

  it('JPEG com orientação de 90 graus sai com largura e altura trocadas (foto de celular em pé)', () => {
    assert.deepEqual(lerMedidasDeImagem(jpeg(4032, 3024, 6)), { largura: 3024, altura: 4032 });
  });

  it('JPEG com orientação normal (1) não é trocado', () => {
    assert.deepEqual(lerMedidasDeImagem(jpeg(1080, 1920, 1)), { largura: 1080, altura: 1920 });
  });

  it('lê WEBP nos três formatos: estendido (VP8X), sem perdas (VP8L) e com perdas (VP8)', () => {
    assert.deepEqual(lerMedidasDeImagem(webp('VP8X', 1080, 1920)), { largura: 1080, altura: 1920 });
    assert.deepEqual(lerMedidasDeImagem(webp('VP8L', 1080, 1920)), { largura: 1080, altura: 1920 });
    assert.deepEqual(lerMedidasDeImagem(webp('VP8 ', 1080, 1920)), { largura: 1080, altura: 1920 });
  });

  it('formato desconhecido, bytes cortados ou arquivo vazio devolvem null, sem lançar erro', () => {
    assert.equal(lerMedidasDeImagem(Buffer.from('texto qualquer, não é imagem')), null);
    assert.equal(lerMedidasDeImagem(Buffer.alloc(0)), null);
    assert.equal(lerMedidasDeImagem(png(1080, 1350).subarray(0, 20)), null);
  });
});

describe('Publicar: duração, medidas e codecs de vídeo (MP4 e MOV)', () => {
  it('lê duração, codecs e medidas, e gira o vídeo gravado de lado para ficar em pé', async () => {
    const metadados = await lerMetadadosDeVideo(leitorDeBuffer(mp4(1920, 1080, true)));
    assert.deepEqual(metadados, { largura: 1080, altura: 1920, duracaoSegundos: 90, codecVideo: 'avc1', codecAudio: 'mp4a' });
  });

  it('vídeo na horizontal (sem rotação) mantém as medidas', async () => {
    const metadados = await lerMetadadosDeVideo(leitorDeBuffer(mp4(1920, 1080, false)));
    assert.equal(metadados.largura, 1920);
    assert.equal(metadados.altura, 1080);
  });

  it('informa o codec de vídeo diferente de H.264 e sem áudio como nulo', async () => {
    const metadados = await lerMetadadosDeVideo(leitorDeBuffer(mp4(1080, 1920, false, 'hvc1', false)));
    assert.equal(metadados.codecVideo, 'hvc1');
    assert.equal(metadados.codecAudio, null);
  });

  it('arquivo sem o índice (moov) ou cortado devolve tudo nulo, sem lançar erro', async () => {
    const semIndice = caixa('ftyp', Buffer.from('isom0000', 'latin1'));
    assert.deepEqual(await lerMetadadosDeVideo(leitorDeBuffer(semIndice)), {
      largura: null,
      altura: null,
      duracaoSegundos: null,
      codecVideo: null,
      codecAudio: null,
    });
    const cortado = mp4(1080, 1920, false).subarray(0, 4200);
    const metadados = await lerMetadadosDeVideo(leitorDeBuffer(cortado));
    assert.equal(metadados.duracaoSegundos, null);
  });
});
