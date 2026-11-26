import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  acaoDoTeclado,
  formatarTempo,
  indiceVideoPrincipal,
  limitarVolume,
  origemDaMudancaDeVolume,
  rotaComSetasDaPagina,
  proximaVelocidade,
  proximaVelocidadeDoCiclo,
  rotuloVelocidade,
  rotuloVolume,
  teclaDoPlayerAtiva,
  tempoComPasso,
  VELOCIDADES,
} from '../../src/insta/nucleo/player-regras';

describe('VELOCIDADES', () => {
  it('lista só 1x, 1,5x e 2x, na ordem', () => {
    assert.deepEqual([...VELOCIDADES], [1, 1.5, 2]);
  });
});

describe('proximaVelocidade', () => {
  it('anda para a velocidade seguinte e para a anterior', () => {
    assert.equal(proximaVelocidade(1, 1), 1.5);
    assert.equal(proximaVelocidade(1.5, 1), 2);
    assert.equal(proximaVelocidade(2, -1), 1.5);
    assert.equal(proximaVelocidade(1.5, -1), 1);
  });

  it('não passa de 2x ao subir (teto da tecla ])', () => {
    assert.equal(proximaVelocidade(2, 1), 2);
  });

  it('não desce de 1x ao descer (piso da tecla [)', () => {
    assert.equal(proximaVelocidade(1, -1), 1);
  });

  it('desce para 1x quando a velocidade atual está abaixo da lista', () => {
    assert.equal(proximaVelocidade(0.75, -1), 1);
  });

  it('usa a velocidade da lista logo acima ou abaixo de um valor fora da lista', () => {
    assert.equal(proximaVelocidade(1.25, 1), 1.5);
    assert.equal(proximaVelocidade(1.25, -1), 1);
  });

  it('trata valor não numérico como 1x', () => {
    assert.equal(proximaVelocidade(Number.NaN, 1), 1);
  });
});

describe('proximaVelocidadeDoCiclo', () => {
  it('alterna 1x → 1,5x → 2x → 1x', () => {
    assert.equal(proximaVelocidadeDoCiclo(1), 1.5);
    assert.equal(proximaVelocidadeDoCiclo(1.5), 2);
    assert.equal(proximaVelocidadeDoCiclo(2), 1);
  });

  it('valor fora da lista vai para a velocidade logo acima, ou volta para 1x', () => {
    assert.equal(proximaVelocidadeDoCiclo(1.25), 1.5);
    assert.equal(proximaVelocidadeDoCiclo(3), 1);
    assert.equal(proximaVelocidadeDoCiclo(Number.NaN), 1);
  });
});

describe('indiceVideoPrincipal', () => {
  it('escolhe o vídeo de maior área visível', () => {
    assert.equal(indiceVideoPrincipal([10, 30, 20]), 1);
  });

  it('empate: vale o primeiro da ordem da página', () => {
    assert.equal(indiceVideoPrincipal([30, 30, 10]), 0);
    assert.equal(indiceVideoPrincipal([0, 40, 40]), 1);
  });

  it('área zero, negativa ou inválida não conta', () => {
    assert.equal(indiceVideoPrincipal([0, Number.NaN, 5]), 2);
    assert.equal(indiceVideoPrincipal([-5, 3]), 1);
    assert.equal(indiceVideoPrincipal([0, 0]), -1);
    assert.equal(indiceVideoPrincipal([]), -1);
  });
});

describe('limitarVolume', () => {
  it('mantém o volume entre 0 e 1', () => {
    assert.equal(limitarVolume(-0.2), 0);
    assert.equal(limitarVolume(0.4), 0.4);
    assert.equal(limitarVolume(1.7), 1);
  });

  it('valor inválido vira mudo', () => {
    assert.equal(limitarVolume(Number.NaN), 0);
    assert.equal(limitarVolume(Number.POSITIVE_INFINITY), 0);
  });
});

describe('formatarTempo', () => {
  it('formata minutos e segundos com dois dígitos nos segundos', () => {
    assert.equal(formatarTempo(0), '0:00');
    assert.equal(formatarTempo(7), '0:07');
    assert.equal(formatarTempo(59.9), '0:59');
    assert.equal(formatarTempo(65), '1:05');
  });

  it('mostra horas quando passa de 1 hora', () => {
    assert.equal(formatarTempo(3600), '1:00:00');
    assert.equal(formatarTempo(3723), '1:02:03');
  });

  it('valor inválido ou negativo vira 0:00', () => {
    assert.equal(formatarTempo(Number.NaN), '0:00');
    assert.equal(formatarTempo(Number.POSITIVE_INFINITY), '0:00');
    assert.equal(formatarTempo(-5), '0:00');
  });
});

