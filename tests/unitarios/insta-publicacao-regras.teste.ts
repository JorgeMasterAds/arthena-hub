import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ENDERECO_DE_CRIACAO,
  LIMITE_CARROSSEL,
  LIMITE_HASHTAGS,
  LIMITE_LEGENDA,
  LIMITE_MODELOS,
  analisarPublicacao,
  classificarArquivo,
  contarCaracteres,
  contarHashtags,
  escolherEntradaDeArquivo,
  extensoesDoSeletor,
  duracaoParaAviso,
  formatarDuracao,
  formatarNumero,
  formatarTamanho,
  lerAgendamento,
  lerModelo,
  lerRegistro,
  nomeDoArquivo,
  ordenarAgendamentos,
  ordenarModelos,
  ordenarPublicacoes,
  validarModelo,
  validarQuandoAgendar,
  agendamentosVencidos,
} from '../../src/insta/nucleo/publicacao';
import type { Agendamento, ArquivoPublicacao, ModeloLegenda, RegistroPublicacao } from '../../src/insta/nucleo/tipos';

const GIGA = 1024 ** 3;

/** Vídeo vertical 1080 x 1920, 45 s, H.264 com AAC, 12 MB: o caso que não gera aviso. */
function video(extra: Partial<ArquivoPublicacao> = {}): ArquivoPublicacao {
  return {
    caminho: 'C:/midia/video.mp4',
    nome: 'video.mp4',
    extensao: 'mp4',
    tipo: 'video',
    tamanhoBytes: 12 * 1024 * 1024,
    largura: 1080,
    altura: 1920,
    duracaoSegundos: 45,
    codecVideo: 'avc1',
    codecAudio: 'mp4a',
    ...extra,
  };
}

/** Foto de 1080 x 1350 (4:5), JPG. */
function foto(extra: Partial<ArquivoPublicacao> = {}): ArquivoPublicacao {
  return {
    caminho: 'C:/midia/foto.jpg',
    nome: 'foto.jpg',
    extensao: 'jpg',
    tipo: 'foto',
    tamanhoBytes: 2 * 1024 * 1024,
    largura: 1080,
    altura: 1350,
    duracaoSegundos: null,
    codecVideo: null,
    codecAudio: null,
    ...extra,
  };
}

function mensagens(avisos: { mensagem: string }[]): string {
  return avisos.map((item) => item.mensagem).join(' | ');
}

describe('Publicar: avisos de Reel', () => {
  it('um vídeo 9:16 de 1080 x 1920, com 45 s e codecs certos, passa sem aviso', () => {
    const resultado = analisarPublicacao('reel', [video()], 'legenda curta');
    assert.deepEqual(resultado.avisos, []);
    assert.equal(resultado.podeContinuar, true);
  });

  it('avisa quando o vídeo não está na vertical', () => {
    const resultado = analisarPublicacao('reel', [video({ largura: 1920, altura: 1080 })], '');
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /9:16/);
  });

  it('avisa quando passa de 90 segundos, sem bloquear', () => {
    const resultado = analisarPublicacao('reel', [video({ duracaoSegundos: 100 })], '');
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /90 segundos/);
  });

  it('aviso de duração não contradiz o limite: 90,4 s e 2,6 s aparecem com o décimo', () => {
    const longo = analisarPublicacao('reel', [video({ duracaoSegundos: 90.4 })], '');
    assert.match(mensagens(longo.avisos), /1 min 30,4 s/);
    const curto = analisarPublicacao('reel', [video({ duracaoSegundos: 2.96 })], '');
    assert.match(mensagens(curto.avisos), /2,9 s/);
    assert.equal(duracaoParaAviso(90.01, 'acima'), '1 min 30,1 s');
    assert.equal(duracaoParaAviso(100, 'acima'), '1 min 40 s');
    assert.equal(duracaoParaAviso(2, 'abaixo'), '2 s');
  });

  it('avisa quando é curto demais (menos de 3 segundos)', () => {
    const resultado = analisarPublicacao('reel', [video({ duracaoSegundos: 2 })], '');
    assert.match(mensagens(resultado.avisos), /mínimo recomendado/);
  });

  it('avisa quando a largura é menor que 1080 px', () => {
    const resultado = analisarPublicacao('reel', [video({ largura: 720, altura: 1280 })], '');
    assert.match(mensagens(resultado.avisos), /720 px de largura/);
  });

  it('avisa quando a largura passa de 1080 px', () => {
    const resultado = analisarPublicacao('reel', [video({ largura: 2160, altura: 3840 })], '');
    assert.match(mensagens(resultado.avisos), /Acima de 1080 px/);
  });

  it('é erro ter mais de um arquivo no Reel', () => {
    const resultado = analisarPublicacao('reel', [video(), video({ caminho: 'C:/midia/outro.mp4', nome: 'outro.mp4' })], '');
    assert.equal(resultado.podeContinuar, false);
    assert.match(mensagens(resultado.avisos), /Reel leva um vídeo só/);
  });

  it('é erro mandar foto como Reel', () => {
    const resultado = analisarPublicacao('reel', [foto({ largura: 1080, altura: 1920 })], '');
    assert.equal(resultado.podeContinuar, false);
    assert.match(mensagens(resultado.avisos), /Reel precisa de vídeo/);
  });

  it('avisa codec que não é H.264 e áudio que não é AAC', () => {
    const resultado = analisarPublicacao('reel', [video({ codecVideo: 'hvc1', codecAudio: 'ac-3' })], '');
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /não está em H\.264 \(hvc1\)/);
    assert.match(mensagens(resultado.avisos), /AAC/);
  });

  it('avisa arquivo que passa de 4 GB', () => {
    const resultado = analisarPublicacao('reel', [video({ tamanhoBytes: 4 * GIGA + 1 })], '');
    assert.match(mensagens(resultado.avisos), /passa de 4 GB/);
  });

  it('medidas que não deram para ler viram aviso, não erro', () => {
    const resultado = analisarPublicacao('reel', [video({ largura: null, altura: null, duracaoSegundos: null })], '');
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /Não consegui ler as medidas/);
  });
});

