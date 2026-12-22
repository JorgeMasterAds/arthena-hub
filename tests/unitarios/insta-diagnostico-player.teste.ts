import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  INTERVALO_DIAGNOSTICO_BARRA_MS,
  podeRegistrarDiagnostico,
  tipoDeFundo,
  tokenSeguro,
} from '../../src/insta/nucleo/player-regras';
import {
  apararLinhas,
  formatarLinhaDiagnosticoBarra,
  LINHAS_MAXIMAS_DO_DIAGNOSTICO,
  registrarDiagnosticoDaBarra,
} from '../../src/insta/principal/diagnostico-player';

/** 28/10/2026 14:02 em Brasília (17:02 UTC). */
const AGORA = new Date('2026-10-28T17:02:00.000Z');

/** Leitura do jeito que a página manda (DiagnosticoBarra). */
function leitura(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    videos: 3,
    alvo: 1,
    escolhido: -1,
    janela: { largura: 1280, altura: 720 },
    caixa: { largura: 380, altura: 168 },
    motivo: 'pontos-cobertos',
    pontos: [
      { tag: 'DIV', role: '-', testid: '-', fundo: 'gradiente', alfa: 0.6, opacidade: 1, pointerEvents: 'auto', niveis: 2 },
      null,
      { tag: 'SPAN', role: 'button', testid: 'video-sound', fundo: 'nenhum', alfa: 0, opacidade: 1, pointerEvents: 'auto', niveis: 1 },
    ],
    ...extra,
  };
}

describe('formatarLinhaDiagnosticoBarra', () => {
  it('monta uma linha com data de Brasília, contagens, tamanhos, motivo e os três pontos', () => {
    assert.equal(
      formatarLinhaDiagnosticoBarra(leitura(), AGORA),
      '28/10/2026 14:02 | videos 3 | alvo 1 | escolhido -1 | janela 1280x720 | caixa 380x168 | motivo pontos-cobertos | P1 DIV role=- testid=- fundo=gradiente alfa=0.6 opac=1 ptr=auto niveis=2 | P2 vazio | P3 SPAN role=button testid=video-sound fundo=nenhum alfa=0 opac=1 ptr=auto niveis=1'
    );
  });

  it('ponto coberto por uma camada leva "cobre" com caixa, deslocamento do canto e se a camada é decorativa', () => {
    const linha =
      formatarLinhaDiagnosticoBarra(
        leitura({
          pontos: [
            {
              tag: 'DIV', role: 'button', testid: '-', fundo: 'gradiente', alfa: 0, opacidade: 1, pointerEvents: 'auto', niveis: 8,
              cobertura: { largura: 527, altura: 941, difX: 0, difY: 0, decorativa: true },
            },
            null,
            {
              tag: 'DIV', role: '-', testid: '-', fundo: 'nenhum', alfa: 1, opacidade: 1, pointerEvents: 'auto', niveis: 9,
              cobertura: { largura: 200, altura: 60, difX: -12, difY: 540, decorativa: false },
            },
          ],
        }),
        AGORA
      ) ?? '';
    assert.ok(
      linha.includes('P1 DIV role=button testid=- fundo=gradiente alfa=0 opac=1 ptr=auto niveis=8 cobre 527x941 dif 0,0 dec=sim |'),
      linha
    );
    assert.ok(
      linha.includes('P3 DIV role=- testid=- fundo=nenhum alfa=1 opac=1 ptr=auto niveis=9 cobre 200x60 dif -12,540 dec=nao'),
      linha
    );
  });

  it('dado que não é objeto não gera linha', () => {
    assert.equal(formatarLinhaDiagnosticoBarra('texto', AGORA), null);
    assert.equal(formatarLinhaDiagnosticoBarra(null, AGORA), null);
    assert.equal(formatarLinhaDiagnosticoBarra([1, 2], AGORA), null);
  });

  it('não leva texto, endereço, href, rótulo nem nome de conta', () => {
    const linha = formatarLinhaDiagnosticoBarra(
      leitura({
        href: 'https://www.instagram.com/ana.silva/',
        texto: 'Ana Silva',
        motivo: 'https://www.instagram.com/ana',
        pontos: [
          {
            tag: 'DIV<img src=x>',
            role: 'https://www.instagram.com/ana',
            testid: 'Ana Silva',
            fundo: 'url("https://cdn.exemplo/x.jpg")',
            alfa: Number.NaN,
            opacidade: 1,
            pointerEvents: 'auto',
            niveis: 2,
            aria: 'Curtir',
          },
          null,
          null,
        ],
      }),
      AGORA
    );
    assert.notEqual(linha, null);
    for (const proibido of ['instagram', 'https', 'cdn', 'src=', 'Ana', 'ana.silva', 'Curtir', 'texto']) {
      assert.equal(linha?.includes(proibido), false, `a linha não pode conter "${proibido}"`);
    }
    assert.match(linha ?? '', /\| motivo \? \| P1 - role=- testid=- fundo=\? alfa=\? opac=1 ptr=auto niveis=2 \| P2 vazio \| P3 vazio$/);
  });

  it('valor fora do esperado vira "?" (número ou lista) ou "-" (palavra)', () => {
    const linha = formatarLinhaDiagnosticoBarra(leitura({ escolhido: 'abc', motivo: 'algo novo' }), AGORA) ?? '';
    assert.match(linha, /\| escolhido \? \| janela /);
    assert.match(linha, /\| motivo \? \| /);
  });
});

