import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, FolderOpen, Mic, Pause, Pencil, Play, Square, Trash2, Send } from 'lucide-react';
import type { ModeloAudio } from '../../core/tipos';
import { CampoTexto } from '../componentes/CampoTexto';
import { ConfirmarAcao } from '../componentes/ConfirmarAcao';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../componentes/Estados';
import { CartaoLuz } from '../componentes/efeitos/cartao-luz';
import { ContadorAnimado } from '../componentes/efeitos/contador';
import { Badge } from '../componentes/ui/badge';
import { Button } from '../componentes/ui/button';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';

interface PropsTelaAudios {
  contaId: string | null;
  contatoAberto: string | null;
}

interface RascunhoAudio {
  id: string | null;
  titulo: string;
  mime: string | null;
  base64: string | null;
  duracaoSegundos: number | null;
  origemRotulo: string | null;
}

const formatadorDecimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatarTamanho(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1000) return `${formatadorDecimal.format(kb)} KB`;
  return `${formatadorDecimal.format(bytes / (1024 * 1024))} MB`;
}

function formatarDuracao(segundos: number | null): string {
  if (segundos === null || !Number.isFinite(segundos) || segundos <= 0) return '';
  const total = Math.round(segundos);
  const min = Math.floor(total / 60);
  const seg = total % 60;
  return `${min}:${String(seg).padStart(2, '0')}`;
}

async function blobParaBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const bloco = 32768;
  const partes: string[] = [];
  for (let i = 0; i < bytes.length; i += bloco) {
    partes.push(String.fromCharCode(...bytes.subarray(i, i + bloco)));
  }
  return btoa(partes.join(''));
}

