import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BadgeCheck, CircleDollarSign, ListTodo, NotebookPen, UserRound, X, type LucideIcon } from 'lucide-react';
import { formatarDataHora } from '../../../core/formatacao';
import type { ContaId, ContatoSemLead, DadosContatoLead, EventoLead, FichaLead, LeadCrm, TipoEventoLead } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { CamposDoLead } from './CamposDoLead';
import { SkeletonLinhas } from './EstadosCrm';
import { formatarValorCrm } from './formatar-crm';
import { LinkLead } from './LinkLead';
import { NegocioLead } from './NegocioLead';
import { NotasLead } from './NotasLead';
import { TarefasLead } from './TarefasLead';

interface PropsEditorLead {
  contaId: ContaId;
  onFechar(): void;
  /** Conta sem projeto do Nexus: a escolha do projeto abre. */
  onAbrirProjeto?(): void;
  onContatoSemLead?(contato: ContatoSemLead, aba: 'criar' | 'vincular'): void;
}

const EXPRESSAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EXPRESSAO_SITE = /^https?:\/\/\S+$/i;
const LIMITE_TEXTO_CONTATO = 200;

const ROTULOS_CONTATO: Record<keyof DadosContatoLead, string> = {
  nome: 'Nome',
  email: 'E-mail',
  telefone: 'Telefone',
  empresa: 'Empresa',
  cargo: 'Cargo',
  site: 'Site',
  instagram: 'Instagram',
  origem: 'Origem',
};
const CHAVES_CONTATO = Object.keys(ROTULOS_CONTATO) as (keyof DadosContatoLead)[];

const ICONES_DO_HISTORICO: Record<TipoEventoLead, LucideIcon> = {
  criacao: UserRound,
  nota: NotebookPen,
  negocio: CircleDollarSign,
  tarefa: ListTodo,
  compra: BadgeCheck,
};

/** Erro de formato de um campo de contato, ou null quando está certo (campo vazio é válido, exceto o nome). */
function erroDoContato(campo: keyof DadosContatoLead, valor: string): string | null {
  const limpo = valor.trim();
  if (campo === 'nome' && limpo === '') return 'Escreva o nome do contato.';
  if (campo === 'email' && limpo !== '' && !EXPRESSAO_EMAIL.test(limpo)) return 'Informe um e-mail válido.';
  if (campo === 'site' && limpo !== '' && !EXPRESSAO_SITE.test(limpo)) return 'O site precisa começar com http:// ou https://.';
  if (campo === 'telefone' && limpo !== '' && limpo.replace(/\D/g, '').length < 8) return 'Informe o telefone com DDD.';
  return null;
}

interface PropsSecao {
  titulo: string;
  children: ReactNode;
}

export function Secao({ titulo, children }: PropsSecao) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-[13px] font-semibold tracking-[-0.01em]">{titulo}</h3>
      {children}
    </section>
  );
}

interface PropsFormularioContato {
  contaId: ContaId;
  leadId: string;
  contato: DadosContatoLead;
  onSalvo(ficha: FichaLead): void;
}