describe('apararLinhas', () => {
  it('mantém as últimas linhas, até o limite de 200', () => {
    assert.equal(LINHAS_MAXIMAS_DO_DIAGNOSTICO, 200);
    const linhas = Array.from({ length: LINHAS_MAXIMAS_DO_DIAGNOSTICO + 5 }, (_, i) => `linha ${i}`);
    const mantidas = apararLinhas(linhas);
    assert.equal(mantidas.length, 200);
    assert.equal(mantidas[0], 'linha 5');
    assert.equal(mantidas[199], 'linha 204');
  });

  it('abaixo do limite, devolve tudo', () => {
    assert.deepEqual(apararLinhas(['a', 'b']), ['a', 'b']);
  });
});

describe('registrarDiagnosticoDaBarra', () => {
  it('grava em diagnostico/player-barra.txt e mantém só as 200 linhas mais recentes', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'arthena-diagnostico-player-'));
    try {
      const gravacoes: Array<Promise<void>> = [];
      for (let videos = 0; videos < 203; videos++) {
        gravacoes.push(registrarDiagnosticoDaBarra(pasta, leitura({ videos }), AGORA));
      }
      await Promise.all(gravacoes);
      const texto = await readFile(join(pasta, 'diagnostico', 'player-barra.txt'), 'utf8');
      const linhas = texto.split('\r\n').filter((linha) => linha !== '');
      assert.equal(linhas.length, 200);
      assert.match(linhas[0], /\| videos 3 \|/);
      assert.match(linhas[199], /\| videos 202 \|/);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });

  it('dado inválido não cria o arquivo', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'arthena-diagnostico-player-'));
    try {
      await registrarDiagnosticoDaBarra(pasta, 'lixo', AGORA);
      await assert.rejects(readFile(join(pasta, 'diagnostico', 'player-barra.txt'), 'utf8'));
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });
});

describe('podeRegistrarDiagnostico: um diagnóstico a cada 30 s', () => {
  it('o intervalo é de 30 s', () => {
    assert.equal(INTERVALO_DIAGNOSTICO_BARRA_MS, 30000);
  });

  it('sem diagnóstico anterior, registra', () => {
    assert.equal(podeRegistrarDiagnostico(null, 1000000), true);
  });

  it('antes de 30 s do último, não; a partir de 30 s, sim', () => {
    assert.equal(podeRegistrarDiagnostico(1000, 1000 + 29999), false);
    assert.equal(podeRegistrarDiagnostico(1000, 1000 + 30000), true);
  });

  it('relógio que voltou para trás libera o registro', () => {
    assert.equal(podeRegistrarDiagnostico(50000, 1000), true);
  });
});

describe('tipoDeFundo', () => {
  it('nenhum, degradê ou imagem, pelo texto que o navegador devolve', () => {
    assert.equal(tipoDeFundo('none'), 'nenhum');
    assert.equal(tipoDeFundo(''), 'nenhum');
    assert.equal(tipoDeFundo('linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.6))'), 'gradiente');
    assert.equal(tipoDeFundo('radial-gradient(circle, #000 0%, transparent 70%)'), 'gradiente');
    assert.equal(tipoDeFundo('url("https://cdn.exemplo/x.jpg")'), 'imagem');
  });
});

describe('tokenSeguro', () => {
  it('aceita palavra curta (letras, dígitos, _ e -) e troca o resto por "-"', () => {
    assert.equal(tokenSeguro('DIV'), 'DIV');
    assert.equal(tokenSeguro('video-sound'), 'video-sound');
    assert.equal(tokenSeguro('a'.repeat(40)), 'a'.repeat(40));
    assert.equal(tokenSeguro('a'.repeat(41)), '-');
    assert.equal(tokenSeguro('a b'), '-');
    assert.equal(tokenSeguro('https://www.instagram.com'), '-');
    assert.equal(tokenSeguro('1abc'), '-');
    assert.equal(tokenSeguro(''), '-');
    assert.equal(tokenSeguro(null), '-');
    assert.equal(tokenSeguro(undefined), '-');
  });
});
