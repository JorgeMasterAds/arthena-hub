import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ASSINATURA_APP, AUTOR_APP, INSTAGRAM_AUTOR, NOME_APP } from '../../src/core/marca';

const raiz = process.cwd();
const pacote = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')) as { productName: string; author: string };
const lerFonte = (caminho: string) => readFileSync(join(raiz, caminho), 'utf8');

describe('marca do app', () => {
  it('nome do app igual ao productName do package.json', () => {
    assert.equal(NOME_APP, pacote.productName);
  });

  it('autor e Instagram iguais ao author do package.json', () => {
    assert.equal(pacote.author, `${AUTOR_APP} (${INSTAGRAM_AUTOR})`);
    assert.equal(ASSINATURA_APP, 'Arthena Hub, por JM Ads');
  });

  // A janela Sobre ficou com o nome antigo depois do renome para Arthena Hub. Agora ela, o rodapé e a janela
  // usam a constante; este teste impede que o nome antigo volte a ser escrito à mão nesses arquivos.
  for (const arquivo of ['src/painel/telas/Sobre.tsx', 'src/desktop/janela-sobre.ts', 'src/painel/componentes/Rodape.tsx']) {
    it(`${arquivo} usa a constante e não o nome antigo`, () => {
      const fonte = lerFonte(arquivo);
      assert.ok(!fonte.includes('ARTHENA Zap'), `${arquivo} ainda escreve "ARTHENA Zap"`);
      assert.ok(fonte.includes('core/marca'), `${arquivo} não importa src/core/marca`);
    });
  }

  it('app.info devolve o nome do app pela constante', () => {
    const ipc = lerFonte('src/desktop/ipc.ts');
    assert.match(ipc, /canal\(CANAIS\.app\.info,[\s\S]{0,80}nome: NOME_APP/);
  });
});