/** Dados de contato do lead. Salva só o que mudou, e só quando não há erro de formato. */
export function FormularioContato({ contaId, leadId, contato, onSalvo }: PropsFormularioContato) {
  const [rascunho, setRascunho] = useState<DadosContatoLead>(contato);
  const [salvando, setSalvando] = useState(false);

  // A ficha volta do Nexus como um objeto novo sempre que é recarregada (por exemplo, ao mudar uma etiqueta). Só zera
  // o rascunho quando o conteúdo muda (outro lead ou dados salvos), senão o que a pessoa digitou e não salvou some.
  const assinatura = `${leadId}\u0002${CHAVES_CONTATO.map((campo) => contato[campo]).join('\u0001')}`;
  const contatoRef = useRef(contato);
  contatoRef.current = contato;
  useEffect(() => {
    setRascunho(contatoRef.current);
  }, [assinatura]);

  const alterou = CHAVES_CONTATO.some((campo) => rascunho[campo] !== contato[campo]);
  const existeErro = CHAVES_CONTATO.some((campo) => erroDoContato(campo, rascunho[campo]) !== null);
  const podeSalvar = alterou && !existeErro && !salvando;

  async function salvar(): Promise<void> {
    if (!podeSalvar) return;
    setSalvando(true);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.salvarContato(contaId, leadId, rascunho));
    setSalvando(false);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    onSalvo(resultado.dados);
    avisar('sucesso', 'Contato salvo no Nexus.');
  }

  return (
    <form
      className="grid gap-3"
      data-testid="editor-lead-contato"
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      {CHAVES_CONTATO.map((campo) => (
        <CampoTexto
          key={campo}
          id={`editor-contato-${campo}`}
          data-testid={`editor-contato-${campo}`}
          rotulo={ROTULOS_CONTATO[campo]}
          valor={rascunho[campo]}
          maxLength={LIMITE_TEXTO_CONTATO}
          erro={erroDoContato(campo, rascunho[campo])}
          desabilitado={salvando}
          onChange={(valor) => setRascunho((atual) => ({ ...atual, [campo]: valor }))}
        />
      ))}
      <div className="flex justify-end">
        <Button type="submit" variante="primario" tamanho="pequeno" carregando={salvando} disabled={!podeSalvar} data-testid="editor-contato-salvar">
          Salvar contato
        </Button>
      </div>
    </form>
  );
}

interface PropsSecaoEtiquetas {
  contaId: ContaId;
  leadId: string;
  etiquetas: string[];
  onMudou(): Promise<void>;
}

