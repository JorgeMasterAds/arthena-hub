import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  acrescentarNaNota,
  chaveDoTelefone,
  encontrarNota,
  gravarNota,
  idDaNota,
} from '../../src/core/notas';
import type { AvisoNotaMudou, Nota } from '../../src/core/tipos';
import type { Caminhos } from '../../src/desktop/caminhos';
import { contatoDaNota } from '../../src/desktop/notas-contato';
import { criarServicoNotas } from '../../src/desktop/notas-servico';
import type { PonteWhatsApp } from '../../src/desktop/ponte-whatsapp';

const CONTA = 'cabcdef123456';
const AGORA = '2026-11-02T13:00:00.000Z';

function nota(contato: string, texto: string, telefone?: string): Nota {
  return { contaId: CONTA, contato, texto, atualizadaEm: AGORA, ...(telefone ? { telefone } : {}) };
}

describe('chaveDoTelefone', () => {
  it('guarda só dígitos e tira o DDI 55', () => {
    assert.equal(chaveDoTelefone('+55 (11) 99999-0000'), '11999990000');
    assert.equal(chaveDoTelefone('5511999990000'), '11999990000');
    assert.equal(chaveDoTelefone('11999990000'), '11999990000');
    assert.equal(chaveDoTelefone('1234'), null);
    assert.equal(chaveDoTelefone(null), null);
  });
});

describe('encontrarNota', () => {
  it('prefere a nota do telefone, mesmo com outro nome', () => {
    const notas = [nota('Maria', 'antiga'), nota('Maria S.', 'do telefone', '11999990000')];
    assert.equal(encontrarNota(notas, 'Maria', '5511999990000')?.texto, 'do telefone');
  });

  it('sem nota do telefone, usa a nota antiga pelo nome', () => {
    const notas = [nota('Maria', 'antiga')];
    assert.equal(encontrarNota(notas, 'Maria', '11999990000')?.texto, 'antiga');
  });

  it('com telefone, não usa a nota de outro telefone com o mesmo nome', () => {
    const notas = [nota('Maria', 'da outra Maria', '11888880000')];
    assert.equal(encontrarNota(notas, 'Maria', '11999990000'), null);
  });

  it('sem telefone, usa a única nota com telefone daquele nome, e com duas não escolhe', () => {
    const uma = [nota('Maria', 'única', '11999990000')];
    assert.equal(encontrarNota(uma, 'Maria')?.texto, 'única');
    const duas = [...uma, nota('Maria', 'outra', '11888880000')];
    assert.equal(encontrarNota(duas, 'Maria'), null);
  });
});

describe('gravarNota', () => {
  it('migra a nota antiga pelo nome para o telefone sem perder o texto', () => {
    const lista = gravarNota([nota('Maria', 'antiga'), nota('João', 'outro')], {
      contaId: CONTA,
      contato: 'Maria',
      telefone: '5511999990000',
      texto: 'antiga e nova',
      agora: AGORA,
    });
    assert.equal(lista.length, 2);
    assert.deepEqual(
      lista.find((item) => item.contato === 'Maria'),
      nota('Maria', 'antiga e nova', '11999990000'),
    );
    assert.equal(lista.find((item) => item.contato === 'João')?.texto, 'outro');
  });

  it('quando já há nota do telefone, a nota antiga pelo nome continua na lista', () => {
    const lista = gravarNota([nota('Maria', 'antiga'), nota('Maria', 'nova', '11999990000')], {
      contaId: CONTA,
      contato: 'Maria',
      telefone: '11999990000',
      texto: 'nova editada',
      agora: AGORA,
    });
    assert.deepEqual(
      lista.map((item) => item.texto).sort(),
      ['antiga', 'nova editada'],
    );
  });

  it('guarda o nome mais recente e mantém o telefone que a nota já tinha', () => {
    const lista = gravarNota([nota('Maria', 'texto', '11999990000')], {
      contaId: CONTA,
      contato: 'Maria',
      texto: 'texto 2',
      agora: AGORA,
    });
    assert.equal(lista[0].telefone, '11999990000');
  });

  it('texto vazio remove só a nota achada', () => {
    const lista = gravarNota([nota('Maria', 'a', '11999990000'), nota('Maria', 'b', '11888880000')], {
      contaId: CONTA,
      contato: 'Maria',
      telefone: '11888880000',
      texto: '',
      agora: AGORA,
    });
    assert.deepEqual(lista.map((item) => item.texto), ['a']);
  });
});

describe('acrescentarNaNota e idDaNota', () => {
  it('acrescenta ao fim com a data entre colchetes e nunca apaga', () => {
    assert.equal(acrescentarNaNota('', ' Pediu proposta ', '02/11/2026 10:00'), '[02/11/2026 10:00]\nPediu proposta');
    assert.equal(
      acrescentarNaNota('Cliente antiga\n', 'Pediu proposta', '02/11/2026 10:00'),
      'Cliente antiga\n\n[02/11/2026 10:00]\nPediu proposta',
    );
  });

  it('identifica a nota pelo telefone ou, sem ele, pelo nome', () => {
    assert.equal(idDaNota(nota('Maria', 'x', '11999990000')), 'tel:11999990000');
    assert.equal(idDaNota(nota('Maria', 'x')), 'nome:Maria');
  });
});

