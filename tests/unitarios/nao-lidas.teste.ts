import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { describe, it } from 'node:test';
import {
  LIMITE_CONTAGEM,
  combinarContagem,
  decidirNotificacao,
  descreverNaoLidas,
  gerarPngDoNumero,
  lerContagemDoTitulo,
  lerQuantidadeDaPagina,
  rotuloDoBadge,
  totalDasContas,
} from '../../src/desktop/nao-lidas';

const TABELA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

/** CRC-32 independente da implementação do app: confere os blocos do PNG gerado. */
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = TABELA_CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface BlocoPng {
  tipo: string;
  dados: Buffer;
  crcOk: boolean;
}

function lerBlocos(png: Buffer): BlocoPng[] {
  const blocos: BlocoPng[] = [];
  let posicao = 8;
  while (posicao < png.length) {
    const tamanho = png.readUInt32BE(posicao);
    const tipo = png.subarray(posicao + 4, posicao + 8).toString('ascii');
    const dados = png.subarray(posicao + 8, posicao + 8 + tamanho);
    const crcEsperado = png.readUInt32BE(posicao + 8 + tamanho);
    blocos.push({ tipo, dados, crcOk: crc32(Buffer.concat([Buffer.from(tipo, 'ascii'), dados])) === crcEsperado });
    posicao += 12 + tamanho;
  }
  return blocos;
}

/** Pixels RGBA (32x32) do IDAT, sem o byte de filtro de cada linha. */
function pixelsDoPng(png: Buffer): Buffer {
  const idat = lerBlocos(png).find((bloco) => bloco.tipo === 'IDAT');
  assert.ok(idat, 'o PNG precisa ter um bloco IDAT');
  const bruto = inflateSync(idat.dados);
  const pixels = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    bruto.copy(pixels, y * 128, y * 129 + 1, y * 129 + 129);
  }
  return pixels;
}

describe('lerContagemDoTitulo', () => {
  it('lê o número entre parênteses no começo do título', () => {
    assert.equal(lerContagemDoTitulo('(3) WhatsApp'), 3);
    assert.equal(lerContagemDoTitulo('(12) WhatsApp'), 12);
  });

  it('devolve 0 quando o título não tem o prefixo', () => {
    assert.equal(lerContagemDoTitulo('WhatsApp'), 0);
    assert.equal(lerContagemDoTitulo('Conversa (3) WhatsApp'), 0);
    assert.equal(lerContagemDoTitulo(''), 0);
  });

  it('aceita zero e recusa parênteses sem número', () => {
    assert.equal(lerContagemDoTitulo('(0) WhatsApp'), 0);
    assert.equal(lerContagemDoTitulo('(x) WhatsApp'), 0);
  });

  it('corta números acima do limite', () => {
    assert.equal(lerContagemDoTitulo(`(${'9'.repeat(30)}) WhatsApp`), LIMITE_CONTAGEM);
  });

  it('devolve 0 para valor que não é texto', () => {
    assert.equal(lerContagemDoTitulo(undefined as unknown as string), 0);
  });
});

describe('combinarContagem', () => {
  it('usa o maior dos dois valores', () => {
    assert.equal(combinarContagem(3, 5), 5);
    assert.equal(combinarContagem(7, 2), 7);
    assert.equal(combinarContagem(0, 0), 0);
  });

  it('trata valor negativo, NaN e infinito como zero', () => {
    assert.equal(combinarContagem(-4, Number.NaN), 0);
    assert.equal(combinarContagem(Number.POSITIVE_INFINITY, 2), 2);
  });
});

describe('totalDasContas', () => {
  it('soma as contas', () => {
    assert.equal(totalDasContas({ a: 2, b: 3 }), 5);
    assert.equal(totalDasContas({}), 0);
  });

  it('ignora valores inválidos na soma', () => {
    assert.equal(totalDasContas({ a: 4, b: -1, c: Number.NaN }), 4);
  });
});

describe('rotuloDoBadge', () => {
  it('mostra o número até 99', () => {
    assert.equal(rotuloDoBadge(0), '0');
    assert.equal(rotuloDoBadge(5), '5');
    assert.equal(rotuloDoBadge(99), '99');
  });

  it('mostra 99+ acima de 99', () => {
    assert.equal(rotuloDoBadge(100), '99+');
    assert.equal(rotuloDoBadge(1000), '99+');
  });

  it('trata negativo e NaN como 0', () => {
    assert.equal(rotuloDoBadge(-3), '0');
    assert.equal(rotuloDoBadge(Number.NaN), '0');
  });
});

describe('descreverNaoLidas', () => {
  it('usa o singular só para uma mensagem', () => {
    assert.equal(descreverNaoLidas(1), '1 mensagem não lida');
    assert.equal(descreverNaoLidas(5), '5 mensagens não lidas');
  });
});