/** Etiquetas (categorias) do lead: remover pede confirmação; adicionar aceita uma existente ou uma nova. */
export function SecaoEtiquetas({ contaId, leadId, etiquetas, onMudou }: PropsSecaoEtiquetas) {
  const [disponiveis, setDisponiveis] = useState<string[]>([]);
  const [escolhida, setEscolhida] = useState('');
  const [nova, setNova] = useState('');
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  useEffect(() => {
    let cancelado = false;
    void resultadoSeguro(window.arthenaZap.crm.etiquetas(contaId)).then((resultado) => {
      if (!cancelado && resultado.ok) setDisponiveis(resultado.dados);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId]);

  const opcoes = disponiveis.filter((etiqueta) => !etiquetas.includes(etiqueta));
  const nomeParaAdicionar = nova.trim().replace(/\s+/g, ' ') !== '' ? nova.trim().replace(/\s+/g, ' ') : escolhida;

  async function adicionar(): Promise<void> {
    if (gravando) return;
    if (nomeParaAdicionar === '') {
      avisar('erro', 'Escolha uma categoria ou escreva o nome de uma nova.');
      return;
    }
    setGravando(true);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.etiquetar(contaId, leadId, nomeParaAdicionar, false));
    setGravando(false);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setNova('');
    setEscolhida('');
    await onMudou();
  }

  async function remover(etiqueta: string): Promise<void> {
    if (gravando) return;
    setGravando(true);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.etiquetar(contaId, leadId, etiqueta, true));
    setGravando(false);
    setRemovendo(null);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    await onMudou();
  }

  return (
    <Secao titulo="Etiquetas e categorias">
      {etiquetas.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhuma etiqueta neste contato.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" data-testid="editor-lead-etiquetas">
          {etiquetas.map((etiqueta) => (
            <li key={etiqueta} className="flex items-center gap-1">
              <Badge variante="neutro">{etiqueta}</Badge>
              {removendo === etiqueta ? (
                <span className="flex items-center gap-1 text-[12px]">
                  Remover?
                  <Button variante="perigo" tamanho="pequeno" disabled={gravando} onClick={() => void remover(etiqueta)}>
                    Sim
                  </Button>
                  <Button variante="fantasma" tamanho="pequeno" onClick={() => setRemovendo(null)}>
                    Não
                  </Button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remover a etiqueta ${etiqueta}`}
                  onClick={() => setRemovendo(etiqueta)}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2">
        <Select value={escolhida || undefined} onValueChange={setEscolhida} disabled={gravando || opcoes.length === 0}>
          <SelectTrigger data-testid="editor-lead-etiqueta-escolhida" aria-label="Escolher uma categoria existente">
            <SelectValue placeholder={opcoes.length === 0 ? 'Não há outras categorias' : 'Escolha uma categoria'} />
          </SelectTrigger>
          <SelectContent>
            {opcoes.map((opcao) => (
              <SelectItem key={opcao} value={opcao}>
                {opcao}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CampoTexto
          id="editor-lead-etiqueta-nova"
          data-testid="editor-lead-etiqueta-nova"
          rotulo="Ou crie uma categoria nova"
          placeholder="Ex.: Cliente VIP"
          valor={nova}
          maxLength={60}
          desabilitado={gravando}
          onChange={setNova}
          onEnter={() => void adicionar()}
        />
        <div className="flex justify-end">
          <Button variante="secundario" tamanho="pequeno" carregando={gravando} disabled={nomeParaAdicionar === ''} onClick={() => void adicionar()} data-testid="editor-lead-etiqueta-adicionar">
            Adicionar categoria
          </Button>
        </div>
      </div>
    </Secao>
  );
}

function SecaoCompras({ compras }: { compras: FichaLead['compras'] }) {
  const aprovadas = compras.filter((compra) => compra.status === 'approved');
  const total = aprovadas.reduce((soma, compra) => soma + compra.valor, 0);
  return (
    <Secao titulo="Compras">
      {compras.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhuma compra registrada para este contato.</p>
      ) : (
        <>
          <p className="text-[12.5px]" data-testid="editor-lead-compras-total">
            Total aprovado: <strong>{formatarValorCrm(total)}</strong> ({aprovadas.length}{' '}
            {aprovadas.length === 1 ? 'compra' : 'compras'})
          </p>
          <ul className="flex flex-col gap-1.5">
            {compras.map((compra, indice) => (
              <li key={`${compra.produto}-${indice}`} className="rounded-[var(--radius)] border border-border px-3 py-2 text-[12.5px]">
                <span className="block font-medium">{compra.produto}</span>
                <span className="text-muted-foreground">
                  {formatarValorCrm(compra.valor)}
                  {compra.metodo ? ` · ${compra.metodo}` : ''} · {compra.status === 'approved' ? 'aprovada' : compra.status}
                  {compra.data ? ` · ${formatarDataHora(compra.data)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Secao>
  );
}

function SecaoHistorico({ historico }: { historico: EventoLead[] }) {
  return (
    <Secao titulo="Histórico">
      {historico.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Ainda não há histórico.</p>
      ) : (
        <ol className="flex flex-col gap-2" data-testid="editor-lead-historico">
          {historico.map((evento, indice) => {
            const Icone = ICONES_DO_HISTORICO[evento.tipo];
            return (
              <li key={`${evento.tipo}-${indice}`} className="flex gap-2.5 text-[12.5px]">
                <Icone className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium leading-snug">{evento.titulo}</span>
                  {evento.detalhe ? <span className="whitespace-pre-line text-muted-foreground line-clamp-3">{evento.detalhe}</span> : null}
                  <span className="text-[11.5px] tabular-nums text-muted-foreground">
                    {evento.data ? formatarDataHora(evento.data) : 'Sem data'}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Secao>
  );
}

/**
 * Editar lead: a ficha do lead da conversa aberta, com contato, negócio, etiquetas, dados do lead, compras,
 * tarefas, notas e histórico. Cada seção grava no Nexus pelo próprio botão.
 */
export function EditorLead({ contaId, onFechar, onAbrirProjeto, onContatoSemLead }: PropsEditorLead) {
  const [lead, setLead] = useState<LeadCrm | null>(null);
  const [ficha, setFicha] = useState<FichaLead | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);
  const [contatoSemLead, setContatoSemLead] = useState<ContatoSemLead | null>(null);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    setAviso(null);
    void (async () => {
      const achado = await resultadoSeguro(window.arthenaZap.crm.leadDaConversa(contaId));
      if (cancelado) return;
      if (!achado.ok) {
        setErro(achado.erro);
        setCarregando(false);
        return;
      }
      if (achado.dados.situacao === 'sem-projeto') onAbrirProjeto?.();
      if (achado.dados.situacao !== 'encontrado' || achado.dados.lead === null) {
        setLead(null);
        setFicha(null);
        setAviso(achado.dados.mensagem);
        if (achado.dados.codigo === 'LEAD_NAO_ENCONTRADO' && achado.dados.contato) {
          setContatoSemLead(achado.dados.contato);
        } else {
          setContatoSemLead(null);
        }
        setCarregando(false);
        return;
      }
      setLead(achado.dados.lead);
      setContatoSemLead(null);
      const dados = await resultadoSeguro(window.arthenaZap.crm.ficha(contaId, achado.dados.lead.id));
      if (cancelado) return;
      if (dados.ok) {
        setFicha(dados.dados);
      } else {
        setErro(dados.erro);
      }
      setCarregando(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [contaId, tentativa]);

  async function recarregarFicha(): Promise<void> {
    if (lead === null) return;
    const dados = await resultadoSeguro(window.arthenaZap.crm.ficha(contaId, lead.id));
    if (dados.ok) {
      setFicha(dados.dados);
    } else {
      avisar('erro', dados.erro);
    }
  }

  let conteudo: ReactNode;
  if (carregando) {
    conteudo = <SkeletonLinhas linhas={6} />;
  } else if (erro !== null) {
    conteudo = <EstadoErro mensagem={erro} onTentar={() => setTentativa((numero) => numero + 1)} testid="editor-lead-erro" testidTentar="editor-lead-tentar" />;
  } else if (ficha === null || lead === null) {
    conteudo = (
      <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
        <p className="text-[13px] text-muted-foreground" data-testid="editor-lead-sem-lead">
          {aviso ?? 'Este contato ainda não está no CRM.'}
        </p>
        {contatoSemLead && onContatoSemLead ? (
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variante="primario"
              tamanho="pequeno"
              onClick={() => onContatoSemLead(contatoSemLead, 'criar')}
              data-testid="editor-lead-criar"
            >
              Criar lead
            </Button>
            <Button
              variante="secundario"
              tamanho="pequeno"
              onClick={() => onContatoSemLead(contatoSemLead, 'vincular')}
              data-testid="editor-lead-vincular"
            >
              Vincular a um lead
            </Button>
          </div>
        ) : null}
      </div>
    );
  } else {
    conteudo = (
      <>
        <div className="flex flex-wrap items-center gap-2">
          {ficha.etapa ? <Badge variante="neutro">{ficha.etapa}</Badge> : null}
          {ficha.etiquetas.map((etiqueta) => (
            <Badge key={etiqueta} variante="neutro">
              {etiqueta}
            </Badge>
          ))}
          <LinkLead url={ficha.url} />
        </div>
        <Secao titulo="Contato">
          <FormularioContato contaId={contaId} leadId={ficha.id} contato={ficha.contato} onSalvo={setFicha} />
        </Secao>
        <div className="border-t border-border pt-4">
          <NegocioLead contaId={contaId} lead={lead} />
        </div>
        <SecaoEtiquetas contaId={contaId} leadId={ficha.id} etiquetas={ficha.etiquetas} onMudou={recarregarFicha} />
        <Secao titulo="Dados do lead">
          <CamposDoLead contaId={contaId} leadId={ficha.id} campos={ficha.campos} onSalvo={setFicha} />
        </Secao>
        <SecaoCompras compras={ficha.compras} />
        <div className="border-t border-border pt-4">
          <TarefasLead contaId={contaId} leadId={ficha.id} />
        </div>
        <div className="border-t border-border pt-4">
          <NotasLead contaId={contaId} leadId={ficha.id} versao={0} />
        </div>
        <SecaoHistorico historico={ficha.historico} />
      </>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) onFechar();
      }}
    >
      <DialogContent
        className="flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-none flex-col gap-0 overflow-hidden p-0"
        data-testid="editor-lead"
      >
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle>{ficha?.nome ?? 'Editar lead'}</DialogTitle>
          <DialogDescription>Cada seção grava no Nexus pelo próprio botão.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">{conteudo}</div>
        <DialogFooter className="border-t border-border px-4 py-3">
          <Button variante="secundario" onClick={onFechar} data-testid="editor-lead-fechar">
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
