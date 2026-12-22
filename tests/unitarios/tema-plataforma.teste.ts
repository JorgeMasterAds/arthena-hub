import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { PlataformaConta } from '../../src/core/tipos';
import {
  aplicarPlataformaDoTema,
  lembrarPlataformaDoTema,
  lerPlataformaDoTema,
  plataformaDoTema,
} from '../../src/painel/lib/tema-plataforma';

const raiz = process.cwd();
const lerFonte = (caminho: string) => readFileSync(join(raiz, caminho), 'utf8');

type Cor = [number, number, number];
type Tokens = Record<string, string>;

/** Canais de #rrggbb, rgb() ou rgba(). Null quando o valor não é uma cor (gradiente, por exemplo). */
function canais(valor: string): Cor | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(valor.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(valor.trim());
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** Luminância relativa (WCAG 2.x). */
function luminancia(cor: Cor): number {
  const linear = (canal: number) => {
    const s = canal / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(cor[0]) + 0.7152 * linear(cor[1]) + 0.0722 * linear(cor[2]);
}

function contraste(a: Cor, b: Cor): number {
  const x = luminancia(a);
  const y = luminancia(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Cinza: os três canais quase iguais. */
const ehNeutra = (cor: Cor) => Math.max(...cor) - Math.min(...cor) <= 4;
/** Azulado: o azul passa do vermelho em mais de 4 pontos. Cinza e vinho passam; azul-marinho não. */
const ehAzulado = (cor: Cor) => cor[2] - cor[0] > 4;

/** Tokens (--nome: valor) do bloco cujo seletor é exatamente o informado. */
function tokensDo(css: string, seletor: string): Tokens {
  const inicio = css.indexOf(`${seletor} {`);
  assert.ok(inicio >= 0, `bloco ${seletor} não existe em estilos.css`);
  const corpo = css.slice(inicio + seletor.length + 2, css.indexOf('}', inicio));
  const tokens: Tokens = {};
  for (const linha of corpo.split('\n')) {
    const m = /^\s*(--[\w-]+):\s*(.+?);\s*$/.exec(linha);
    if (m) tokens[m[1]] = m[2];
  }
  return tokens;
}

function corDe(tokens: Tokens, nome: string): Cor {
  const valor = tokens[nome];
  assert.ok(valor !== undefined, `token ${nome} não definido`);
  const cor = canais(valor);
  assert.ok(cor !== null, `${nome} = ${valor} não é cor sólida`);
  return cor;
}

/** Troca um global (localStorage, document) por um stub e devolve a função que restaura o original. */
function instalarGlobal(nome: string, valor: unknown): () => void {
  const antes = Object.getOwnPropertyDescriptor(globalThis, nome);
  Object.defineProperty(globalThis, nome, { value: valor, configurable: true, writable: true });
  return () => {
    if (antes) Object.defineProperty(globalThis, nome, antes);
    else delete (globalThis as Record<string, unknown>)[nome];
  };
}

const css = lerFonte('src/painel/estilos.css');
const base = tokensDo(css, ':root');
const escuro: Record<PlataformaConta, Tokens> = {
  whatsapp: base,
  telegram: { ...base, ...tokensDo(css, ':root:not([data-tema="claro"])[data-plataforma="telegram"]') },
  instagram: { ...base, ...tokensDo(css, ':root:not([data-tema="claro"])[data-plataforma="instagram"]') },
};

const SUPERFICIES = ['--background', '--card', '--popover', '--secondary', '--muted', '--accent'];
const SUPERFICIES_DE_LEITURA = ['--background', '--card', '--popover', '--secondary', '--muted'];

describe('plataforma -> tom do painel', () => {
  it('a plataforma da conta vale; sem conta ou com valor inválido, WhatsApp', () => {
    assert.equal(plataformaDoTema(null), 'whatsapp');
    assert.equal(plataformaDoTema(undefined), 'whatsapp');
    assert.equal(plataformaDoTema({}), 'whatsapp');
    assert.equal(plataformaDoTema({ plataforma: null }), 'whatsapp');
    assert.equal(plataformaDoTema({ plataforma: 'telegram' }), 'telegram');
    assert.equal(plataformaDoTema({ plataforma: 'instagram' }), 'instagram');
    assert.equal(plataformaDoTema({ plataforma: 'xpto' as unknown as PlataformaConta }), 'whatsapp');
  });

  it('o tom guardado volta; valor guardado inválido ou armazenamento bloqueado cai no WhatsApp', () => {
    const guardados = new Map<string, string>();
    const restaurar = instalarGlobal('localStorage', {
      getItem: (chave: string) => guardados.get(chave) ?? null,
      setItem: (chave: string, valor: string) => void guardados.set(chave, valor),
    });
    try {
      assert.equal(lerPlataformaDoTema(), 'whatsapp');
      lembrarPlataformaDoTema('telegram');
      assert.equal(lerPlataformaDoTema(), 'telegram');
      for (const chave of guardados.keys()) guardados.set(chave, 'xpto');
      assert.equal(lerPlataformaDoTema(), 'whatsapp');
    } finally {
      restaurar();
    }

    const restaurarBloqueado = instalarGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
    });
    try {
      assert.equal(lerPlataformaDoTema(), 'whatsapp');
      assert.doesNotThrow(() => lembrarPlataformaDoTema('instagram'));
    } finally {
      restaurarBloqueado();
    }
  });

  it('aplicar grava data-plataforma no elemento raiz', () => {
    const dataset: Record<string, string> = {};
    const restaurar = instalarGlobal('document', { documentElement: { dataset } });
    try {
      aplicarPlataformaDoTema('instagram');
      assert.equal(dataset.plataforma, 'instagram');
      aplicarPlataformaDoTema('telegram');
      assert.equal(dataset.plataforma, 'telegram');
    } finally {
      restaurar();
    }
  });
});

describe('tokens de cor por plataforma (estilos.css)', () => {
  for (const plataforma of ['whatsapp', 'telegram', 'instagram'] as const) {
    describe(plataforma, () => {
      const tokens = escuro[plataforma];

      it('superfícies, bordas e faixa sem azul', () => {
        for (const nome of [...SUPERFICIES, '--border', '--faixa']) {
          const cor = corDe(tokens, nome);
          assert.ok(ehNeutra(cor), `${plataforma}: ${nome} = ${tokens[nome]} não é cinza`);
        }
      });

      it('texto principal e secundário com contraste AA (4,5:1) em todas as superfícies', () => {
        for (const superficie of SUPERFICIES) {
          const fundo = corDe(tokens, superficie);
          for (const texto of ['--foreground', '--muted-foreground']) {
            const razao = contraste(corDe(tokens, texto), fundo);
            assert.ok(razao >= 4.5, `${plataforma}: ${texto} sobre ${superficie} dá ${razao.toFixed(2)}`);
          }
        }
        const razaoDoDestaque = contraste(corDe(tokens, '--accent-foreground'), corDe(tokens, '--accent'));
        assert.ok(razaoDoDestaque >= 4.5, `${plataforma}: accent-foreground sobre accent dá ${razaoDoDestaque.toFixed(2)}`);
      });

      it('vermelho de texto com AA nas superfícies de leitura; no destaque (hover), pelo menos 3:1', () => {
        const vermelho = corDe(tokens, '--primary-texto');
        for (const superficie of SUPERFICIES_DE_LEITURA) {
          const razao = contraste(vermelho, corDe(tokens, superficie));
          assert.ok(razao >= 4.5, `${plataforma}: --primary-texto sobre ${superficie} dá ${razao.toFixed(2)}`);
        }
        const razaoNoDestaque = contraste(vermelho, corDe(tokens, '--accent'));
        assert.ok(razaoNoDestaque >= 3, `${plataforma}: --primary-texto sobre accent dá ${razaoNoDestaque.toFixed(2)}`);
      });
    });
  }

  it('faixa de contas com o mesmo cinza-preto nas três plataformas', () => {
    assert.equal(base['--faixa'], '#0e0e0e');
    assert.equal(escuro.telegram['--faixa'], base['--faixa']);
    assert.equal(escuro.instagram['--faixa'], base['--faixa']);
  });

  it('acentos mantidos: vermelho, verde e aviso', () => {
    const vermelho = corDe(base, '--primary');
    assert.ok(vermelho[0] > vermelho[1] + 100 && vermelho[0] > vermelho[2] + 100, 'primary deixou de ser vermelho');
    const verde = corDe(base, '--success');
    assert.ok(verde[1] > verde[0] && verde[1] > verde[2], 'success deixou de ser verde');
    const aviso = corDe(base, '--destructive');
    assert.ok(aviso[0] > aviso[1] + 100, 'destructive deixou de ser vermelho');
  });

  it('tema claro sem azul (brilhos, luzes, barras de rolagem, vidro e textos)', () => {
    const claro = tokensDo(css, ':root[data-tema="claro"]');
    const nomes = [
      '--background', '--card', '--popover', '--secondary', '--muted', '--accent', '--border', '--input',
      '--foreground', '--card-foreground', '--popover-foreground', '--muted-foreground', '--scroll', '--brilho',
      '--luz', '--aro', '--vidro',
    ];
    for (const nome of nomes) {
      const cores = claro[nome].match(/rgba?\([^)]*\)|#[0-9a-f]{6}/gi) ?? [];
      assert.ok(cores.length > 0, `${nome} sem cor no claro`);
      for (const cor of cores) {
        const canal = canais(cor);
        assert.ok(canal !== null && !ehAzulado(canal), `claro: ${nome} = ${cor} tem tom azul`);
      }
    }
  });

  it('tokens expostos ao Tailwind (@theme): faixa e vermelho de texto', () => {
    assert.ok(css.includes('--color-faixa: var(--faixa);'));
    assert.ok(css.includes('--color-primary-texto: var(--primary-texto);'));
  });
});

describe('janelas do Electron', () => {
  it('cor de fundo das janelas do painel é cinza-preto, sem azul', () => {
    const fonte = lerFonte('src/desktop/janelas.ts');
    const m = /const COR_FUNDO = '(#[0-9a-f]{6})'/i.exec(fonte);
    assert.ok(m, 'COR_FUNDO não encontrada em src/desktop/janelas.ts');
    const cor = canais(m[1]);
    assert.ok(cor !== null && ehNeutra(cor) && !ehAzulado(cor), `COR_FUNDO ${m[1]} tem tom azul`);
  });
});
