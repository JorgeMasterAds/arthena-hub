import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itensDoMenuDaPagina } from '../../src/insta/principal/menu-pagina';
import type { DadosDoMenuDaPagina } from '../../src/insta/principal/menu-pagina';

/** Página sem link, sem texto selecionado, sem campo editável e sem histórico, com vaga para mais uma aba. */
const SEM_NADA: DadosDoMenuDaPagina = { isEditable: false, podeVoltar: false, podeAvancar: false, podeAbrirNovaAba: true };
const INSTAGRAM = 'https://www.instagram.com/jorgemaster.ads/';

describe('menu de botão direito da página da conta', () => {
  it('link do Instagram vira "Abrir em nova aba", ligado quando há vaga no limite de abas', () => {
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA, linkURL: INSTAGRAM }), [
      { tipo: 'abrir-link-em-nova-aba', url: INSTAGRAM, habilitado: true, rotulo: 'Abrir em nova aba' },
      { tipo: 'separador' },
      { tipo: 'voltar', habilitado: false, rotulo: 'Voltar' },
      { tipo: 'avancar', habilitado: false, rotulo: 'Avançar' },
      { tipo: 'recarregar', rotulo: 'Recarregar' }
    ]);
  });

  it('sem vaga no limite de abas, o item de nova aba vem desligado', () => {
    const [primeiro] = itensDoMenuDaPagina({ ...SEM_NADA, linkURL: INSTAGRAM, podeAbrirNovaAba: false });
    assert.deepEqual(primeiro, { tipo: 'abrir-link-em-nova-aba', url: INSTAGRAM, habilitado: false, rotulo: 'Abrir em nova aba' });
  });

  it('link de outro site vira "Abrir link no navegador"', () => {
    const url = 'https://exemplo.com/pagina';
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA, linkURL: url }).slice(0, 2), [
      { tipo: 'abrir-link-no-navegador', url, rotulo: 'Abrir link no navegador' },
      { tipo: 'separador' }
    ]);
  });

  it('host parecido com o do Instagram e link de saída do Instagram vão para o navegador, não para a aba', () => {
    for (const url of ['https://instagram.com.evil.example/', 'https://l.instagram.com/?u=https%3A%2F%2Fexemplo.com%2F']) {
      const [primeiro] = itensDoMenuDaPagina({ ...SEM_NADA, linkURL: url });
      assert.equal(primeiro.tipo, 'abrir-link-no-navegador');
    }
  });

  it('endereço que não é https, ou link vazio, não vira item de link', () => {
    for (const url of ['http://exemplo.com/', 'javascript:alert(1)', 'mailto:alguem@exemplo.com', '']) {
      assert.deepEqual(
        itensDoMenuDaPagina({ ...SEM_NADA, linkURL: url }).map((item) => item.tipo),
        ['voltar', 'avancar', 'recarregar']
      );
    }
  });

  it('campo editável mostra recortar, copiar, colar e selecionar tudo', () => {
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA, isEditable: true }), [
      { tipo: 'recortar', rotulo: 'Recortar' },
      { tipo: 'copiar', rotulo: 'Copiar' },
      { tipo: 'colar', rotulo: 'Colar' },
      { tipo: 'selecionar-tudo', rotulo: 'Selecionar tudo' },
      { tipo: 'separador' },
      { tipo: 'voltar', habilitado: false, rotulo: 'Voltar' },
      { tipo: 'avancar', habilitado: false, rotulo: 'Avançar' },
      { tipo: 'recarregar', rotulo: 'Recarregar' }
    ]);
  });

  it('só texto selecionado, sem campo editável, mostra apenas copiar', () => {
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA, selectionText: 'trecho' }).slice(0, 2), [
      { tipo: 'copiar', rotulo: 'Copiar' },
      { tipo: 'separador' }
    ]);
  });

  it('campo editável com texto selecionado não repete o copiar', () => {
    const tipos = itensDoMenuDaPagina({ ...SEM_NADA, isEditable: true, selectionText: 'trecho' }).map((item) => item.tipo);
    assert.equal(tipos.filter((tipo) => tipo === 'copiar').length, 1);
  });

  it('voltar e avançar seguem o histórico da aba', () => {
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA, podeVoltar: true, podeAvancar: false }).slice(-3), [
      { tipo: 'voltar', habilitado: true, rotulo: 'Voltar' },
      { tipo: 'avancar', habilitado: false, rotulo: 'Avançar' },
      { tipo: 'recarregar', rotulo: 'Recarregar' }
    ]);
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA, podeVoltar: false, podeAvancar: true }).slice(-3), [
      { tipo: 'voltar', habilitado: false, rotulo: 'Voltar' },
      { tipo: 'avancar', habilitado: true, rotulo: 'Avançar' },
      { tipo: 'recarregar', rotulo: 'Recarregar' }
    ]);
  });

  it('sem link, sem seleção e sem campo editável sobra só a navegação, sem separador no começo', () => {
    assert.deepEqual(itensDoMenuDaPagina({ ...SEM_NADA }), [
      { tipo: 'voltar', habilitado: false, rotulo: 'Voltar' },
      { tipo: 'avancar', habilitado: false, rotulo: 'Avançar' },
      { tipo: 'recarregar', rotulo: 'Recarregar' }
    ]);
  });

  it('nunca começa nem termina com separador, e não repete separador, em qualquer combinação', () => {
    for (const comLink of [false, true]) {
      for (const editavel of [false, true]) {
        for (const comSelecao of [false, true]) {
          const tipos = itensDoMenuDaPagina({
            ...SEM_NADA,
            linkURL: comLink ? INSTAGRAM : undefined,
            isEditable: editavel,
            selectionText: comSelecao ? 'trecho' : ''
          }).map((item) => item.tipo);
          assert.notEqual(tipos[0], 'separador');
          assert.notEqual(tipos[tipos.length - 1], 'separador');
          assert.equal(tipos.some((tipo, posicao) => posicao > 0 && tipo === 'separador' && tipos[posicao - 1] === 'separador'), false);
        }
      }
    }
  });

  it('link e campo editável: um separador entre o link e a edição, e outro antes da navegação', () => {
    const tipos = itensDoMenuDaPagina({ ...SEM_NADA, linkURL: INSTAGRAM, isEditable: true }).map((item) => item.tipo);
    assert.deepEqual(tipos, [
      'abrir-link-em-nova-aba',
      'separador',
      'recortar',
      'copiar',
      'colar',
      'selecionar-tudo',
      'separador',
      'voltar',
      'avancar',
      'recarregar'
    ]);
  });
});