describe('Publicar: avisos de Story e de post', () => {
  it('story com dois arquivos é erro: um por vez', () => {
    const resultado = analisarPublicacao('story', [foto({ largura: 1080, altura: 1920 }), video()], '');
    assert.equal(resultado.podeContinuar, false);
    assert.match(mensagens(resultado.avisos), /um arquivo por vez/);
  });

  it('story de vídeo com 75 s avisa o limite de 60 segundos', () => {
    const resultado = analisarPublicacao('story', [video({ duracaoSegundos: 75 })], '');
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /até 60 segundos/);
  });

  it('post em 4:5 e post quadrado 1:1 não geram aviso de proporção', () => {
    assert.deepEqual(analisarPublicacao('post', [foto()], '').avisos, []);
    const quadrado = foto({ largura: 1080, altura: 1080, nome: 'q.jpg', caminho: 'C:/midia/q.jpg' });
    assert.deepEqual(analisarPublicacao('post', [quadrado], '').avisos, []);
  });

  it('post em 16:9 avisa a proporção recomendada', () => {
    const resultado = analisarPublicacao('post', [foto({ largura: 1920, altura: 1080 })], '');
    assert.match(mensagens(resultado.avisos), /4:5 \(1080 x 1350\) ou 1:1/);
  });

  it('carrossel acima do limite é erro, com quantos tirar', () => {
    const muitos = Array.from({ length: LIMITE_CARROSSEL + 1 }, (_, i) => foto({ nome: `f${i}.jpg`, caminho: `C:/m/f${i}.jpg` }));
    const resultado = analisarPublicacao('post', muitos, '');
    assert.equal(resultado.podeContinuar, false);
    assert.match(mensagens(resultado.avisos), /Tire 1/);
  });

  it('carrossel com 4:5 misturado com 1:1 avisa que o Instagram corta pelo primeiro', () => {
    const quadrado = foto({ largura: 1080, altura: 1080, nome: 'q.jpg', caminho: 'C:/m/q.jpg' });
    const resultado = analisarPublicacao('post', [foto(), quadrado], '');
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /proporções diferentes/);
  });

  it('sem arquivo é erro', () => {
    const resultado = analisarPublicacao('post', [], 'legenda');
    assert.equal(resultado.podeContinuar, false);
    assert.match(mensagens(resultado.avisos), /Escolha pelo menos um arquivo/);
  });

  it('o limite de carrossel é 20 arquivos (cabe 20 sem erro)', () => {
    const vinte = Array.from({ length: LIMITE_CARROSSEL }, (_, i) => foto({ nome: `f${i}.jpg`, caminho: `C:/m/f${i}.jpg` }));
    assert.equal(analisarPublicacao('post', vinte, '').podeContinuar, true);
  });
});

