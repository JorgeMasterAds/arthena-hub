import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, Eye, FolderOpen, PauseCircle } from 'lucide-react';
import { modoPausaEstaAtivo, type InfoAppInsta, type PreferenciasInsta, type ResultadoDiagnosticoConexao } from '../../nucleo/tipos';
import { TituloSecao } from '../../../painel/componentes/integracoes/Blocos';
import { CartaoLuz } from '../../../painel/componentes/efeitos/cartao-luz';
import { TituloBrilho } from '../../../painel/componentes/efeitos/titulo-brilho';
import { CarregandoLista, EstadoErro } from '../../../painel/componentes/Estados';
import { Badge } from '../../../painel/componentes/ui/badge';
import { Button } from '../../../painel/componentes/ui/button';
import { RadioGroup, RadioGroupItem } from '../../../painel/componentes/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../painel/componentes/ui/select';
import { Skeleton } from '../../../painel/componentes/ui/skeleton';
import { avisar } from '../../../painel/lib/avisos';
import { useTema, type TemaPreferido } from '../../../painel/lib/tema';
import { cn } from '../../../painel/lib/utils';
import { MarcaInsta } from '../componentes/MarcaInsta';
import { SecaoContas } from '../componentes/SecaoContas';
import { pontePronta, resultadoSeguro } from '../ponte';

const VELOCIDADES_PADRAO = [1, 1.5, 2];

const OPCOES_TEMA: { valor: TemaPreferido; rotulo: string; padrao?: boolean }[] = [
  { valor: 'escuro', rotulo: 'Escuro', padrao: true },
  { valor: 'claro', rotulo: 'Claro' },
];

export interface TelaConfiguracoesProps {
  aoVoltar(): void;
}

/**
 * Configurações: contas (nome, foto e remoção), painel e avisos, player, pasta de downloads, aparência e o sobre do app.
 * Cada mudança grava na hora. Se a gravação falha, aparece o motivo e a tela continua mostrando o valor salvo.
 */