export function TelaAudios({ contaId, contatoAberto }: PropsTelaAudios) {
  const [modelos, setModelos] = useState<ModeloAudio[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [busca, setBusca] = useState('');

  const [rascunho, setRascunho] = useState<RascunhoAudio | null>(null);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const [gravandoMic, setGravandoMic] = useState(false);
  const [segundosMic, setSegundosMic] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamMicRef = useRef<MediaStream | null>(null);
  const timerMicRef = useRef<number | null>(null);
  const chunksMicRef = useRef<Blob[]>([]);
  const inicioMicRef = useRef<number>(0);

  const [tocandoId, setTocandoId] = useState<string | null>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const [enviandoId, setEnviandoId] = useState<string | null>(null);
  const [paraExcluir, setParaExcluir] = useState<ModeloAudio | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErroLista(null);
    const r = await resultadoSeguro(window.arthenaZap.modelosAudio.listar());
    setCarregando(false);
    if (r.ok) setModelos(r.dados);
    else setErroLista(r.erro);
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function pararGravacaoMicInterno(): void {
    if (timerMicRef.current !== null) {
      window.clearInterval(timerMicRef.current);
      timerMicRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignora parada duplicada.
      }
    }
    if (streamMicRef.current) {
      for (const track of streamMicRef.current.getTracks()) {
        track.stop();
      }
      streamMicRef.current = null;
    }
    setGravandoMic(false);
  }

  useEffect(() => {
    return () => {
      pararGravacaoMicInterno();
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current = null;
      }
    };
  }, []);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (termo === '') return modelos;
    return modelos.filter((item) => item.titulo.toLowerCase().includes(termo));
  }, [modelos, busca]);

  function abrirNovoFormulario(): void {
    pararGravacaoMicInterno();
    setTentouSalvar(false);
    setRascunho({
      id: null,
      titulo: '',
      mime: null,
      base64: null,
      duracaoSegundos: null,
      origemRotulo: null,
    });
  }

  function abrirEdicao(modelo: ModeloAudio): void {
    pararGravacaoMicInterno();
    setTentouSalvar(false);
    setRascunho({
      id: modelo.id,
      titulo: modelo.titulo,
      mime: null,
      base64: null,
      duracaoSegundos: modelo.duracaoSegundos,
      origemRotulo: 'Áudio atual mantido (grave ou escolha outro se quiser substituir)',
    });
  }

  function fecharFormulario(): void {
    pararGravacaoMicInterno();
    setRascunho(null);
    setTentouSalvar(false);
  }

  async function iniciarGravacaoPeloMicrofone(): Promise<void> {
    if (gravandoMic) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamMicRef.current = stream;
      chunksMicRef.current = [];
      const mimePreferido = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : 'audio/webm';
      const gravador = new MediaRecorder(stream, { mimeType: mimePreferido });
      mediaRecorderRef.current = gravador;
      inicioMicRef.current = Date.now();
      setSegundosMic(0);
      setGravandoMic(true);

      gravador.ondataavailable = (evento) => {
        if (evento.data.size > 0) chunksMicRef.current.push(evento.data);
      };

      gravador.onstop = () => {
        const duracao = Math.max(1, Math.round((Date.now() - inicioMicRef.current) / 1000));
        const blob = new Blob(chunksMicRef.current, { type: gravador.mimeType || 'audio/webm' });
        chunksMicRef.current = [];
        void blobParaBase64(blob).then((base64) => {
          setRascunho((atual) => ({
            id: atual?.id ?? null,
            titulo: atual?.titulo ?? '',
            mime: (gravador.mimeType || 'audio/webm').split(';')[0],
            base64,
            duracaoSegundos: duracao,
            origemRotulo: `Gravado pelo microfone (${formatarDuracao(duracao)})`,
          }));
        });
      };

      gravador.start();
      timerMicRef.current = window.setInterval(() => {
        setSegundosMic(Math.floor((Date.now() - inicioMicRef.current) / 1000));
      }, 500);

      if (rascunho === null) {
        setRascunho({
          id: null,
          titulo: '',
          mime: null,
          base64: null,
          duracaoSegundos: null,
          origemRotulo: null,
        });
      }
    } catch {
      pararGravacaoMicInterno();
      avisar('erro', 'Não consegui acessar o microfone. Verifique a permissão de áudio no Windows.');
    }
  }

  async function escolherArquivoComputador(): Promise<void> {
    pararGravacaoMicInterno();
    const r = await resultadoSeguro(window.arthenaZap.modelosAudio.escolherArquivo());
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    if (r.dados === null) return;
    const escolhido = r.dados;

    // Mede a duração real do arquivo carregado
    let duracaoMedida: number | null = null;
    try {
      duracaoMedida = await new Promise<number | null>((resolve) => {
        const el = new Audio(`data:${escolhido.mime};base64,${escolhido.base64}`);
        el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) ? Math.round(el.duration) : null);
        el.onerror = () => resolve(null);
      });
    } catch {
      duracaoMedida = null;
    }

    setRascunho((atual) => ({
      id: atual?.id ?? null,
      titulo: atual && atual.titulo.trim() !== '' ? atual.titulo : escolhido.nomeSugerido,
      mime: escolhido.mime,
      base64: escolhido.base64,
      duracaoSegundos: duracaoMedida,
      origemRotulo: `Arquivo: ${escolhido.nomeSugerido} (${formatarTamanho(escolhido.tamanhoBytes)})`,
    }));
  }

  async function salvarTemplate(): Promise<void> {
    if (rascunho === null || salvando || gravandoMic) return;
    setTentouSalvar(true);
    if (rascunho.titulo.trim() === '') return;
    if (rascunho.id === null && rascunho.base64 === null) {
      avisar('erro', 'Grave um áudio ou escolha um arquivo do computador antes de salvar.');
      return;
    }

    setSalvando(true);
    const r = await resultadoSeguro(
      window.arthenaZap.modelosAudio.salvar({
        ...(rascunho.id !== null ? { id: rascunho.id } : {}),
        titulo: rascunho.titulo.trim(),
        ...(rascunho.base64 !== null && rascunho.mime !== null
          ? { mime: rascunho.mime, base64: rascunho.base64, duracaoSegundos: rascunho.duracaoSegundos }
          : {}),
      }),
    );
    setSalvando(false);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    avisar('sucesso', 'Template de áudio salvo.');
    fecharFormulario();
    void carregar();
  }

  async function alternarPrevia(modelo: ModeloAudio): Promise<void> {
    if (tocandoId === modelo.id) {
      audioPreviewRef.current?.pause();
      audioPreviewRef.current = null;
      setTocandoId(null);
      return;
    }
    audioPreviewRef.current?.pause();
    const r = await resultadoSeguro(window.arthenaZap.modelosAudio.obterAudio(modelo.id));
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    const player = new Audio(`data:${r.dados.mime};base64,${r.dados.base64}`);
    audioPreviewRef.current = player;
    setTocandoId(modelo.id);
    player.onended = () => setTocandoId(null);
    player.onerror = () => {
      setTocandoId(null);
      avisar('erro', 'Não consegui reproduzir este áudio.');
    };
    void player.play();
  }

  async function enviarNaConversa(modelo: ModeloAudio, enviarDireto: boolean): Promise<void> {
    if (contaId === null) {
      avisar('erro', 'Selecione uma conta do WhatsApp primeiro.');
      return;
    }
    if (contatoAberto === null) {
      avisar('erro', 'Abra uma conversa no WhatsApp antes de enviar o áudio.');
      return;
    }
    if (enviandoId !== null) return;

    setEnviandoId(modelo.id);
    avisar('info', `Gravando "${modelo.titulo}" na conversa com ${contatoAberto}…`);
    const r = await resultadoSeguro(window.arthenaZap.modelosAudio.enviarComoGravado(contaId, modelo.id, enviarDireto));
    setEnviandoId(null);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    avisar(
      'sucesso',
      enviarDireto ? 'Áudio gravado e enviado na conversa.' : 'Áudio gravado e pronto na barra da conversa.',
    );
    void carregar();
  }

  async function confirmarExclusao(): Promise<void> {
    if (paraExcluir === null || excluindo) return;
    setExcluindo(true);
    const r = await resultadoSeguro(window.arthenaZap.modelosAudio.excluir(paraExcluir.id));
    setExcluindo(false);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    setParaExcluir(null);
    avisar('sucesso', 'Template de áudio excluído.');
    void carregar();
  }

  const erroTitulo = rascunho !== null && tentouSalvar && rascunho.titulo.trim() === '' ? 'Informe um título.' : null;

  return (
    <section className="flex flex-col gap-3" data-testid="painel-audios">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Templates de áudio</h2>
          <Badge variante="neutro" data-testid="audios-contagem">
            <ContadorAnimado valor={modelos.length} />
          </Badge>
        </div>
        {rascunho === null ? (
          <Button variante="primario" tamanho="pequeno" onClick={abrirNovoFormulario} data-testid="audio-novo-template">
            <Mic className="size-3.5" aria-hidden="true" />
            Novo áudio
          </Button>
        ) : null}
      </div>

      <p className="text-[12px] leading-snug text-muted-foreground">
        Salve áudios prontos para enviar na conversa aberta como se tivessem sido gravados na hora.
      </p>

      {modelos.length > 0 ? (
        <CampoTexto
          id="busca-templates-audio"
          data-testid="audios-busca"
          rotulo="Buscar"
          placeholder="Buscar template de áudio"
          valor={busca}
          onChange={setBusca}
        />
      ) : null}

      {rascunho !== null ? (
        <form
          className="flex flex-col gap-3 rounded-[var(--radius-xl)] border border-border bg-card p-4"
          data-testid="audios-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void salvarTemplate();
          }}
        >
          <h3 className="text-[13.5px] font-semibold">
            {rascunho.id === null ? 'Novo template de áudio' : 'Editar template de áudio'}
          </h3>

          <CampoTexto
            id="titulo-template-audio"
            data-testid="audios-titulo"
            rotulo="Título do áudio"
            placeholder="Ex.: Boas-vindas comercial"
            maxLength={80}
            valor={rascunho.titulo}
            onChange={(valor) => setRascunho((atual) => (atual ? { ...atual, titulo: valor } : atual))}
            erro={erroTitulo}
            desabilitado={salvando}
            autoFocus
          />

          <div className="flex flex-wrap items-center gap-2">
            {gravandoMic ? (
              <Button
                type="button"
                variante="primario"
                tamanho="pequeno"
                onClick={pararGravacaoMicInterno}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                data-testid="audios-parar-mic"
              >
                <Square className="size-3.5" aria-hidden="true" />
                Parar gravação ({formatarDuracao(segundosMic || 1)})
              </Button>
            ) : (
              <Button
                type="button"
                variante="secundario"
                tamanho="pequeno"
                disabled={salvando}
                onClick={() => void iniciarGravacaoPeloMicrofone()}
                data-testid="audios-gravar-mic"
              >
                <Mic className="size-3.5" aria-hidden="true" />
                Gravar agora
              </Button>
            )}

            <Button
              type="button"
              variante="secundario"
              tamanho="pequeno"
              disabled={salvando || gravandoMic}
              onClick={() => void escolherArquivoComputador()}
              data-testid="audios-importar-arquivo"
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
              Escolher arquivo
            </Button>
          </div>

          {rascunho.origemRotulo ? (
            <p className="text-[12px] text-muted-foreground">{rascunho.origemRotulo}</p>
          ) : null}

          {rascunho.base64 && rascunho.mime ? (
            <audio
              controls
              src={`data:${rascunho.mime};base64,${rascunho.base64}`}
              className="h-9 w-full"
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button type="button" variante="fantasma" tamanho="pequeno" disabled={salvando} onClick={fecharFormulario}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variante="primario"
              tamanho="pequeno"
              carregando={salvando}
              disabled={gravandoMic}
              data-testid="audios-salvar-template"
            >
              Salvar template
            </Button>
          </div>
        </form>
      ) : null}

      {erroLista !== null ? (
        <EstadoErro mensagem={erroLista} onTentar={() => void carregar()} testidTentar="audios-tentar-novo" />
      ) : null}

      {carregando && modelos.length === 0 ? <CarregandoLista linhas={2} /> : null}

      {!carregando && erroLista === null && visiveis.length === 0 ? (
        <EstadoVazio
          className="px-2 py-6"
          icone={AudioLines}
          titulo={modelos.length === 0 ? 'Nenhum template de áudio salvo.' : 'Nenhum áudio encontrado na busca.'}
          texto={
            modelos.length === 0
              ? 'Grave pelo microfone ou importe um arquivo para enviar áudios como gravados na hora.'
              : undefined
          }
        />
      ) : null}

      <div className="flex flex-col gap-2.5" data-testid="audios-lista">
        {visiveis.map((modelo) => {
          const tocando = tocandoId === modelo.id;
          const enviandoEste = enviandoId === modelo.id;
          const duracaoTxt = formatarDuracao(modelo.duracaoSegundos);

          return (
            <CartaoLuz key={modelo.id} className="flex flex-col gap-2.5 p-3.5" data-testid="audio-template-item">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <strong className="truncate text-[13.5px] font-semibold text-foreground">{modelo.titulo}</strong>
                  <span className="text-[11.5px] tabular-nums text-muted-foreground">
                    {[duracaoTxt, formatarTamanho(modelo.tamanhoBytes), modelo.usos > 0 ? `${modelo.usos} envios` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variante="fantasma"
                    tamanho="icone"
                    aria-label={tocando ? 'Pausar prévia' : 'Ouvir prévia'}
                    title={tocando ? 'Pausar prévia' : 'Ouvir prévia'}
                    onClick={() => void alternarPrevia(modelo)}
                    data-testid="audio-ouvir-previa"
                  >
                    {tocando ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                  </Button>
                  <Button
                    variante="fantasma"
                    tamanho="icone"
                    aria-label="Editar título"
                    title="Editar título"
                    onClick={() => abrirEdicao(modelo)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    variante="fantasma"
                    tamanho="icone"
                    aria-label="Excluir template"
                    title="Excluir template"
                    onClick={() => setParaExcluir(modelo)}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variante="primario"
                  tamanho="pequeno"
                  carregando={enviandoEste}
                  disabled={enviandoId !== null || contatoAberto === null}
                  onClick={() => void enviarNaConversa(modelo, true)}
                  title={
                    contatoAberto === null
                      ? 'Abra uma conversa no WhatsApp com a caixa de texto vazia para enviar'
                      : `Gravar e enviar para ${contatoAberto}`
                  }
                  data-testid="audio-enviar-gravado"
                >
                  {enviandoEste ? null : <Send className="size-3.5" aria-hidden="true" />}
                  {enviandoEste ? 'Gravando na conversa…' : 'Enviar como gravado'}
                </Button>
                <Button
                  variante="secundario"
                  tamanho="pequeno"
                  disabled={enviandoId !== null || contatoAberto === null}
                  onClick={() => void enviarNaConversa(modelo, false)}
                  title="Grava na conversa e deixa pausado na barra para você revisar antes de enviar"
                  data-testid="audio-preparar-gravado"
                >
                  Só preparar
                </Button>
              </div>
            </CartaoLuz>
          );
        })}
      </div>

      <ConfirmarAcao
        aberto={paraExcluir !== null}
        titulo={paraExcluir ? `Excluir "${paraExcluir.titulo}"?` : 'Excluir template?'}
        descricao="Este template de áudio será apagado do computador."
        textoConfirmar="Excluir"
        perigoso
        carregando={excluindo}
        onConfirmar={() => void confirmarExclusao()}
        onCancelar={() => {
          if (!excluindo) setParaExcluir(null);
        }}
      />
    </section>
  );
}
