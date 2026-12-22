import { version as versaoApp } from '../../../package.json';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, FolderOpen, PauseCircle } from 'lucide-react';
import { TituloSecao } from '../componentes/integracoes/Blocos';
import { CartaoLuz } from '../componentes/efeitos/cartao-luz';
import { TituloBrilho } from '../componentes/efeitos/titulo-brilho';
import { EstadoErro } from '../componentes/Estados';
import { Badge } from '../componentes/ui/badge';
import { Button } from '../componentes/ui/button';
import { RadioGroup, RadioGroupItem } from '../componentes/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../componentes/ui/select';
import { Skeleton } from '../componentes/ui/skeleton';
import { Switch } from '../componentes/ui/switch';
import { MarcaArthena } from '../componentes/Marca';
import { avisar } from '../lib/avisos';
import { useTema, type TemaPreferido } from '../lib/tema';
import { resultadoSeguro } from '../ponte';
import { OPCOES_MINUTOS_PARA_DORMIR, rotuloMinutosParaDormir } from '../../core/modo-dormir';
import { type IdFormulario, TelaIntegracoes } from './Integracoes';
import {
  modoPausaEstaAtivo,
  type PreferenciasInsta,
  type ResultadoDiagnosticoConexao,
} from '../../insta/nucleo/tipos';

export interface TelaConfiguracoesProps {
  onVoltar(): void;
  /** Formulário que abre ao entrar (o CRM, quando a conversa pede). null quando a tela abre sem pedido. */
  formularioInicial?: IdFormulario | null;
  onFormularioInicialTratado?(): void;
}

const OPCOES_TEMA: { valor: TemaPreferido; rotulo: string; padrao?: boolean }[] = [
  { valor: 'escuro', rotulo: 'Escuro', padrao: true },
  { valor: 'claro', rotulo: 'Claro' },
];

const VELOCIDADES_PADRAO = [1, 1.5, 2];

/**
 * Configurações unificadas do Arthena Hub:
 * - Integrações (CRM Nexus e Google Agenda)
 * - Pasta dos áudios do WhatsApp
 * - Modo dormir (contas paradas liberam memória)
 * - Configurações do Instagram (Modo Pausa, Player de vídeo, Pasta de Downloads, Diagnóstico)
 * - Aparência (Tema Escuro / Claro)
 * - Sobre o Arthena Hub
 */
