import { useCallback, useEffect, useRef, useState } from 'react';
import { CirclePlus, Download, ExternalLink, FolderDown, FolderOpen } from 'lucide-react';
import type { RegistroDownload, Resultado } from '../../nucleo/tipos';
import { formatarDataHora } from '../../../core/formatacao';
import { CampoTexto } from '../../../painel/componentes/CampoTexto';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../../../painel/componentes/Estados';
import { CartaoLuz } from '../../../painel/componentes/efeitos/cartao-luz';
import { Badge } from '../../../painel/componentes/ui/badge';
import { Button } from '../../../painel/componentes/ui/button';
import { avisar } from '../../../painel/lib/avisos';
import { MENSAGEM_SEM_PONTE, pontePronta, resultadoSeguro } from '../ponte';

/** Qual botão de download está rodando. */
type Origem = 'aberto' | 'link' | 'story';

const formatadorContagem = new Intl.NumberFormat('pt-BR');

/** Chama a ponte com resultado seguro: sem ponte, ou com exceção, vira erro em português. */
async function chamarPonte<T>(pedido: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  if (!pontePronta()) return { ok: false, erro: MENSAGEM_SEM_PONTE };
  return resultadoSeguro(new Promise<Resultado<T>>((resolver) => resolver(pedido())));
}

/** Mensagem para o link colado, ou null quando ele parece um link do Instagram. */
function validarLink(valor: string): string | null {
  const limpo = valor.trim().toLowerCase();
  if (limpo === '') return 'Cole o link de um post, reel ou story do Instagram.';
  if (!limpo.startsWith('https://')) {
    return 'O link precisa começar com https://. Copie o endereço completo da barra do navegador.';
  }
  if (!limpo.includes('instagram.com')) {
    return 'Esse link não é do Instagram. Confira se é o link de um post, reel ou story.';
  }
  return null;
}

/** Histórico com o download mais novo primeiro. */
function maisRecentesPrimeiro(lista: RegistroDownload[]): RegistroDownload[] {
  return [...lista].sort((a, b) => Date.parse(b.em) - Date.parse(a.em));
}

/** Autor sem o @ do começo, para mostrar sempre um só. */
function semArroba(texto: string): string {
  return texto.trim().replace(/^@+/, '');
}

function rotuloArquivos(quantidade: number): string {
  return quantidade === 1 ? '1 arquivo' : `${formatadorContagem.format(quantidade)} arquivos`;
}

function ItemHistorico({
  registro,
  onAbrirArquivo,
}: {
  registro: RegistroDownload;
  onAbrirArquivo: (caminho: string) => void;
}) {
  const primeiro = registro.arquivos.length > 0 ? registro.arquivos[0] : null;
  return (
    <CartaoLuz className="flex flex-col gap-2.5 p-4" data-testid="baixar-historico-item">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <strong className="truncate text-[13.5px] font-semibold">@{semArroba(registro.autor)}</strong>
          <span className="text-[12px] tabular-nums text-muted-foreground">{formatarDataHora(registro.em)}</span>
        </div>
        <Badge variante="neutro">{rotuloArquivos(registro.arquivos.length)}</Badge>
      </div>
      <p className="break-all text-[12px] text-muted-foreground">Código {registro.codigo}</p>
      <div>
        <Button
          variante="secundario"
          tamanho="pequeno"
          disabled={primeiro === null}
          onClick={() => {
            if (primeiro !== null) onAbrirArquivo(primeiro);
          }}
          data-testid="baixar-abrir-arquivo"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          Abrir arquivo
        </Button>
      </div>
    </CartaoLuz>
  );
}