describe('rotuloVelocidade', () => {
  it('usa vírgula e o sufixo x', () => {
    assert.equal(rotuloVelocidade(1), '1x');
    assert.equal(rotuloVelocidade(2), '2x');
    assert.equal(rotuloVelocidade(1.5), '1,5x');
    assert.equal(rotuloVelocidade(2.5), '2,5x');
    assert.equal(rotuloVelocidade(0.75), '0,75x');
  });

  it('valor inválido vira 1x', () => {
    assert.equal(rotuloVelocidade(Number.NaN), '1x');
    assert.equal(rotuloVelocidade(0), '1x');
  });
});

describe('rotuloVolume', () => {
  it('mostra o volume em porcentagem, limitado a 0 e 100', () => {
    assert.equal(rotuloVolume(0.4), 'Volume 40%');
    assert.equal(rotuloVolume(0), 'Volume 0%');
    assert.equal(rotuloVolume(1.5), 'Volume 100%');
  });
});

describe('acaoDoTeclado', () => {
  it('setas andam o tempo em 5 s, e 10 s com Shift', () => {
    assert.deepEqual(acaoDoTeclado('ArrowLeft', false), { tipo: 'tempo', segundos: -5 });
    assert.deepEqual(acaoDoTeclado('ArrowRight', false), { tipo: 'tempo', segundos: 5 });
    assert.deepEqual(acaoDoTeclado('ArrowRight', true), { tipo: 'tempo', segundos: 10 });
  });

  it('setas para cima e para baixo mudam o volume em 5%', () => {
    assert.deepEqual(acaoDoTeclado('ArrowUp', false), { tipo: 'volume', delta: 0.05 });
    assert.deepEqual(acaoDoTeclado('ArrowDown', false), { tipo: 'volume', delta: -0.05 });
  });

  it('colchetes trocam a velocidade', () => {
    assert.deepEqual(acaoDoTeclado('[', false), { tipo: 'velocidade', direcao: -1 });
    assert.deepEqual(acaoDoTeclado(']', false), { tipo: 'velocidade', direcao: 1 });
  });

  it('M, espaço, P e L têm ação própria, com maiúscula ou minúscula onde for letra', () => {
    assert.deepEqual(acaoDoTeclado('m', false), { tipo: 'mudo' });
    assert.deepEqual(acaoDoTeclado('M', false), { tipo: 'mudo' });
    assert.deepEqual(acaoDoTeclado(' ', false), { tipo: 'playPausa' });
    assert.deepEqual(acaoDoTeclado('p', false), { tipo: 'pequena' });
    assert.deepEqual(acaoDoTeclado('L', false), { tipo: 'repetir' });
  });

  it('tecla que não é do player devolve null', () => {
    assert.equal(acaoDoTeclado('x', false), null);
    assert.equal(acaoDoTeclado('Enter', false), null);
  });
});

describe('tempoComPasso', () => {
  it('soma o passo e limita entre 0 e a duração', () => {
    assert.equal(tempoComPasso(10, -5, 100), 5);
    assert.equal(tempoComPasso(2, -5, 100), 0);
    assert.equal(tempoComPasso(98, 5, 100), 100);
  });

  it('sem duração conhecida não aplica o teto superior', () => {
    assert.equal(tempoComPasso(10, 5, Number.NaN), 15);
  });

  it('tempo atual inválido conta como 0', () => {
    assert.equal(tempoComPasso(Number.NaN, 5, 100), 5);
  });
});