export function TelaConfiguracoes({ onVoltar, formularioInicial, onFormularioInicialTratado }: TelaConfiguracoesProps) {
  const { tema, definirTema } = useTema();

  // WhatsApp: pasta de áudios
  const [pastaAudios, setPastaAudios] = useState<string | null>(null);
  const [erroPasta, setErroPasta] = useState<string | null>(null);
  const [abrindoPasta, setAbrindoPasta] = useState(false);
  const emAndamento = useRef(false);

  // WhatsApp: modo privacidade. É a mesma preferência que o atalho Ctrl+Shift+X troca na página do WhatsApp.
  const [modoPrivacidade, setModoPrivacidade] = useState<boolean | null>(null);
  const [gravandoPrivacidade, setGravandoPrivacidade] = useState(false);

  // Modo dormir: minutos sem uso até a conta fora da tela fechar a página. 0 é Desligado.
  const [minutosParaDormir, setMinutosParaDormir] = useState<number | null>(null);
  const [gravandoDormir, setGravandoDormir] = useState(false);

  // Instagram: preferências
  const [prefsInsta, setPrefsInsta] = useState<PreferenciasInsta | null>(null);
  const [gravandoInsta, setGravandoInsta] = useState(false);
  const [escolhendoPastaInsta, setEscolhendoPastaInsta] = useState(false);
  const [testandoInsta, setTestandoInsta] = useState(false);
  const [diagnosticoInsta, setDiagnosticoInsta] = useState<ResultadoDiagnosticoConexao | null>(null);
  const [erroDiagnosticoInsta, setErroDiagnosticoInsta] = useState<string | null>(null);

  const carregarPasta = useCallback(async () => {
    setErroPasta(null);
    const r = await resultadoSeguro(window.arthenaZap.configuracoes.obter());
    if (!r.ok) {
      setErroPasta(r.erro);
      return;
    }
    setPastaAudios(r.dados.pastaAudios);
  }, []);

  const carregarModoPrivacidade = useCallback(async () => {
    const r = await resultadoSeguro(window.arthenaZap.preferencias.obter());
    if (r.ok) {
      setModoPrivacidade(r.dados.modoPrivacidade);
      setMinutosParaDormir(r.dados.minutosParaDormir);
    }
  }, []);

  const carregarPrefsInsta = useCallback(async () => {
    if (!window.arthenaInsta) return;
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.obter());
    if (r.ok) setPrefsInsta(r.dados);
  }, []);

  useEffect(() => {
    void carregarPasta();
    void carregarPrefsInsta();
    void carregarModoPrivacidade();
  }, [carregarPasta, carregarPrefsInsta, carregarModoPrivacidade]);

  useEffect(() => {
    if (!window.arthenaInsta) return;
    const cancelar = window.arthenaInsta.eventos.aoPreferenciasMudarem((novas) => setPrefsInsta(novas));
    return cancelar;
  }, []);

  useEffect(() => {
    // O atalho da página do WhatsApp também troca a preferência: o interruptor acompanha a mudança.
    const cancelar = window.arthenaZap.eventos.aoMudarPreferencias((novas) => {
      setModoPrivacidade(novas.modoPrivacidade);
      setMinutosParaDormir(novas.minutosParaDormir);
    });
    return cancelar;
  }, []);

  async function salvarModoPrivacidade(ativo: boolean) {
    if (gravandoPrivacidade) return;
    setGravandoPrivacidade(true);
    const r = await resultadoSeguro(window.arthenaZap.preferencias.salvar({ modoPrivacidade: ativo }));
    setGravandoPrivacidade(false);
    if (r.ok) {
      setModoPrivacidade(r.dados.modoPrivacidade);
      avisar('sucesso', ativo ? 'Modo privacidade ativado.' : 'Modo privacidade desativado.');
    } else {
      avisar('erro', r.erro);
    }
  }

  async function salvarMinutosParaDormir(minutos: number) {
    if (gravandoDormir) return;
    setGravandoDormir(true);
    const r = await resultadoSeguro(window.arthenaZap.preferencias.salvar({ minutosParaDormir: minutos }));
    setGravandoDormir(false);
    if (r.ok) {
      setMinutosParaDormir(r.dados.minutosParaDormir);
      avisar(
        'sucesso',
        minutos <= 0 ? 'Modo dormir desligado.' : `Contas paradas por ${rotuloMinutosParaDormir(minutos)} vão dormir.`,
      );
    } else {
      avisar('erro', r.erro);
    }
  }

  async function abrirPastaAudios() {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setAbrindoPasta(true);
    try {
      const r = await resultadoSeguro(window.arthenaZap.configuracoes.abrirPastaAudios());
      if (!r.ok) avisar('erro', r.erro);
    } finally {
      emAndamento.current = false;
      setAbrindoPasta(false);
    }
  }

  async function salvarInsta(parcial: Partial<PreferenciasInsta>, avisoSucesso?: string) {
    if (!window.arthenaInsta || gravandoInsta) return;
    setGravandoInsta(true);
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.salvar(parcial));
    setGravandoInsta(false);
    if (r.ok) {
      setPrefsInsta(r.dados);
      if (avisoSucesso) avisar('sucesso', avisoSucesso);
    } else {
      avisar('erro', r.erro);
    }
  }

  async function escolherPastaInsta() {
    if (!window.arthenaInsta || escolhendoPastaInsta) return;
    setEscolhendoPastaInsta(true);
    const r = await resultadoSeguro(window.arthenaInsta.preferencias.escolherPastaDownloads());
    setEscolhendoPastaInsta(false);
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    if (r.dados === null) return;
    await carregarPrefsInsta();
    avisar('sucesso', 'Pasta de downloads do Instagram atualizada.');
  }

  async function testarConexaoInsta() {
    if (!window.arthenaInsta || testandoInsta) return;
    setTestandoInsta(true);
    setDiagnosticoInsta(null);
    setErroDiagnosticoInsta(null);
    const r = await resultadoSeguro(window.arthenaInsta.diagnostico.testarConexao());
    setTestandoInsta(false);
    if (r.ok) setDiagnosticoInsta(r.dados);
    else setErroDiagnosticoInsta(r.erro);
  }

  const velocidades = prefsInsta
    ? [...new Set([...VELOCIDADES_PADRAO, prefsInsta.velocidadePadrao])].sort((a, b) => a - b)
    : VELOCIDADES_PADRAO;

  return (
    <section className="flex flex-col gap-4" data-testid="tela-configuracoes" aria-labelledby="titulo-configuracoes">
      <div className="flex items-center gap-2">
        <Button variante="fantasma" tamanho="pequeno" data-testid="botao-voltar-config" onClick={onVoltar}>
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Voltar
        </Button>
        <h2 id="titulo-configuracoes" className="text-[15px] font-semibold tracking-[-0.01em]">
          Configurações
        </h2>
      </div>

      {/* Integrações: CRM Nexus e Google Agenda. */}
      <TelaIntegracoes formularioInicial={formularioInicial} onFormularioInicialTratado={onFormularioInicialTratado} />

      {/* WhatsApp: Pasta dos áudios */}
      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-pasta">
        <TituloSecao id="titulo-pasta">Pasta dos áudios (WhatsApp)</TituloSecao>
        {erroPasta ? (
          <EstadoErro
            mensagem={erroPasta}
            onTentar={() => void carregarPasta()}
            testid="pasta-audios-erro"
            testidTentar="pasta-audios-tentar"
          />
        ) : null}
        {pastaAudios === null && erroPasta === null ? <Skeleton className="h-4 w-4/5" /> : null}
        {pastaAudios !== null ? (
          <p className="text-[12px] break-all text-muted-foreground" data-testid="pasta-audios">
            {pastaAudios}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variante="secundario"
            tamanho="pequeno"
            data-testid="abrir-pasta-audios"
            carregando={abrindoPasta}
            disabled={pastaAudios === null}
            onClick={() => void abrirPastaAudios()}
          >
            {abrindoPasta ? null : <FolderOpen className="size-3.5" aria-hidden="true" />}
            Abrir pasta
          </Button>
        </div>
      </CartaoLuz>

      {/* WhatsApp: modo privacidade (desfoca conversas, mensagens e fotos até o mouse passar por cima) */}
      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-privacidade">
        <TituloSecao id="titulo-privacidade">Privacidade (WhatsApp e Direct do Instagram)</TituloSecao>
        <LinhaAjuste
          rotuloId="rotulo-modo-privacidade"
          titulo="Modo privacidade"
          ajuda="Desfoca conversas, mensagens e fotos até você passar o mouse. Atalho: Ctrl+Shift+X."
        >
          <Switch
            id="rotulo-modo-privacidade"
            checked={modoPrivacidade === true}
            disabled={modoPrivacidade === null || gravandoPrivacidade}
            data-testid="pref-modo-privacidade"
            onCheckedChange={(ativo) => void salvarModoPrivacidade(ativo)}
          />
        </LinhaAjuste>
      </CartaoLuz>

      {/* Modo dormir: conta fora da tela, parada pelo tempo escolhido, fecha a página para liberar memória */}
      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-modo-dormir">
        <TituloSecao id="titulo-modo-dormir">Modo dormir (economia de memória)</TituloSecao>
        <LinhaAjuste
          rotuloId="rotulo-modo-dormir"
          titulo="Dormir depois de"
          ajuda="A conta que não está na tela e ficou parada por esse tempo fecha a página e libera memória. Ao clicar nela, volta já conectada."
        >
          {minutosParaDormir === null ? (
            <Skeleton className="h-8 w-28" />
          ) : (
            <Select
              value={String(minutosParaDormir)}
              onValueChange={(valor) => void salvarMinutosParaDormir(Number(valor))}
              disabled={gravandoDormir}
            >
              <SelectTrigger aria-labelledby="rotulo-modo-dormir" data-testid="pref-modo-dormir" className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPCOES_MINUTOS_PARA_DORMIR.map((minutos) => (
                  <SelectItem key={minutos} value={String(minutos)}>
                    {rotuloMinutosParaDormir(minutos)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </LinhaAjuste>
        <p className="rounded-[var(--radius)] bg-amber-500/10 px-3 py-2 text-[12px] leading-relaxed text-amber-700 dark:text-amber-300" data-testid="aviso-modo-dormir">
          Conta dormindo não recebe aviso de mensagem nova. Use &apos;Nunca dormir&apos; nas contas que precisam avisar.
        </p>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          Para marcar &apos;Nunca dormir&apos;, clique com o botão direito na conta, na faixa da esquerda.
        </p>
      </CartaoLuz>

      {/* Instagram: Modo Pausa, Player, Downloads e Diagnóstico */}
      {prefsInsta ? (
        <>
          <CartaoLuz className="flex flex-col gap-4 p-4" aria-labelledby="titulo-modo-pausa">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TituloSecao id="titulo-modo-pausa">Modo Pausa</TituloSecao>
                {modoPausaEstaAtivo(prefsInsta) ? (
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
              Silencia notificações, alertas e avisos sonoros de todas as contas para você focar sem interrupções.
            </p>

            <LinhaAjuste
              rotuloId="rotulo-ativar-modo-foco"
              titulo="Modo Foco (trabalho)"
              ajuda="Esconde a Página inicial (Feed) e os Reels e bloqueia o acesso a eles. Direct, Pesquisa e Perfil continuam liberados. Só pode ser desligado aqui."
            >
              <Switch
                id="rotulo-ativar-modo-foco"
                checked={prefsInsta.modoFoco === true}
                disabled={gravandoInsta}
                data-testid="pref-modo-foco"
                onCheckedChange={(ativo) => {
                  void salvarInsta(
                    { modoFoco: ativo },
                    ativo ? 'Modo Foco ativado: Feed e Reels bloqueados.' : 'Modo Foco desativado.',
                  );
                }}
              />
            </LinhaAjuste>

            <LinhaAjuste
              rotuloId="rotulo-ativar-modo-pausa"
              titulo="Silenciar notificações"
              ajuda="Ativa o silenciamento de notificações para todas as contas."
            >
              <Switch
                id="rotulo-ativar-modo-pausa"
                checked={modoPausaEstaAtivo(prefsInsta)}
                disabled={gravandoInsta}
                data-testid="pref-modo-pausa"
                onCheckedChange={(ativo) => {
                  if (ativo) {
                    void salvarInsta({ modoPausa: true, modoPausaAte: null }, 'Modo Pausa ativado: notificações silenciadas.');
                  } else {
                    void salvarInsta({ modoPausa: false, modoPausaAte: null }, 'Modo Pausa desativado: notificações reativadas.');
                  }
                }}
              />
            </LinhaAjuste>

            {modoPausaEstaAtivo(prefsInsta) ? (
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
                        (opcao.minutos === 0 && prefsInsta.modoPausaAte === null) ||
                        (opcao.minutos > 0 && prefsInsta.modoPausaAte !== null)
                          ? 'secundario'
                          : 'fantasma'
                      }
                      tamanho="pequeno"
                      disabled={gravandoInsta}
                      onClick={() => {
                        if (opcao.minutos === 0) {
                          void salvarInsta({ modoPausa: true, modoPausaAte: null }, 'Pausa por tempo indeterminado.');
                        } else {
                          const dataLimite = new Date(Date.now() + opcao.minutos * 60 * 1000).toISOString();
                          void salvarInsta({ modoPausa: true, modoPausaAte: dataLimite }, `Pausado por ${opcao.rotulo}.`);
                        }
                      }}
                    >
                      {opcao.rotulo}
                    </Button>
                  ))}
                </div>
                {prefsInsta.modoPausaAte ? (
                  <p className="text-[11.5px] text-amber-400/90 mt-1">
                    Ativo até {new Date(prefsInsta.modoPausaAte).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                  </p>
                ) : null}
              </div>
            ) : null}
          </CartaoLuz>

          <CartaoLuz className="flex flex-col gap-4 p-4" aria-labelledby="titulo-player">
            <TituloSecao id="titulo-player">Player de vídeo (Instagram)</TituloSecao>
            <LinhaAjuste
              rotuloId="rotulo-velocidade"
              titulo="Velocidade padrão"
              ajuda="Velocidade inicial de qualquer vídeo que abrir no Instagram."
            >
              <Select
                value={String(prefsInsta.velocidadePadrao)}
                onValueChange={(valor) => void salvarInsta({ velocidadePadrao: Number(valor) })}
                disabled={gravandoInsta}
              >
                <SelectTrigger aria-labelledby="rotulo-velocidade" data-testid="pref-velocidade" className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {velocidades.map((valor) => (
                    <SelectItem key={valor} value={String(valor)}>
                      {valor}x
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </LinhaAjuste>
            <LinhaAjuste
              rotuloId="rotulo-video-som"
              titulo="Vídeos com som"
              ajuda="O Instagram abre vídeos mudos por padrão. Ative para iniciar já com som."
            >
              <Switch
                id="rotulo-video-som"
                checked={prefsInsta.somLigadoPadrao}
                disabled={gravandoInsta}
                data-testid="pref-video-som"
                onCheckedChange={(valor) => void salvarInsta({ somLigadoPadrao: valor })}
              />
            </LinhaAjuste>
            <LinhaAjuste
              rotuloId="rotulo-avancar-reels"
              titulo="Avançar sozinho no Reels"
              ajuda="Quando um Reel termina, passa para o próximo."
            >
              <Switch
                id="rotulo-avancar-reels"
                checked={prefsInsta.avancarReelsSozinho}
                disabled={gravandoInsta}
                data-testid="pref-avancar-reels"
                onCheckedChange={(valor) => void salvarInsta({ avancarReelsSozinho: valor })}
              />
            </LinhaAjuste>
          </CartaoLuz>

          <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-downloads">
            <TituloSecao id="titulo-downloads">Downloads do Instagram</TituloSecao>
            {prefsInsta.pastaDownloads ? (
              <p className="text-[12px] break-all text-muted-foreground" data-testid="pref-pasta-downloads">
                {prefsInsta.pastaDownloads}
              </p>
            ) : (
              <p className="text-[12px] text-muted-foreground" data-testid="pref-pasta-downloads">
                Pasta padrão: Downloads/Arthena Hub
              </p>
            )}
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              {prefsInsta.pastaDownloads ? 'Pasta personalizada por você.' : 'Pasta padrão do app.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variante="secundario"
                tamanho="pequeno"
                carregando={escolhendoPastaInsta}
                disabled={gravandoInsta}
                data-testid="pref-escolher-pasta"
                onClick={() => void escolherPastaInsta()}
              >
                {escolhendoPastaInsta ? null : <FolderOpen className="size-3.5" aria-hidden="true" />}
                Escolher pasta
              </Button>
              <Button
                variante="fantasma"
                tamanho="pequeno"
                disabled={gravandoInsta || prefsInsta.pastaDownloads === null}
                data-testid="pref-pasta-padrao"
                onClick={() => void salvarInsta({ pastaDownloads: null }, 'A pasta de downloads voltou ao padrão.')}
              >
                Voltar ao padrão
              </Button>
            </div>
          </CartaoLuz>

          <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-diagnostico">
            <TituloSecao id="titulo-diagnostico">Diagnóstico de Conexão do Instagram</TituloSecao>
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              Testa a resposta dos servidores do Instagram e a sessão atual sem alterar nenhum dado.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variante="secundario"
                tamanho="pequeno"
                carregando={testandoInsta}
                data-testid="botao-diagnostico-conexao"
                onClick={() => void testarConexaoInsta()}
              >
                {testandoInsta ? 'Testando conexão…' : 'Testar conexão com o Instagram'}
              </Button>
            </div>
            {erroDiagnosticoInsta ? (
              <p role="alert" className="rounded-[var(--radius)] border border-border bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                {erroDiagnosticoInsta}
              </p>
            ) : null}
            {diagnosticoInsta ? (
              <ul data-testid="resultado-diagnostico" className="flex flex-col gap-1.5 text-[12px]">
                {diagnosticoInsta.linhas.map((linha, indice) => (
                  <li key={indice} className="rounded-[var(--radius)] bg-secondary/50 px-3 py-2 leading-relaxed">
                    {linha}
                  </li>
                ))}
              </ul>
            ) : null}
          </CartaoLuz>
        </>
      ) : null}

      {/* Aparência */}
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

      {/* Sobre o Arthena Hub */}
      <CartaoLuz className="flex flex-col gap-3 p-4" aria-labelledby="titulo-sobre">
        <div className="flex items-center gap-3">
          <MarcaArthena tamanho={44} className="rounded-[10px] drop-shadow-[0_8px_22px_rgba(221,42,123,0.3)]" />
          <div className="min-w-0">
            <h3 id="titulo-sobre" className="text-[15px] font-semibold tracking-[-0.01em]">
              <TituloBrilho>Arthena Hub</TituloBrilho>
            </h3>
            <p className="text-[12px] tabular-nums text-muted-foreground">Versão {versaoApp} • JM Ads</p>
          </div>
        </div>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          WhatsApp Web, Instagram Web e Telegram Web em um único app integrado com o CRM Nexus.
        </p>
        <p className="text-[11.5px] text-muted-foreground/80">
          Arthena Hub, por JM Ads (@jorgemaster.ads). Licença MIT.
        </p>
      </CartaoLuz>
    </section>
  );
}

function LinhaAjuste({
  rotuloId,
  titulo,
  ajuda,
  children,
}: {
  rotuloId: string;
  titulo: string;
  ajuda: string;
  children: ReactNode;
}) {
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
