import { useRef, useState, type FormEvent } from 'react';
import { FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatarDataHora } from '../../../core/formatacao';
import {
  LIMITE_TEXTO_MODELO,
  LIMITE_TITULO_MODELO,
  validarTextoModelo,
  validarTituloModelo,
} from '../../../core/modelos-nota';
import type { ModeloNota, Resultado } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { CampoTexto } from '../CampoTexto';
import { ConfirmarAcao } from '../ConfirmarAcao';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../Estados';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import type { DadosSalvarModelo, SituacaoModelos } from './useModelosNota';

/** Texto acima deste tamanho (ou com mais de três linhas) é recolhido, com "Ver mais". */
const LIMITE_TEXTO_RECOLHIDO = 160;

interface PropsDialogoModelos {
  aberto: boolean;
  /** 'novo' abre direto no formulário de modelo novo. */
  visaoInicial: 'lista' | 'novo';
  /** Modelo que abre direto no formulário de edição. */
  modeloInicial?: ModeloNota | null;
  /** Só formulário: sem a lista interna, e Cancelar fecha o diálogo. */
  soFormulario?: boolean;
  onFechar(): void;
  lista: ModeloNota[];
  situacao: SituacaoModelos;
  erro: string | null;
  onTentar(): void;
  onSalvar(dados: DadosSalvarModelo): Promise<Resultado<ModeloNota>>;
  onExcluir(id: string): Promise<Resultado<void>>;
}

/** Gerenciador de modelos: lista com editar e excluir, e formulário para criar ou editar. */
export function DialogoModelos({
  aberto,
  visaoInicial,
  modeloInicial,
  soFormulario,
  onFechar,
  lista,
  situacao,
  erro,
  onTentar,
  onSalvar,
  onExcluir,
}: PropsDialogoModelos) {
  return (
    <Dialog
      open={aberto}
      onOpenChange={(proximo) => {
        if (!proximo) onFechar();
      }}
    >
      <DialogContent data-testid="dialogo-modelos" className="max-h-[calc(100dvh-32px)] overflow-y-auto">
        <ConteudoModelos
          visaoInicial={visaoInicial}
          modeloInicial={modeloInicial ?? null}
          soFormulario={soFormulario ?? false}
          onFechar={onFechar}
          lista={lista}
          situacao={situacao}
          erro={erro}
          onTentar={onTentar}
          onSalvar={onSalvar}
          onExcluir={onExcluir}
        />
      </DialogContent>
    </Dialog>
  );
}

interface PropsConteudo {
  visaoInicial: 'lista' | 'novo';
  modeloInicial: ModeloNota | null;
  soFormulario: boolean;
  onFechar(): void;
  lista: ModeloNota[];
  situacao: SituacaoModelos;
  erro: string | null;
  onTentar(): void;
  onSalvar(dados: DadosSalvarModelo): Promise<Resultado<ModeloNota>>;
  onExcluir(id: string): Promise<Resultado<void>>;
}