describe('lerQuantidadeDaPagina', () => {
  it('aceita inteiro entre 0 e o limite', () => {
    assert.equal(lerQuantidadeDaPagina({ quantidade: 3 }), 3);
    assert.equal(lerQuantidadeDaPagina({ quantidade: 0 }), 0);
    assert.equal(lerQuantidadeDaPagina({ quantidade: LIMITE_CONTAGEM }), LIMITE_CONTAGEM);
  });

  it('recusa qualquer valor que não seja inteiro no intervalo', () => {
    assert.equal(lerQuantidadeDaPagina({ quantidade: -1 }), null);
    assert.equal(lerQuantidadeDaPagina({ quantidade: 1.5 }), null);
    assert.equal(lerQuantidadeDaPagina({ quantidade: '3' }), null);
    assert.equal(lerQuantidadeDaPagina({ quantidade: Number.NaN }), null);
    assert.equal(lerQuantidadeDaPagina({ quantidade: LIMITE_CONTAGEM + 1 }), null);
    assert.equal(lerQuantidadeDaPagina({}), null);
    assert.equal(lerQuantidadeDaPagina(null), null);
    assert.equal(lerQuantidadeDaPagina('texto'), null);
  });
});

describe('decidirNotificacao', () => {
  const base = { anterior: 1, atual: 2, contaAtiva: false, notificacoesDesligadas: false };

  it('notifica quando o contador aumenta em conta de segundo plano', () => {
    assert.equal(decidirNotificacao(base), true);
  });

  it('notifica a primeira mensagem (de 0 para 1)', () => {
    assert.equal(decidirNotificacao({ ...base, anterior: 0, atual: 1 }), true);
  });

  it('não notifica quando o valor fica igual ou diminui', () => {
    assert.equal(decidirNotificacao({ ...base, anterior: 2, atual: 2 }), false);
    assert.equal(decidirNotificacao({ ...base, anterior: 3, atual: 2 }), false);
  });

  it('não notifica a conta que está aberta na tela', () => {
    assert.equal(decidirNotificacao({ ...base, contaAtiva: true }), false);
  });

  it('não notifica conta com notificação desligada', () => {
    assert.equal(decidirNotificacao({ ...base, notificacoesDesligadas: true }), false);
  });
});

describe('gerarPngDoNumero', () => {
  it('gera PNG com a assinatura correta', () => {
    const png = gerarPngDoNumero(3);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it('declara 32x32 pixels, 8 bits por canal e RGBA', () => {
    const cabecalho = lerBlocos(gerarPngDoNumero(3)).find((bloco) => bloco.tipo === 'IHDR');
    assert.ok(cabecalho);
    assert.equal(cabecalho.dados.readUInt32BE(0), 32);
    assert.equal(cabecalho.dados.readUInt32BE(4), 32);
    assert.equal(cabecalho.dados[8], 8);
    assert.equal(cabecalho.dados[9], 6);
  });

  it('tem todos os blocos com CRC correto e termina com IEND', () => {
    const png = gerarPngDoNumero(42);
    const blocos = lerBlocos(png);
    assert.deepEqual(
      blocos.map((bloco) => bloco.tipo),
      ['IHDR', 'IDAT', 'IEND'],
    );
    assert.ok(blocos.every((bloco) => bloco.crcOk));
    assert.equal(png.subarray(-4).toString('hex'), 'ae426082');
  });

  it('descomprime em 32 linhas de 129 bytes, cada uma começando com filtro 0', () => {
    const idat = lerBlocos(gerarPngDoNumero(7)).find((bloco) => bloco.tipo === 'IDAT');
    assert.ok(idat);
    const bruto = inflateSync(idat.dados);
    assert.equal(bruto.length, 32 * 129);
    for (let y = 0; y < 32; y++) {
      assert.equal(bruto[y * 129], 0);
    }
  });

  it('deixa os cantos transparentes e pinta o círculo de verde', () => {
    const pixels = pixelsDoPng(gerarPngDoNumero(3));
    assert.equal(pixels[3], 0, 'canto superior esquerdo precisa ser transparente');
    const posicaoBorda = (16 * 32 + 2) * 4;
    assert.deepEqual([...pixels.subarray(posicaoBorda, posicaoBorda + 4)], [18, 140, 126, 255]);
  });

  it('escreve o número em branco por cima do círculo', () => {
    const pixels = pixelsDoPng(gerarPngDoNumero(3));
    let brancos = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 255 && pixels[i + 1] === 255 && pixels[i + 2] === 255 && pixels[i + 3] === 255) {
        brancos++;
      }
    }
    assert.ok(brancos > 0, 'o número precisa aparecer em branco');
  });

  it('é determinístico e muda quando o número muda', () => {
    assert.ok(gerarPngDoNumero(4).equals(gerarPngDoNumero(4)));
    assert.equal(gerarPngDoNumero(1).equals(gerarPngDoNumero(2)), false);
  });

  it('mostra 99+ para qualquer valor acima de 99', () => {
    assert.ok(gerarPngDoNumero(100).equals(gerarPngDoNumero(5000)));
    assert.equal(gerarPngDoNumero(99).equals(gerarPngDoNumero(100)), false);
  });
});
