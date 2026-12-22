import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { WebContents } from 'electron';
import { ErroApp } from '../../src/core/erros';
import type { PedidoFluxo } from '../../src/insta/nucleo/publicacao-servico';
import type { ProgressoPublicacao } from '../../src/insta/nucleo/tipos';
import { criarFluxoPublicacao, type DepsFluxoPublicacao } from '../../src/insta/principal/publicacao-fluxo';

const PEDIDO: PedidoFluxo = {
  contaId: 'c0123456789ab',
  registroId: 'reg-1',
  tipo: 'post',
  caminhos: ['C:/midia/a.jpg', 'C:/midia/b.jpg'],
  legenda: 'Oi',
};

/** Página falsa: o depurador responde aos comandos que o fluxo manda, e guarda cada um. */
function paginaFalsa(opcoes: { campos: () => unknown[]; falharAoPreencher?: boolean }) {
  const comandos: { metodo: string; parametros: unknown }[] = [];
  let destruida = false;
  const depurador = {
    isAttached: () => true,
    attach: () => undefined,
    sendCommand: async (metodo: string, parametros?: unknown): Promise<unknown> => {
      comandos.push({ metodo, parametros });
      if (metodo === 'Runtime.evaluate') {
        const { returnByValue } = parametros as { returnByValue?: boolean };
        if (returnByValue === true) return { result: { type: 'object', value: opcoes.campos() } };
        return { result: { type: 'object', subtype: 'node', objectId: 'obj-1' } };
      }
      if (metodo === 'DOM.setFileInputFiles' && opcoes.falharAoPreencher === true) throw new Error('recusado');
      return {};
    },
  };
  return {
    webContents: { isDestroyed: () => destruida, debugger: depurador } as unknown as WebContents,
    comandos,
    destruir: () => {
      destruida = true;
    },
  };
}

type Pagina = ReturnType<typeof paginaFalsa>;

function criarFluxo(pagina: Pagina | null, esperaMaximaMs: number) {
  const progressos: ProgressoPublicacao[] = [];
  const copias: string[] = [];
  const enderecos: string[] = [];
  const deps: DepsFluxoPublicacao = {
    abrirAba: (_contaId, endereco) => {
      enderecos.push(endereco);
      return pagina?.webContents ?? null;
    },
    copiarTexto: (texto) => {
      copias.push(texto);
    },
    emitir: (progresso) => {
      progressos.push(progresso);
    },
    intervaloBuscaMs: 2,
    esperaMaximaMs,
  };
  return { fluxo: criarFluxoPublicacao(deps), progressos, copias, enderecos };
}

/** Espera uma etapa chegar (o fluxo roda em segundo plano). Falha se não chegar a tempo. */
async function esperarEtapa(progressos: ProgressoPublicacao[], etapa: ProgressoPublicacao['etapa']): Promise<ProgressoPublicacao> {
  const inicio = Date.now();
  for (;;) {
    const achado = progressos.find((item) => item.etapa === etapa);
    if (achado !== undefined) return achado;
    if (Date.now() - inicio > 3000) assert.fail(`a etapa ${etapa} não chegou`);
    await new Promise((resolver) => setTimeout(resolver, 2));
  }
}