/** Fica dentro do diálogo: monta a cada abertura, então a visão e os campos sempre começam limpos. */
function ConteudoModelos({
  visaoInicial,
  modeloInicial,
  soFormulario,
  onFechar,
  lista,
  situacao,
  erro,
  onTentar,
  onSalvar,
  onExcluir,
}: PropsConteudo) {
  const comecaNoFormulario = soFormulario || visaoInicial === 'novo' || modeloInicial !== null;
  const [visao, setVisao] = useState<'lista' | 'formulario'>(comecaNoFormulario ? 'formulario' : 'lista');
  const [editando, setEditando] = useState<ModeloNota | null>(modeloInicial);
  // O alvo fica guardado mesmo com o confirmar fechado, para o texto não sumir durante a animação de saída.
  const [alvoExclusao, setAlvoExclusao] = useState<ModeloNota | null>(null);
  const [exclusaoAberta, setExclusaoAberta] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const emExcluirRef = useRef(false);

  function abrirNovo(): void {
    setEditando(null);
    setVisao('formulario');
  }

  function abrirEdicao(modelo: ModeloNota): void {
    setEditando(modelo);
    setVisao('formulario');
  }

  function voltarParaLista(): void {
    setEditando(null);
    setVisao('lista');
  }

  function pedirExclusao(modelo: ModeloNota): void {
    setAlvoExclusao(modelo);
    setExclusaoAberta(true);
  }

  function cancelarExclusao(): void {
    if (!excluindo) setExclusaoAberta(false);
  }

  async function confirmarExclusao(): Promise<void> {
    const alvo = alvoExclusao;
    if (alvo === null || emExcluirRef.current) return;
    emExcluirRef.current = true;
    setExcluindo(true);
    const resultado = await onExcluir(alvo.id);
    emExcluirRef.current = false;
    setExcluindo(false);
    if (resultado.ok) {
      setExclusaoAberta(false);
      avisar('sucesso', 'Modelo excluído.');
    } else {
      avisar('erro', resultado.erro);
    }
  }

  const titulo = visao === 'lista' ? 'Modelos de nota' : editando === null ? 'Novo modelo' : 'Editar modelo';
  const descricao =
    visao === 'lista'
      ? 'Textos prontos para inserir nas notas. Editar ou excluir um modelo não muda as notas que já o usaram.'
      : 'O título aparece na lista. O texto entra na nota exatamente como estiver aqui.';

  return (
    <>
      <DialogHeader>
        <DialogTitle>{titulo}</DialogTitle>
        <DialogDescription>{descricao}</DialogDescription>
      </DialogHeader>

      {visao === 'lista' ? (
        <div className="flex flex-col gap-3">
          {situacao === 'carregando' ? <CarregandoLista linhas={2} /> : null}
          {situacao === 'erro' ? (
            <EstadoErro
              mensagem={erro ?? 'Não consegui carregar os modelos.'}
              onTentar={onTentar}
              testidTentar="modelos-tentar-novo"
            />
          ) : null}
          {situacao === 'pronto' && lista.length === 0 ? (
            <EstadoVazio
              className="px-2 py-5"
              icone={FileText}
              titulo="Nenhum modelo ainda. Crie o primeiro."
              acao={
                <Button variante="primario" tamanho="pequeno" onClick={abrirNovo} data-testid="notas-modelo-novo">
                  <Plus className="size-3.5" aria-hidden="true" />
                  Novo modelo
                </Button>
              }
            />
          ) : null}
          {situacao === 'pronto' && lista.length > 0 ? (
            <>
              <div className="flex justify-end">
                <Button variante="primario" tamanho="pequeno" onClick={abrirNovo} data-testid="notas-modelo-novo">
                  <Plus className="size-3.5" aria-hidden="true" />
                  Novo modelo
                </Button>
              </div>
              <ul className="flex flex-col divide-y divide-border" aria-label="Modelos de nota">
                {lista.map((modelo) => (
                  <ItemModelo
                    key={modelo.id}
                    modelo={modelo}
                    onEditar={() => abrirEdicao(modelo)}
                    onExcluir={() => pedirExclusao(modelo)}
                  />
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : (
        <FormularioModelo
          key={editando?.id ?? 'novo'}
          modelo={editando}
          onSalvar={onSalvar}
          onVoltar={soFormulario ? onFechar : voltarParaLista}
        />
      )}

      <ConfirmarAcao
        aberto={exclusaoAberta}
        titulo="Excluir modelo"
        descricao={`O modelo "${alvoExclusao?.titulo ?? ''}" sai da lista. As notas que já receberam o texto não mudam.`}
        textoConfirmar="Excluir modelo"
        perigoso
        carregando={excluindo}
        onConfirmar={() => void confirmarExclusao()}
        onCancelar={cancelarExclusao}
      />
    </>
  );
}

function ItemModelo({ modelo, onEditar, onExcluir }: { modelo: ModeloNota; onEditar(): void; onExcluir(): void }) {
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0" data-testid="modelo-item">
      <div className="flex min-w-0 flex-col gap-0.5">
        <strong className="truncate text-[13.5px] font-semibold" title={modelo.titulo}>
          {modelo.titulo}
        </strong>
        <time dateTime={modelo.atualizadoEm} className="text-[11px] tabular-nums text-muted-foreground">
          Atualizado em {formatarDataHora(modelo.atualizadoEm)}
        </time>
      </div>
      <TextoModelo texto={modelo.texto} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variante="secundario" tamanho="pequeno" onClick={onEditar} data-testid={`modelo-editar-${modelo.id}`}>
          <Pencil className="size-3.5" aria-hidden="true" />
          Editar
        </Button>
        <Button variante="fantasma" tamanho="pequeno" onClick={onExcluir} data-testid={`modelo-excluir-${modelo.id}`}>
          <Trash2 className="size-3.5" aria-hidden="true" />
          Excluir
        </Button>
      </div>
    </li>
  );
}

function TextoModelo({ texto }: { texto: string }) {
  const [aberto, setAberto] = useState(false);
  const longo = texto.length > LIMITE_TEXTO_RECOLHIDO || texto.split('\n').length > 3;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <p
        className={cn(
          'max-w-full break-words whitespace-pre-line text-[12.5px] leading-relaxed text-muted-foreground',
          longo && !aberto && 'line-clamp-3',
        )}
      >
        {texto}
      </p>
      {longo ? (
        <button
          type="button"
          aria-expanded={aberto}
          onClick={() => setAberto((atual) => !atual)}
          className="cursor-pointer rounded-[6px] text-[12px] font-medium text-primary-texto underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {aberto ? 'Ver menos' : 'Ver mais'}
        </button>
      ) : null}
    </div>
  );
}

interface PropsFormulario {
  /** Modelo em edição, ou null quando é um modelo novo. */
  modelo: ModeloNota | null;
  onSalvar(dados: DadosSalvarModelo): Promise<Resultado<ModeloNota>>;
  onVoltar(): void;
}

function FormularioModelo({ modelo, onSalvar, onVoltar }: PropsFormulario) {
  const [titulo, setTitulo] = useState(modelo?.titulo ?? '');
  const [texto, setTexto] = useState(modelo?.texto ?? '');
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroServidor, setErroServidor] = useState<string | null>(null);
  const emSalvarRef = useRef(false);

  const erroTitulo = tentouSalvar ? validarTituloModelo(titulo) : null;
  const erroTexto = tentouSalvar ? validarTextoModelo(texto) : null;

  async function enviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    if (emSalvarRef.current) return;
    setTentouSalvar(true);
    if (validarTituloModelo(titulo) !== null || validarTextoModelo(texto) !== null) return;
    emSalvarRef.current = true;
    setSalvando(true);
    setErroServidor(null);
    const resultado = await onSalvar({
      ...(modelo !== null ? { id: modelo.id } : {}),
      titulo: titulo.trim(),
      texto,
    });
    emSalvarRef.current = false;
    setSalvando(false);
    if (resultado.ok) {
      avisar('sucesso', 'Modelo salvo.');
      onVoltar();
    } else {
      setErroServidor(resultado.erro);
      avisar('erro', resultado.erro);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      aria-label={modelo === null ? 'Novo modelo' : 'Editar modelo'}
      data-testid="modelo-form"
      onSubmit={(evento) => void enviar(evento)}
    >
      <CampoTexto
        id="campo-titulo-modelo"
        data-testid="modelo-titulo"
        rotulo="Título"
        maxLength={LIMITE_TITULO_MODELO}
        placeholder="Ex.: Primeiro contato"
        valor={titulo}
        onChange={setTitulo}
        erro={erroTitulo}
        desabilitado={salvando}
        autoFocus
      />
      <CampoTexto
        id="campo-texto-modelo"
        data-testid="modelo-texto"
        multilinha
        rotulo="Texto do modelo"
        maxLength={LIMITE_TEXTO_MODELO}
        placeholder="Ex.: Dor principal: "
        valor={texto}
        onChange={setTexto}
        erro={erroTexto}
        desabilitado={salvando}
      />
      {erroServidor !== null ? <EstadoErro mensagem={erroServidor} /> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variante="secundario" disabled={salvando} onClick={onVoltar} data-testid="modelo-cancelar">
          Cancelar
        </Button>
        <Button variante="primario" type="submit" carregando={salvando} data-testid="modelo-salvar">
          Salvar modelo
        </Button>
      </div>
    </form>
  );
}