export function TelaConfiguracoes({ aoVoltar }: TelaConfiguracoesProps) {
  const { tema, definirTema } = useTema();
  const [preferencias, setPreferencias] = useState<PreferenciasInsta | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [escolhendoPasta, setEscolhendoPasta] = useState(false);
  const [info, setInfo] = useState<InfoAppInsta | null>(null);
  const [erroInfo, setErroInfo] = useState<string | null>(null);
  const [testando, setTestando] = useState(false);
  const [diagnostico, setDiagnostico] = useState<ResultadoDiagnosticoConexao | null>(null);
  const [erroDiagnostico, setErroDiagnostico] = useState<string | null>(null);

  const carregarPreferencias = useCallback(async () => {
    setErroCarga(null);
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.obter());
    if (r.ok) setPreferencias(r.dados);
    else setErroCarga(r.erro);
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaInsta.eventos.aoPreferenciasMudarem((novas) => setPreferencias(novas));
    void carregarPreferencias();
    return cancelarEscuta;
  }, [carregarPreferencias]);

  useEffect(() => {
    if (!pontePronta()) return;
    let ativo = true;
    void resultadoSeguro(window.arthenaInsta.app.info()).then((r) => {
      if (!ativo) return;
      if (r.ok) setInfo(r.dados);
      else setErroInfo(r.erro);
    });
    return () => {
      ativo = false;
    };
  }, []);

  async function salvar(parcial: Partial<PreferenciasInsta>, avisoSucesso?: string) {
    if (gravando) return;
    setGravando(true);
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.salvar(parcial));
    setGravando(false);
    if (r.ok) {
      setPreferencias(r.dados);
      if (avisoSucesso) avisar('sucesso', avisoSucesso);
    } else {
      avisar('erro', r.erro);
    }
  }

  async function escolherPasta() {
    if (escolhendoPasta) return;
    setEscolhendoPasta(true);
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.escolherPastaDownloads());
    setEscolhendoPasta(false);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    // Cancelar o seletor não muda a pasta.
    if (r.dados === null) return;
    await carregarPreferencias();
    avisar('sucesso', 'Pasta de downloads atualizada.');
  }

  // Teste de conexão: só leitura, uns 20 segundos. O botão fica bloqueado enquanto roda.
  async function testarConexao() {
    if (testando) return;
    setTestando(true);
    setDiagnostico(null);
    setErroDiagnostico(null);
    const r = await resultadoSeguro(window.arthenaInsta.diagnostico.testarConexao());
    setTestando(false);
    if (r.ok) setDiagnostico(r.dados);
    else setErroDiagnostico(r.erro);
  }

  // Sem pasta escolhida, a pasta em uso é a padrão, que o processo principal informa em app.info.
  const pastaAtual = preferencias?.pastaDownloads ?? info?.pastaDownloads ?? null;
  const velocidades = preferencias
    ? [...new Set([...VELOCIDADES_PADRAO, preferencias.velocidadePadrao])].sort((a, b) => a - b)
    : [];

  return (
    <section className="flex flex-col gap-4" data-testid="tela-configuracoes" aria-labelledby="titulo-configuracoes">
      <div className="flex items-center gap-2">
        <Button variante="fantasma" tamanho="pequeno" data-testid="botao-voltar-config" onClick={aoVoltar}>
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Voltar
        </Button>
        <h2 id="titulo-configuracoes" className="text-[15px] font-semibold tracking-[-0.01em]">
          Configurações
        </h2>
      </div>

      <p
        data-testid="aviso-so-leitura"
        className="flex gap-2.5 rounded-[var(--radius)] border border-border bg-secondary/40 px-3 py-2.5 text-[12.5px] leading-relaxed"
      >
        <Eye className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span>O Arthena Hub só lê. Ele nunca segue, deixa de seguir, curte, comenta ou envia mensagens por você.</span>
      </p>

      <SecaoContas />

      {erroCarga && !preferencias ? (
        <EstadoErro
          mensagem={erroCarga}
          onTentar={() => void carregarPreferencias()}
          testid="erro-preferencias"
          testidTentar="tentar-preferencias"
        />
      ) : null}
      {!preferencias && !erroCarga ? <CarregandoLista linhas={3} /> : null}

      {preferencias ? (
        <>
          <CartaoLuz className="flex flex-col gap-4 p-4" aria-labelledby="titulo-painel">
            <TituloSecao id="titulo-painel">Painel e avisos</TituloSecao>
            <LinhaAjuste
              rotuloId="rotulo-painel-direita"
              titulo="Painel à direita"
              ajuda="Ligado: o painel fica do lado direito da janela. Desligado: do lado esquerdo."
            >
              <Interruptor
                rotuloId="rotulo-painel-direita"
                marcado={preferencias.painelADireita}
                desabilitado={gravando}
                testid="pref-painel-direita"
                onMudar={(valor) => void salvar({ painelADireita: valor })}
              />
            </LinhaAjuste>
            <LinhaAjuste
              rotuloId="rotulo-avisos-sistema"
              titulo="Avisos do sistema"
              ajuda="Mostra um aviso do sistema quando uma conta tem avisos não lidos."
            >
              <Interruptor
                rotuloId="rotulo-avisos-sistema"
                marcado={!preferencias.notificacoesDesligadas}
                desabilitado={gravando}
                testid="pref-avisos-sistema"
                onMudar={(valor) => void salvar({ notificacoesDesligadas: !valor })}
              />
            </LinhaAjuste>
          </CartaoLuz>

          <CartaoLuz className="flex flex-col gap-4 p-4" aria-labelledby="titulo-modo-pausa">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TituloSecao id="titulo-modo-pausa">Modo Pausa</TituloSecao>
                {modoPausaEstaAtivo(preferencias) ? (
                  <Badge variante="acento" className="bg-amber-500/20 text-amber-300 border-amber-500/30 gap-1 text-[11px]">
                    <PauseCircle className="size-3" />
                    Pausado
                  </Badge>
                ) : (
                  <Badge variante="neutro" className="text-[11px]">
                    Normal
                  </Badge>
                )}
              </div>
            </div>

            <p className="text-[12px] leading-relaxed text-muted-foreground">
              Silencia notificações, alertas e avisos sonoros do Instagram para você focar sem interrupções.
            </p>

            <LinhaAjuste
              rotuloId="rotulo-ativar-modo-pausa"
              titulo="Ativar Modo Pausa"
              ajuda="Silencia todas as notificações das contas do Instagram."
            >
              <Interruptor
                rotuloId="rotulo-ativar-modo-pausa"
                marcado={modoPausaEstaAtivo(preferencias)}
                desabilitado={gravando}
                testid="pref-modo-pausa"
                onMudar={(ativo) => {
                  if (ativo) {
                    void salvar({ modoPausa: true, modoPausaAte: null }, 'Modo Pausa ativado: notificações silenciadas.');
                  } else {
                    void salvar({ modoPausa: false, modoPausaAte: null }, 'Modo Pausa desativado: notificações reativadas.');
                  }
                }}
              />
            </LinhaAjuste>

            {modoPausaEstaAtivo(preferencias) ? (
              <div className="flex flex-col gap-2 pt-2 border-t border-border/50">
                <span className="text-[11.5px] font-medium text-muted-foreground">Pausar por tempo determinado:</span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { rotulo: '30 min', minutos: 30 },
                    { rotulo: '1 hora', minutos: 60 },
                    { rotulo: '2 horas', minutos: 120 },
                    { rotulo: '8 horas', minutos: 480 },
                    { rotulo: 'Até eu desativar', minutos: 0 },
                  ].map((opcao) => (
                    <Button
                      key={opcao.rotulo}
                      variante={
                        (opcao.minutos === 0 && preferencias.modoPausaAte === null) ||
                        (opcao.minutos > 0 && preferencias.modoPausaAte !== null)
                          ? 'secundario'
                          : 'fantasma'
                      }
                      tamanho="pequeno"
                      disabled={gravando}
                      onClick={() => {
                        if (opcao.minutos === 0) {
                          void salvar({ modoPausa: true, modoPausaAte: null }, 'Pausa por tempo indeterminado.');
                        } else {
                          const dataLimite = new Date(Date.now() + opcao.minutos * 60 * 1000).toISOString();
                          void salvar(
                            { modoPausa: true, modoPausaAte: dataLimite },
                            `Pausado por ${opcao.rotulo}.`
                          );
                        }
                      }}
                    >
                      {opcao.rotulo}
                    </Button>
                  ))}
                </div>
                {preferencias.modoPausaAte ? (
                  <p className="text-[11.5px] text-amber-400/90 mt-1">
                    Ativo até {new Date(preferencias.modoPausaAte).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                  </p>
                ) : null}
              </div>
            ) : null}
          </CartaoLuz>

          <CartaoLuz className="flex flex-col gap-4 p-4" aria-labelledby="titulo-player">
            <TituloSecao id="titulo-player">Player de vídeo</TituloSecao>
            <LinhaAjuste
              rotuloId="rotulo-velocidade"
              titulo="Velocidade padrão"
              ajuda="Vale para todo vídeo que abrir. Dá para mudar na barra do próprio vídeo."
            >
              <Select
                value={String(preferencias.velocidadePadrao)}
                onValueChange={(valor) => void salvar({ velocidadePadrao: Number(valor) })}
                disabled={gravando}
              >
                <SelectTrigger aria-labelledby="rotulo-velocidade" data-testid="pref-velocidade" className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {velocidades.map((valor) => (
                    <SelectItem key={valor} value={String(valor)}>
                      {rotuloVelocidade(valor)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </LinhaAjuste>
            <LinhaAjuste
              rotuloId="rotulo-video-som"
              titulo="Vídeos com som"
              ajuda="O Instagram abre os vídeos mudos. Ligado: o player já abre com som."
            >
              <Interruptor
                rotuloId="rotulo-video-som"
                marcado={preferencias.somLigadoPadrao}
                desabilitado={gravando}
                testid="pref-video-som"
                onMudar={(valor) => void salvar({ somLigadoPadrao: valor })}
              />
            </LinhaAjuste>
            <LinhaAjuste
              rotuloId="rotulo-avancar-reels"
              titulo="Avançar sozinho no Reels"
              ajuda="Quando um Reel termina, passa para o próximo."
            >
              <Interruptor
                rotuloId="rotulo-avancar-reels"
                marcado={preferencias.avancarReelsSozinho}
                desabilitado={gravando}
                testid="pref-avancar-reels"
                onMudar={(valor) => void salvar({ avancarReelsSozinho: valor })}
              />
            </LinhaAjuste>
          </CartaoLuz>

          <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-downloads">
            <TituloSecao id="titulo-downloads">Downloads</TituloSecao>
            {pastaAtual !== null ? (
              <p className="text-[12px] break-all text-muted-foreground" data-testid="pref-pasta-downloads">
                {pastaAtual}
              </p>
            ) : erroInfo ? (
              <p className="text-[12px] text-destructive">Não consegui ler a pasta de downloads. Feche e abra o app de novo.</p>
            ) : (
              <Skeleton className="h-4 w-4/5" />
            )}
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              {preferencias.pastaDownloads ? 'Pasta escolhida por você.' : 'Pasta padrão do app.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variante="secundario"
                tamanho="pequeno"
                carregando={escolhendoPasta}
                disabled={gravando}
                data-testid="pref-escolher-pasta"
                onClick={() => void escolherPasta()}
              >
                {escolhendoPasta ? null : <FolderOpen className="size-3.5" aria-hidden="true" />}
                Escolher pasta
              </Button>
              <Button
                variante="fantasma"
                tamanho="pequeno"
                disabled={gravando || preferencias.pastaDownloads === null}
                data-testid="pref-pasta-padrao"
                onClick={() => void salvar({ pastaDownloads: null }, 'A pasta de downloads voltou ao padrão.')}
              >
                Voltar ao padrão
              </Button>
            </div>
          </CartaoLuz>
        </>
      ) : null}

      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-aparencia">
        <TituloSecao id="titulo-aparencia">Aparência</TituloSecao>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          O escuro vem por padrão. A escolha fica guardada neste computador.
        </p>
        <RadioGroup
          aria-label="Tema do painel"
          value={tema}
          onValueChange={(valor) => definirTema(valor as TemaPreferido)}
          className="grid grid-cols-2 gap-2"
        >
          {OPCOES_TEMA.map((opcao) => (
            <label
              key={opcao.valor}
              className="flex cursor-pointer items-center gap-2.5 rounded-[var(--radius)] border border-border bg-secondary/40 px-3 py-2.5 text-[13px] transition-colors hover:bg-secondary has-[[data-state=checked]]:bg-accent has-[[data-state=checked]]:ring-1 has-[[data-state=checked]]:ring-primary/45"
            >
              <RadioGroupItem value={opcao.valor} data-testid={`tema-${opcao.valor}`} />
              <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                {opcao.rotulo}
                {opcao.padrao ? <Badge variante="neutro">Padrão</Badge> : null}
              </span>
            </label>
          ))}
        </RadioGroup>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-sobre">
        <div className="flex items-center gap-3">
          <MarcaInsta tamanho={44} className="drop-shadow-[0_8px_22px_rgba(221,42,123,0.3)]" />
          <div className="min-w-0">
            <h3 id="titulo-sobre" className="text-[15px] font-semibold tracking-[-0.01em]">
              <TituloBrilho>{info?.nome ?? 'Arthena Hub'}</TituloBrilho>
            </h3>
            {info ? <p className="text-[12.5px] tabular-nums text-muted-foreground">Versão {info.versao}</p> : null}
          </div>
        </div>
        {erroInfo ? (
          <p role="alert" className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive">
            {erroInfo}
          </p>
        ) : null}
        {!info && !erroInfo ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ) : null}
        <ul className="flex flex-col gap-1 text-[12.5px] text-muted-foreground">
          <li>Licença MIT</li>
          {info ? <li>Plataforma: {info.plataforma}</li> : null}
        </ul>
        <p className="text-[12.5px]">Arthena Hub, por JM Ads (@jorgemaster.ads)</p>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-diagnostico">
        <TituloSecao id="titulo-diagnostico">Diagnóstico do Instagram</TituloSecao>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          Faz 4 leituras, uma de cada vez, para ver se o Instagram recusa a conta ou a internet. Só lê: não muda nada na conta.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variante="secundario"
            tamanho="pequeno"
            carregando={testando}
            data-testid="botao-diagnostico-conexao"
            onClick={() => void testarConexao()}
          >
            {testando ? 'Testando… leva uns 20 segundos' : 'Testar conexão com o Instagram'}
          </Button>
        </div>
        {erroDiagnostico ? (
          <p role="alert" className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive">
            {erroDiagnostico}
          </p>
        ) : null}
        {diagnostico ? (
          <>
            <ul data-testid="resultado-diagnostico" className="flex flex-col gap-1.5 text-[12.5px] leading-relaxed">
              {diagnostico.linhas.map((linha, indice) => (
                <li key={indice} className="rounded-[var(--radius)] bg-secondary/40 px-3 py-2">
                  {linha}
                </li>
              ))}
            </ul>
            <p className="text-[12px] break-all text-muted-foreground">
              {diagnostico.arquivo
                ? `Resultado salvo em: ${diagnostico.arquivo}`
                : 'Não consegui gravar o arquivo do resultado. As linhas acima valem mesmo assim.'}
            </p>
          </>
        ) : null}
      </CartaoLuz>
    </section>
  );
}

function rotuloVelocidade(valor: number): string {
  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}x`;
}

interface LinhaAjusteProps {
  rotuloId: string;
  titulo: string;
  ajuda: string;
  children: ReactNode;
}

/** Uma linha de ajuste: nome e explicação à esquerda, o controle à direita. */
function LinhaAjuste({ rotuloId, titulo, ajuda, children }: LinhaAjusteProps) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p id={rotuloId} className="text-[13px] font-medium">
          {titulo}
        </p>
        <p className="text-[12px] leading-snug text-muted-foreground">{ajuda}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

interface InterruptorProps {
  rotuloId: string;
  marcado: boolean;
  desabilitado: boolean;
  testid: string;
  onMudar: (marcado: boolean) => void;
}

/** Ligado ou desligado (role switch). O Zap não tem este controle, então ele fica aqui. */
function Interruptor({ rotuloId, marcado, desabilitado, testid, onMudar }: InterruptorProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={marcado}
      aria-labelledby={rotuloId}
      data-testid={testid}
      disabled={desabilitado}
      onClick={() => onMudar(!marcado)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        marcado ? 'bg-primary' : 'bg-secondary',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none block size-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none',
          marcado ? 'translate-x-5' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}