describe('teclaDoPlayerAtiva', () => {
  const sem = {
    tecla: ' ',
    shift: false,
    mouseSobreVideo: false,
    focoNoPlayer: false,
    focoAlheio: false,
    focoNoControle: false,
  };

  it('sem mouse sobre o vídeo e sem foco no player, nenhuma tecla do player age', () => {
    assert.equal(teclaDoPlayerAtiva(sem), false);
    assert.equal(teclaDoPlayerAtiva({ ...sem, tecla: 'm' }), false);
  });

  it('com o mouse sobre o vídeo, espaço, setas e demais atalhos agem', () => {
    assert.equal(teclaDoPlayerAtiva({ ...sem, mouseSobreVideo: true }), true);
    assert.equal(teclaDoPlayerAtiva({ ...sem, mouseSobreVideo: true, tecla: 'ArrowUp' }), true);
    assert.equal(teclaDoPlayerAtiva({ ...sem, mouseSobreVideo: true, tecla: 'ArrowRight' }), true);
  });

  it('com foco no player e o mouse fora do vídeo, espaço age, mas setas só com Shift', () => {
    assert.equal(teclaDoPlayerAtiva({ ...sem, focoNoPlayer: true }), true);
    assert.equal(teclaDoPlayerAtiva({ ...sem, focoNoPlayer: true, tecla: 'ArrowLeft' }), false);
    assert.equal(teclaDoPlayerAtiva({ ...sem, focoNoPlayer: true, tecla: 'ArrowLeft', shift: true }), true);
  });

  it('foco em campo ou botão da página nunca deixa o player agir', () => {
    assert.equal(teclaDoPlayerAtiva({ ...sem, mouseSobreVideo: true, focoAlheio: true }), false);
    assert.equal(teclaDoPlayerAtiva({ ...sem, focoNoPlayer: true, focoAlheio: true }), false);
  });

  it('espaço com foco num botão ou controle nosso é do controle, não do vídeo', () => {
    assert.equal(teclaDoPlayerAtiva({ ...sem, focoNoPlayer: true, focoNoControle: true }), false);
    assert.equal(teclaDoPlayerAtiva({ ...sem, mouseSobreVideo: true, focoNoPlayer: true, focoNoControle: true }), false);
    assert.equal(teclaDoPlayerAtiva({ ...sem, mouseSobreVideo: true, focoNoControle: true, tecla: 'm' }), true);
  });
});

describe('setas no Reels e nos stories', () => {
  const base = {
    tecla: 'ArrowDown',
    shift: false,
    mouseSobreVideo: true,
    focoNoPlayer: false,
    focoAlheio: false,
    focoNoControle: false,
    setasDaPagina: true,
  };

  it('sem Shift, as setas ficam com o Instagram (trocar de Reels ou de story)', () => {
    for (const tecla of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      assert.equal(teclaDoPlayerAtiva({ ...base, tecla }), false, tecla);
    }
  });

  it('com Shift, as setas continuam do player (volume e tempo)', () => {
    assert.equal(teclaDoPlayerAtiva({ ...base, shift: true }), true);
    assert.equal(teclaDoPlayerAtiva({ ...base, tecla: 'ArrowLeft', shift: true }), true);
  });

  it('demais atalhos (mudo, espaço) seguem do player', () => {
    assert.equal(teclaDoPlayerAtiva({ ...base, tecla: 'm' }), true);
  });

  it('reconhece as rotas de Reels e stories', () => {
    assert.equal(rotaComSetasDaPagina('/reels/ABC123/'), true);
    assert.equal(rotaComSetasDaPagina('/reel/ABC123/'), true);
    assert.equal(rotaComSetasDaPagina('/stories/fulano/123/'), true);
    assert.equal(rotaComSetasDaPagina('/reels/'), true);
    assert.equal(rotaComSetasDaPagina('/p/ABC123/'), false);
    assert.equal(rotaComSetasDaPagina('/'), false);
  });
});

describe('origemDaMudancaDeVolume', () => {
  const agora = 100_000;

  it('logo depois de o vídeo começar, a mudança é da página (Reels novo com o volume antigo)', () => {
    assert.equal(
      origemDaMudancaDeVolume({ agora, ultimaInteracao: agora - 100, ponteiroPressionado: false, iniciouEm: agora - 300 }),
      'pagina'
    );
  });

  it('logo depois de um clique ou tecla, com o vídeo já tocando, é do usuário', () => {
    assert.equal(
      origemDaMudancaDeVolume({ agora, ultimaInteracao: agora - 200, ponteiroPressionado: false, iniciouEm: agora - 5000 }),
      'usuario'
    );
  });

  it('arrastando o controle de volume (botão ainda pressionado) é do usuário', () => {
    assert.equal(
      origemDaMudancaDeVolume({ agora, ultimaInteracao: agora - 4000, ponteiroPressionado: true, iniciouEm: agora - 9000 }),
      'usuario'
    );
  });

  it('sem interação recente, é da página', () => {
    assert.equal(
      origemDaMudancaDeVolume({ agora, ultimaInteracao: agora - 4000, ponteiroPressionado: false, iniciouEm: agora - 9000 }),
      'pagina'
    );
  });
});