function PainelBaixar({ contaId }: { contaId: string }) {
  const [historico, setHistorico] = useState<RegistroDownload[]>([]);
  const [carregandoHistorico, setCarregandoHistorico] = useState(true);
  const [erroHistorico, setErroHistorico] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<Origem | null>(null);
  const [link, setLink] = useState('');
  const [erroLink, setErroLink] = useState<string | null>(null);
  const [abrindoPasta, setAbrindoPasta] = useState(false);
  const emDownloadRef = useRef(false);
  const versaoRef = useRef(0);

  const carregarHistorico = useCallback(async (): Promise<void> => {
    const versao = ++versaoRef.current;
    setCarregandoHistorico(true);
    setErroHistorico(null);
    const resultado = await chamarPonte(() => window.arthenaInsta.baixar.historico(contaId));
    if (versao !== versaoRef.current) return;
    setCarregandoHistorico(false);
    if (resultado.ok) {
      setHistorico(maisRecentesPrimeiro(resultado.dados));
    } else {
      setErroHistorico(resultado.erro);
    }
  }, [contaId]);

  useEffect(() => {
    void carregarHistorico();
  }, [carregarHistorico]);

  // Um download terminado em qualquer lugar (botão da página ou este painel) recarrega a lista desta conta.
  useEffect(() => {
    if (!pontePronta()) return undefined;
    return window.arthenaInsta.eventos.aoBaixar((registro) => {
      if (registro.contaId === contaId) void carregarHistorico();
    });
  }, [contaId, carregarHistorico]);

  /** Um download por vez. Ao terminar, avisa e recarrega o histórico. Devolve true quando deu certo. */
  async function executarDownload(origem: Origem, pedido: () => Promise<Resultado<RegistroDownload>>): Promise<boolean> {
    if (emDownloadRef.current) return false;
    emDownloadRef.current = true;
    setOcupado(origem);
    const resultado = await chamarPonte(pedido);
    emDownloadRef.current = false;
    setOcupado(null);
    if (resultado.ok) {
      avisar('sucesso', 'Download concluído.');
      void carregarHistorico();
      return true;
    }
    avisar('erro', resultado.erro);
    return false;
  }

  function baixarAberto(): void {
    void executarDownload('aberto', () => window.arthenaInsta.baixar.doAberto(contaId));
  }

  /** Baixa o post aberto, copia o caminho do arquivo e abre a aba celular para criar o story. Quem publica é o usuário. */
  async function postarNoStory(): Promise<void> {
    const concluiu = await executarDownload('story', () => window.arthenaInsta.baixar.paraStory(contaId));
    if (concluiu) {
      avisar(
        'info',
        'Abri a aba em Modo celular. Toque em "+" ou "Seu story", escolha "Galeria" e, na janela de arquivo, cole (Ctrl+V) o caminho que já copiei e confirme.',
      );
    }
  }

  async function baixarLink(): Promise<void> {
    const erroValidacao = validarLink(link);
    setErroLink(erroValidacao);
    if (erroValidacao !== null) return;
    const endereco = link.trim();
    const concluiu = await executarDownload('link', () => window.arthenaInsta.baixar.doLink(contaId, endereco));
    if (concluiu) setLink('');
  }

  async function abrirPasta(): Promise<void> {
    setAbrindoPasta(true);
    const resultado = await chamarPonte(() => window.arthenaInsta.baixar.abrirPasta(contaId));
    setAbrindoPasta(false);
    if (!resultado.ok) avisar('erro', resultado.erro);
  }

  async function abrirArquivo(caminho: string): Promise<void> {
    const resultado = await chamarPonte(() => window.arthenaInsta.baixar.abrirArquivo(caminho));
    if (!resultado.ok) avisar('erro', resultado.erro);
  }

  return (
    <section className="flex flex-col gap-3" data-testid="painel-baixar">
      <CartaoLuz className="flex flex-col gap-3 p-4">
        <Button
          variante="primario"
          tamanho="grande"
          className="w-full"
          carregando={ocupado === 'aberto'}
          disabled={ocupado !== null}
          onClick={baixarAberto}
          data-testid="baixar-do-aberto"
        >
          {ocupado === 'aberto' ? null : <Download className="size-4" aria-hidden="true" />}
          {ocupado === 'aberto' ? 'Baixando…' : 'Baixar o que está aberto'}
        </Button>
        <Button
          variante="secundario"
          className="w-full"
          carregando={ocupado === 'story'}
          disabled={ocupado !== null}
          onClick={() => void postarNoStory()}
          data-testid="baixar-para-story"
        >
          {ocupado === 'story' ? null : <CirclePlus className="size-4" aria-hidden="true" />}
          {ocupado === 'story' ? 'Preparando…' : 'Postar este post no meu story'}
        </Button>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          Abra um post, reel ou story na conta e clique aqui. Também há um botão Baixar dentro da página. Para salvar uma lista de seguidores, use a aba Seguidores.
        </p>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4">
        <form
          className="flex flex-col gap-3"
          noValidate
          aria-label="Baixar pelo link"
          onSubmit={(evento) => {
            evento.preventDefault();
            void baixarLink();
          }}
        >
          <CampoTexto
            id="baixar-campo-link"
            data-testid="baixar-link-campo"
            rotulo="Colar link"
            placeholder="https://www.instagram.com/p/..."
            valor={link}
            onChange={(valor) => {
              setLink(valor);
              setErroLink(null);
            }}
            erro={erroLink}
            desabilitado={ocupado !== null}
          />
          <Button
            type="submit"
            variante="secundario"
            className="w-full"
            carregando={ocupado === 'link'}
            disabled={ocupado !== null}
            data-testid="baixar-link-botao"
          >
            {ocupado === 'link' ? 'Baixando…' : 'Baixar link'}
          </Button>
        </form>
      </CartaoLuz>

      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Histórico</h2>
          {historico.length > 0 ? <Badge variante="neutro">{formatadorContagem.format(historico.length)}</Badge> : null}
        </div>
        <Button
          variante="fantasma"
          tamanho="pequeno"
          carregando={abrindoPasta}
          disabled={abrindoPasta}
          onClick={() => void abrirPasta()}
          data-testid="baixar-abrir-pasta"
        >
          {abrindoPasta ? null : <FolderOpen className="size-3.5" aria-hidden="true" />}
          Abrir pasta
        </Button>
      </div>

      {erroHistorico !== null ? (
        <EstadoErro
          mensagem={erroHistorico}
          onTentar={() => void carregarHistorico()}
          testidTentar="baixar-historico-tentar-novo"
        />
      ) : null}
      {carregandoHistorico && historico.length === 0 ? <CarregandoLista linhas={2} /> : null}
      {!carregandoHistorico && erroHistorico === null && historico.length === 0 ? (
        <EstadoVazio className="px-2 py-6" icone={FolderDown} titulo="Nada baixado ainda." />
      ) : null}

      <div className="flex flex-col gap-3">
        {historico.map((registro) => (
          <ItemHistorico
            key={registro.id}
            registro={registro}
            onAbrirArquivo={(caminho) => void abrirArquivo(caminho)}
          />
        ))}
      </div>
    </section>
  );
}

export function TelaBaixar({ contaId }: { contaId: string | null }) {
  if (contaId === null) {
    return (
      <section className="flex flex-col gap-3" data-testid="painel-baixar">
        <EstadoVazio icone={Download} titulo="Conecte uma conta do Instagram para começar." />
      </section>
    );
  }
  // Com key, trocar de conta zera o estado (histórico, pedido em andamento, campo de link).
  return <PainelBaixar key={contaId} contaId={contaId} />;
}