describe('Publicar: legenda e hashtags', () => {
  it('legenda com exatamente 2200 caracteres e 30 hashtags não avisa', () => {
    const hashtags = Array.from({ length: LIMITE_HASHTAGS }, (_, i) => `#tag${i}`).join(' ');
    const texto = 'a'.repeat(LIMITE_LEGENDA - hashtags.length - 1) + ' ' + hashtags;
    assert.equal(contarCaracteres(texto), LIMITE_LEGENDA);
    const resultado = analisarPublicacao('post', [foto()], texto);
    assert.deepEqual(resultado.avisos, []);
  });

  it('legenda com 2201 caracteres avisa, mas não bloqueia', () => {
    const resultado = analisarPublicacao('post', [foto()], 'a'.repeat(LIMITE_LEGENDA + 1));
    assert.equal(resultado.podeContinuar, true);
    assert.match(mensagens(resultado.avisos), /2\.201 caracteres/);
  });

  it('31 hashtags avisa o limite de 30', () => {
    const texto = Array.from({ length: LIMITE_HASHTAGS + 1 }, (_, i) => `#h${i}`).join(' ');
    const resultado = analisarPublicacao('post', [foto()], texto);
    assert.equal(resultado.hashtags, LIMITE_HASHTAGS + 1);
    assert.match(mensagens(resultado.avisos), /31 hashtags/);
  });

  it('conta hashtags com acento e número, e ignora um # sozinho', () => {
    assert.equal(contarHashtags('#ação #Turbo2026 # sozinho #_x'), 3);
  });

  it('conta caracteres por ponto de código: emoji conta como um', () => {
    assert.equal(contarCaracteres('oi 🚀'), 4);
  });
});