describe('Publicar: fluxo na aba do Instagram', () => {
  it('preenche o campo quando o Instagram mostra a escolha de arquivo, sem clicar em nada', async () => {
    let buscas = 0;
    const pagina = paginaFalsa({
      campos: () => {
        buscas += 1;
        return buscas < 3 ? [] : [{ accept: 'image/jpeg,video/mp4', multiple: true }];
      },
    });
    const { fluxo, progressos, copias, enderecos } = criarFluxo(pagina, 2000);
    await fluxo.preparar(PEDIDO);
    const pronto = await esperarEtapa(progressos, 'arquivos-prontos');
    assert.deepEqual(progressos.map((item) => item.etapa), ['procurando', 'arquivos-prontos']);
    assert.equal(pronto.registroId, 'reg-1');
    assert.deepEqual(enderecos, ['https://www.instagram.com/create/select/']);
    assert.deepEqual(copias, ['Oi']);
    const preenchimento = pagina.comandos.find((item) => item.metodo === 'DOM.setFileInputFiles');
    assert.deepEqual(preenchimento?.parametros, { files: ['C:/midia/a.jpg', 'C:/midia/b.jpg'], objectId: 'obj-1' });
    assert.equal(
      pagina.comandos.some((item) => item.metodo.startsWith('Input.')),
      false,
      'o fluxo nunca manda clique ou tecla para a página',
    );
  });

  it('story abre o início do Instagram, não a tela de criar', async () => {
    const pagina = paginaFalsa({ campos: () => [] });
    const { fluxo, enderecos, progressos } = criarFluxo(pagina, 20);
    await fluxo.preparar({ ...PEDIDO, tipo: 'story', caminhos: ['C:/midia/a.jpg'] });
    assert.deepEqual(enderecos, ['https://www.instagram.com/']);
    await esperarEtapa(progressos, 'sem-campo');
  });

  it('sem campo a tempo: copia o endereço do primeiro arquivo e avisa como colar', async () => {
    const pagina = paginaFalsa({ campos: () => [] });
    const { fluxo, progressos, copias } = criarFluxo(pagina, 20);
    await fluxo.preparar(PEDIDO);
    const falta = await esperarEtapa(progressos, 'sem-campo');
    assert.equal(copias.at(-1), 'C:/midia/a.jpg');
    assert.match(falta.mensagem, /Ctrl\+V/);
    assert.match(falta.mensagem, /primeiro arquivo/);
  });

  it('se o Instagram recusa o arquivo, avisa e copia o endereço', async () => {
    const pagina = paginaFalsa({ campos: () => [{ accept: 'image/jpeg', multiple: true }], falharAoPreencher: true });
    const { fluxo, progressos, copias } = criarFluxo(pagina, 2000);
    await fluxo.preparar(PEDIDO);
    const falha = await esperarEtapa(progressos, 'falhou');
    assert.match(falha.mensagem, /Não consegui preencher o arquivo sozinho/);
    assert.equal(copias.at(-1), 'C:/midia/a.jpg');
  });

  it('se a aba é fechada antes do campo aparecer, a busca para com aviso e sem copiar o arquivo', async () => {
    const pagina = paginaFalsa({ campos: () => [] });
    const { fluxo, progressos, copias } = criarFluxo(pagina, 2000);
    await fluxo.preparar(PEDIDO);
    pagina.destruir();
    const fechada = await esperarEtapa(progressos, 'falhou');
    assert.match(fechada.mensagem, /foi fechada/);
    assert.deepEqual(copias, ['Oi']);
  });

  it('sem aba disponível, o preparo recusa com o motivo e não emite nada', async () => {
    const { fluxo, progressos } = criarFluxo(null, 20);
    const resultado: unknown = await fluxo.preparar(PEDIDO).then(
      () => null,
      (erro: unknown) => erro,
    );
    assert.ok(resultado instanceof ErroApp);
    assert.equal(resultado.codigo, 'LIMITE_ABAS');
    assert.deepEqual(progressos, []);
  });

  it('legenda vazia não é copiada: a área de transferência fica com o que já estava', async () => {
    const pagina = paginaFalsa({ campos: () => [] });
    const { fluxo, progressos, copias } = criarFluxo(pagina, 20);
    await fluxo.preparar({ ...PEDIDO, legenda: '   ' });
    await esperarEtapa(progressos, 'sem-campo');
    assert.deepEqual(copias, ['C:/midia/a.jpg']);
    const abertura = progressos.find((evento) => evento.etapa === 'procurando');
    assert.ok(abertura !== undefined);
    assert.doesNotMatch(abertura.mensagem, /legenda já está copiada/);
    assert.match(abertura.mensagem, /Sem legenda/);
  });
});
