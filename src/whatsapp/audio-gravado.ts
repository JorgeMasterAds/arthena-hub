import { webFrame } from 'electron';

export interface ResultadoAudioGravado {
  ok: boolean;
  erro?: string;
}

/**
 * Executa no mundo principal da página do WhatsApp Web a gravação virtual do template de áudio:
 * 1. Decodifica o áudio (MP3, OGG, WAV, WEBM, M4A) via AudioContext;
 * 2. Intercepta uma única chamada de navigator.mediaDevices.getUserMedia devolvendo um MediaStream
 *    alimentado pelos bytes do template (com ondas sonoras reais e status "gravando áudio...");
 * 3. Aciona o botão de microfone do rodapé da conversa aberta;
 * 4. Ao término do áudio, clica em Enviar (ou Pausar, quando enviarDireto === false) e restaura o microfone real.
 */
export async function enviarTemplateComoAudioGravado(
  base64: string,
  mime: string,
  enviarDireto: boolean,
): Promise<ResultadoAudioGravado> {
  if (!base64 || !mime.startsWith('audio/')) {
    return { ok: false, erro: 'Template de áudio inválido.' };
  }

  const cargaSegura = JSON.stringify({ base64, mime, enviarDireto });
  const script = `(async function (dados) {
    var rodape = document.querySelector('#main footer');
    if (!rodape) {
      return { ok: false, erro: 'Abra uma conversa no WhatsApp antes de enviar o áudio.' };
    }

    function acharBotaoMicrofone() {
      var seletores = [
        '#main footer button[aria-label*="Mensagem de voz" i]',
        '#main footer button[aria-label*="Voice message" i]',
        '#main footer [data-testid="compose-btn-ptt"]',
        '#main footer button:has([data-icon="ptt"])',
        '#main footer button:has([data-icon="mic-outlined"])',
        '#main footer button:has([data-icon="mic"])',
        '#main footer span[data-icon="ptt"]',
        '#main footer span[data-icon="mic-outlined"]'
      ];
      for (var i = 0; i < seletores.length; i++) {
        var achado = document.querySelector(seletores[i]);
        if (achado) {
          return achado.closest('button') || achado;
        }
      }
      return null;
    }

    function acharBotaoEnviarAudio() {
      var seletores = [
        '#main footer button[aria-label*="Enviar" i]',
        '#main footer button[aria-label*="Send" i]',
        '#main footer [data-testid="send"]',
        '#main footer button:has([data-icon="send"])',
        '#main footer button:has([data-icon="wds-ic-send-filled"])',
        '#main footer span[data-icon="send"]',
        '#main footer span[data-icon="wds-ic-send-filled"]'
      ];
      for (var i = 0; i < seletores.length; i++) {
        var achado = document.querySelector(seletores[i]);
        if (achado) {
          return achado.closest('button') || achado;
        }
      }
      return null;
    }

    function acharBotaoPausarAudio() {
      var seletores = [
        '#main footer button[aria-label*="Pausar" i]',
        '#main footer button[aria-label*="Pause" i]',
        '#main footer button:has([data-icon*="pause"])'
      ];
      for (var i = 0; i < seletores.length; i++) {
        var achado = document.querySelector(seletores[i]);
        if (achado) {
          return achado.closest('button') || achado;
        }
      }
      return null;
    }

    function clicarElemento(el) {
      if (!el) return;
      try {
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
      } catch (e) {}
      if (typeof el.click === 'function') {
        el.click();
      }
    }

    var botaoMic = acharBotaoMicrofone();
    if (!botaoMic) {
      return {
        ok: false,
        erro: 'Deixe a caixa de texto vazia na conversa para o botão de microfone ficar disponível.'
      };
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return { ok: false, erro: 'Recurso de microfone indisponível nesta janela.' };
    }

    var binario = atob(dados.base64);
    var bytes = new Uint8Array(binario.length);
    for (var j = 0; j < binario.length; j++) {
      bytes[j] = binario.charCodeAt(j);
    }

    var Ctx = window.AudioContext || window.webkitAudioContext;
    var contexto = new Ctx();
    var audioBuffer;
    try {
      if (contexto.state === 'suspended') {
        await contexto.resume();
      }
      audioBuffer = await contexto.decodeAudioData(bytes.buffer.slice(0));
    } catch (erroDecode) {
      try { await contexto.close(); } catch (e) {}
      return { ok: false, erro: 'Não consegui decodificar este arquivo de áudio. Use MP3, OGG, WAV ou grave pelo painel.' };
    }

    var getUserMediaOriginal = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    var destino = contexto.createMediaStreamDestination();
    var fonte = contexto.createBufferSource();
    fonte.buffer = audioBuffer;
    fonte.connect(destino);

    var capturouStream = false;
    var resolverTermino;
    var promessaTermino = new Promise(function (resolve) {
      resolverTermino = resolve;
    });

    function restaurarGetUserMedia() {
      if (navigator.mediaDevices.getUserMedia !== getUserMediaOriginal) {
        navigator.mediaDevices.getUserMedia = getUserMediaOriginal;
      }
    }

    navigator.mediaDevices.getUserMedia = async function (constraints) {
      var pedeAudio = constraints && Boolean(constraints.audio);
      if (!pedeAudio || capturouStream) {
        return getUserMediaOriginal(constraints);
      }
      capturouStream = true;
      restaurarGetUserMedia();
      setTimeout(function () {
        try {
          fonte.start(0);
        } catch (e) {
          resolverTermino('erro-start');
        }
      }, 120);
      return destino.stream;
    };

    fonte.onended = function () {
      resolverTermino('fim');
    };

    var timerSeguranca = setTimeout(function () {
      resolverTermino('timeout');
    }, Math.ceil((audioBuffer.duration + 8) * 1000));

    try {
      clicarElemento(botaoMic);

      // Aguarda até 2.5s para o WhatsApp chamar getUserMedia
      var inicioEspera = Date.now();
      while (!capturouStream && Date.now() - inicioEspera < 2500) {
        await new Promise(function (r) { setTimeout(r, 80); });
      }

      if (!capturouStream) {
        restaurarGetUserMedia();
        clearTimeout(timerSeguranca);
        try { await contexto.close(); } catch (e) {}
        return { ok: false, erro: 'O WhatsApp não iniciou a gravação. Clique na conversa e tente novamente.' };
      }

      await promessaTermino;
      clearTimeout(timerSeguranca);
      await new Promise(function (r) { setTimeout(r, 350); });

      if (dados.enviarDireto) {
        var botaoEnviar = acharBotaoEnviarAudio();
        if (botaoEnviar) {
          clicarElemento(botaoEnviar);
        } else {
          var botaoPausaFallback = acharBotaoPausarAudio();
          if (botaoPausaFallback) clicarElemento(botaoPausaFallback);
        }
      } else {
        var botaoPausa = acharBotaoPausarAudio();
        if (botaoPausa) clicarElemento(botaoPausa);
      }

      destino.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      try { await contexto.close(); } catch (e) {}
      return { ok: true };
    } catch (erroGeral) {
      restaurarGetUserMedia();
      clearTimeout(timerSeguranca);
      destino.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      try { await contexto.close(); } catch (e) {}
      return { ok: false, erro: 'Falha ao gravar o áudio na conversa.' };
    }
  })(${cargaSegura});`;

  try {
    const resposta = (await webFrame.executeJavaScript(script, true)) as unknown;
    if (typeof resposta === 'object' && resposta !== null && 'ok' in resposta) {
      const tipada = resposta as ResultadoAudioGravado;
      return { ok: tipada.ok === true, erro: typeof tipada.erro === 'string' ? tipada.erro : undefined };
    }
    return { ok: false, erro: 'A página do WhatsApp não concluiu a gravação.' };
  } catch {
    return { ok: false, erro: 'Não consegui iniciar a gravação na página do WhatsApp.' };
  }
}