describe('Publicar: arquivos e seletor', () => {
  it('classifica foto e vídeo pela extensão, sem diferenciar maiúsculas', () => {
    assert.deepEqual(classificarArquivo('C:/x/FOTO.JPEG'), { tipo: 'foto', extensao: 'jpeg' });
    assert.deepEqual(classificarArquivo('/x/clip.MOV'), { tipo: 'video', extensao: 'mov' });
    assert.equal(classificarArquivo('C:/x/arquivo.gif'), null);
    assert.equal(classificarArquivo('C:/x/sem-extensao'), null);
  });

  it('o seletor do Reel só mostra vídeo; os outros tipos mostram foto e vídeo', () => {
    assert.deepEqual(extensoesDoSeletor('reel'), ['mp4', 'mov']);
    assert.deepEqual(extensoesDoSeletor('post'), ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov']);
  });

  it('nome do arquivo aceita barra do Windows e barra normal', () => {
    assert.equal(nomeDoArquivo('C:\\Pasta\\Foto.jpg'), 'Foto.jpg');
    assert.equal(nomeDoArquivo('/home/x/video.mp4'), 'video.mp4');
  });

  it('escolhe o campo de vídeo para o Reel e o de múltipla escolha para o carrossel', () => {
    const entradas = [
      { accept: 'image/jpeg,image/png', multiple: false },
      { accept: 'video/mp4,video/quicktime', multiple: false },
      { accept: 'image/jpeg,image/png,video/mp4', multiple: true },
    ];
    assert.equal(escolherEntradaDeArquivo(entradas, 'reel', 1), 1);
    assert.equal(escolherEntradaDeArquivo(entradas, 'post', 3), 2);
    assert.equal(escolherEntradaDeArquivo(entradas, 'post', 1), 0);
  });

  it('não escolhe campo que não aceita mídia, e devolve -1 quando nenhum serve', () => {
    assert.equal(escolherEntradaDeArquivo([{ accept: '.csv', multiple: false }], 'post', 1), -1);
    assert.equal(escolherEntradaDeArquivo([], 'story', 1), -1);
    assert.equal(escolherEntradaDeArquivo([{ accept: '', multiple: false }], 'post', 1), -1);
  });

  it('aceita campo que lista extensões em vez de tipos MIME', () => {
    assert.equal(escolherEntradaDeArquivo([{ accept: '.mp4,.mov', multiple: false }], 'reel', 1), 0);
  });

  it('post e reel abrem a tela de criar; o story abre o início do Instagram', () => {
    assert.equal(ENDERECO_DE_CRIACAO.post, 'https://www.instagram.com/create/select/');
    assert.equal(ENDERECO_DE_CRIACAO.reel, 'https://www.instagram.com/create/select/');
    assert.equal(ENDERECO_DE_CRIACAO.story, 'https://www.instagram.com/');
  });
});

describe('Publicar: formatação', () => {
  it('tamanho em KB, MB e GB, com vírgula decimal', () => {
    assert.equal(formatarTamanho(900 * 1024), '900 KB');
    assert.equal(formatarTamanho(12.3 * 1024 * 1024), '12,3 MB');
    assert.equal(formatarTamanho(1.5 * GIGA), '1,50 GB');
    assert.equal(formatarTamanho(-1), '—');
  });

  it('duração em segundos ou em minutos e segundos', () => {
    assert.equal(formatarDuracao(45), '45 s');
    assert.equal(formatarDuracao(89.6), '1 min 30 s');
    assert.equal(formatarDuracao(125), '2 min 5 s');
  });

  it('número com ponto de milhar', () => {
    assert.equal(formatarNumero(2200), '2.200');
    assert.equal(formatarNumero(12), '12');
  });
});

describe('Publicar: modelos de legenda', () => {
  it('valida nome, tipo e texto, e devolve os dados limpos', () => {
    const ok = validarModelo({ nome: '  Lançamento  ', tipo: 'legenda', texto: '  Texto  ' });
    assert.deepEqual(ok, { ok: true, dados: { nome: 'Lançamento', tipo: 'legenda', texto: 'Texto' } });
  });

  it('recusa nome vazio, tipo errado e texto vazio, com mensagem em português', () => {
    const semNome = validarModelo({ nome: ' ', tipo: 'legenda', texto: 'x' });
    assert.equal(semNome.ok, false);
    assert.equal(!semNome.ok && semNome.erro, 'Dê um nome para o modelo.');
    assert.equal(validarModelo({ nome: 'a', tipo: 'outro', texto: 'x' }).ok, false);
    assert.equal(validarModelo({ nome: 'a', tipo: 'hashtags', texto: '   ' }).ok, false);
  });

  it('recusa nome com mais de 60 caracteres', () => {
    const resultado = validarModelo({ nome: 'n'.repeat(61), tipo: 'legenda', texto: 'x' });
    assert.equal(resultado.ok, false);
  });

  it('lê modelo do disco e descarta formato errado', () => {
    const bom = { id: 'abc-1', nome: 'Oi', tipo: 'hashtags', texto: '#a', atualizadoEm: '2026-11-13T12:00:00.000Z' };
    assert.deepEqual(lerModelo(bom), bom);
    assert.equal(lerModelo({ ...bom, tipo: 'outro' }), null);
    assert.equal(lerModelo({ ...bom, id: 'com espaço' }), null);
    assert.equal(lerModelo({ ...bom, texto: 'a'.repeat(2201) }), null);
    assert.equal(lerModelo(null), null);
  });

  it('ordena legendas antes das hashtags e, dentro de cada tipo, pelo nome', () => {
    const base = { atualizadoEm: '2026-11-13T12:00:00.000Z', texto: 'x' };
    const lista: ModeloLegenda[] = [
      { ...base, id: '1', nome: 'Zeta', tipo: 'hashtags' },
      { ...base, id: '2', nome: 'Beta', tipo: 'legenda' },
      { ...base, id: '3', nome: 'Alfa', tipo: 'legenda' },
    ];
    assert.deepEqual(ordenarModelos(lista).map((item) => item.nome), ['Alfa', 'Beta', 'Zeta']);
  });

  it('o limite de modelos por conta é 100', () => {
    assert.equal(LIMITE_MODELOS, 100);
  });
});

describe('Publicar: lembretes', () => {
  const agora = Date.parse('2026-11-13T12:00:00.000Z');

  function lembrete(extra: Partial<Agendamento>): Agendamento {
    return {
      id: 'lem-1',
      contaId: 'c0123456789ab',
      tipo: 'reel',
      caminhos: ['C:/midia/video.mp4'],
      legenda: '',
      quando: '2026-11-13T13:00:00.000Z',
      criadoEm: '2026-11-13T11:00:00.000Z',
      situacao: 'agendada',
      disparadaEm: null,
      motivo: null,
      ...extra,
    };
  }

  it('o horário precisa ser futuro e em ISO', () => {
    assert.deepEqual(validarQuandoAgendar('2026-11-13T13:00:00.000Z', agora), { ok: true, iso: '2026-11-13T13:00:00.000Z' });
    assert.equal(validarQuandoAgendar('2026-11-13T11:00:00.000Z', agora).ok, false);
    assert.equal(validarQuandoAgendar('amanhã', agora).ok, false);
    assert.equal(validarQuandoAgendar(undefined, agora).ok, false);
  });

  it('vencidos são só os agendados que já passaram da hora, do mais antigo ao mais novo', () => {
    const lista = [
      lembrete({ id: 'a', quando: '2026-11-13T11:30:00.000Z' }),
      lembrete({ id: 'b', quando: '2026-11-13T13:00:00.000Z' }),
      lembrete({ id: 'c', quando: '2026-11-13T10:00:00.000Z' }),
      lembrete({ id: 'd', quando: '2026-11-13T10:00:00.000Z', situacao: 'disparada', disparadaEm: '2026-11-13T10:00:00.000Z' }),
    ];
    assert.deepEqual(agendamentosVencidos(lista, agora).map((item) => item.id), ['c', 'a']);
  });

  it('lê lembrete do disco e rejeita campo errado', () => {
    const bom = lembrete({});
    assert.deepEqual(lerAgendamento(bom), bom);
    assert.equal(lerAgendamento({ ...bom, situacao: 'pronto' }), null);
    assert.equal(lerAgendamento({ ...bom, caminhos: [''] }), null);
    assert.equal(lerAgendamento({ ...bom, quando: 'não é data' }), null);
  });

  it('ordena pendentes do mais próximo e depois os disparados do mais recente', () => {
    const lista = [
      lembrete({ id: 'disparado-antigo', situacao: 'disparada', disparadaEm: '2026-11-10T10:00:00.000Z' }),
      lembrete({ id: 'depois', quando: '2026-11-15T10:00:00.000Z' }),
      lembrete({ id: 'antes', quando: '2026-11-14T10:00:00.000Z' }),
      lembrete({ id: 'disparado-novo', situacao: 'disparada', disparadaEm: '2026-11-12T10:00:00.000Z' }),
    ];
    assert.deepEqual(ordenarAgendamentos(lista).map((item) => item.id), ['antes', 'depois', 'disparado-novo', 'disparado-antigo']);
  });
});

describe('Publicar: histórico', () => {
  function registro(extra: Partial<RegistroPublicacao>): RegistroPublicacao {
    return {
      id: 'reg-1',
      contaId: 'c0123456789ab',
      tipo: 'post',
      quantidade: 1,
      arquivos: ['foto.jpg'],
      em: '2026-11-13T12:00:00.000Z',
      origem: 'agora',
      situacao: 'aguardando',
      confirmadaEm: null,
      ...extra,
    };
  }

  it('lê registro do disco e rejeita situação ou origem desconhecida', () => {
    const bom = registro({});
    assert.deepEqual(lerRegistro(bom), bom);
    assert.equal(lerRegistro({ ...bom, situacao: 'talvez' }), null);
    assert.equal(lerRegistro({ ...bom, origem: 'robô' }), null);
    assert.equal(lerRegistro({ ...bom, quantidade: 1.5 }), null);
  });

  it('o histórico mostra o mais novo primeiro', () => {
    const lista = [registro({ id: 'velho', em: '2026-11-01T10:00:00.000Z' }), registro({ id: 'novo', em: '2026-11-13T10:00:00.000Z' })];
    assert.deepEqual(ordenarPublicacoes(lista).map((item) => item.id), ['novo', 'velho']);
  });

  it('o limite de carrossel e de legenda são os do Instagram', () => {
    assert.equal(LIMITE_CARROSSEL, 20);
    assert.equal(LIMITE_LEGENDA, 2200);
    assert.equal(LIMITE_HASHTAGS, 30);
  });
});