const pastas: string[] = [];
after(async () => {
  for (const pasta of pastas) await rm(pasta, { recursive: true, force: true });
});

async function servicoNovo() {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-notas-'));
  pastas.push(pasta);
  const caminhos: Caminhos = { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
  const avisos: AvisoNotaMudou[] = [];
  const servico = criarServicoNotas(caminhos, {
    aoMudar: (aviso) => avisos.push(aviso),
    agora: () => new Date(2026, 10, 2, 14, 5),
  });
  const arquivo = join(caminhos.dados, 'contas', CONTA, 'notas.json');
  return { servico, avisos, arquivo };
}

describe('servico de notas', () => {
  it('nota antiga pelo nome é achada pelo telefone e migrada no salvamento', async () => {
    const { servico, arquivo } = await servicoNovo();
    await servico.salvar(CONTA, 'Maria', 'antiga');
    assert.equal((await servico.obter(CONTA, 'Maria', '11999990000'))?.texto, 'antiga');
    await servico.salvar(CONTA, 'Maria', 'antiga editada', '5511999990000');
    const gravadas = JSON.parse(await readFile(arquivo, 'utf8')) as Nota[];
    assert.equal(gravadas.length, 1);
    assert.equal(gravadas[0].telefone, '11999990000');
    assert.equal(gravadas[0].texto, 'antiga editada');
  });

  it('duas pessoas com o mesmo nome e telefones diferentes têm notas separadas', async () => {
    const { servico } = await servicoNovo();
    await servico.salvar(CONTA, 'Maria', 'primeira', '11999990000');
    await servico.salvar(CONTA, 'Maria', 'segunda', '11888880000');
    assert.equal((await servico.listar(CONTA)).length, 2);
    assert.equal((await servico.obter(CONTA, 'Maria', '11999990000'))?.texto, 'primeira');
  });

  it('acrescentar junta com a data e avisa o painel', async () => {
    const { servico, avisos } = await servicoNovo();
    await servico.salvar(CONTA, 'Maria', 'Cliente antiga', '11999990000');
    const salva = await servico.acrescentar(CONTA, 'Maria', 'Pediu proposta', '11999990000');
    assert.equal(salva.texto, 'Cliente antiga\n\n[02/11/2026 14:05]\nPediu proposta');
    assert.deepEqual(avisos.at(-1), { contaId: CONTA, contato: 'Maria', telefone: '11999990000' });
    assert.equal(avisos.length, 2);
  });

  it('acrescentar recusa texto vazio e texto que passa do limite sem mexer na nota', async () => {
    const { servico } = await servicoNovo();
    await servico.salvar(CONTA, 'Maria', 'Base');
    await assert.rejects(servico.acrescentar(CONTA, 'Maria', '   '));
    await assert.rejects(servico.acrescentar(CONTA, 'Maria', 'x'.repeat(20000)));
    assert.equal((await servico.obter(CONTA, 'Maria'))?.texto, 'Base');
  });

  it('salvar texto vazio remove a nota e avisa', async () => {
    const { servico, avisos } = await servicoNovo();
    await servico.salvar(CONTA, 'Maria', 'Base');
    assert.equal(await servico.salvar(CONTA, 'Maria', ''), null);
    assert.equal((await servico.listar(CONTA)).length, 0);
    assert.equal(avisos.length, 2);
  });
});

describe('contatoDaNota', () => {
  type Resposta = Awaited<ReturnType<PonteWhatsApp['pedirTelefone']>>;
  const ponte = (resposta: Resposta | Error | 'nunca'): Pick<PonteWhatsApp, 'pedirTelefone'> => ({
    pedirTelefone: () =>
      resposta === 'nunca'
        ? new Promise<Resposta>(() => undefined)
        : resposta instanceof Error
          ? Promise.reject(resposta)
          : Promise.resolve(resposta),
  });

  it('devolve o telefone quando a página mostra o mesmo contato', async () => {
    const resultado = await contatoDaNota(
      ponte({ telefone: '5511999990000', conversaAberta: true, contato: 'Maria' }),
      CONTA,
      'Maria',
    );
    assert.deepEqual(resultado, { contato: 'Maria', telefone: '11999990000' });
  });

  it('não usa o telefone de outro contato, de grupo, nem quando a página falha ou demora', async () => {
    const outro = await contatoDaNota(ponte({ telefone: '11999990000', conversaAberta: true, contato: 'Ana' }), CONTA, 'Maria');
    assert.equal(outro.telefone, null);
    const grupo = await contatoDaNota(
      ponte({ telefone: '11999990000', conversaAberta: true, contato: 'Turma', grupo: true }),
      CONTA,
      'Turma',
    );
    assert.equal(grupo.telefone, null);
    assert.equal((await contatoDaNota(ponte(new Error('x')), CONTA, 'Maria')).telefone, null);
    assert.deepEqual(await contatoDaNota(ponte('nunca'), CONTA, 'Maria', 10), { contato: 'Maria', telefone: null });
  });
});
