import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, Check, Eraser, ImagePlus, Moon, Palette, Pencil, RefreshCw, Trash, Undo2 } from 'lucide-react';
import { LIMITE_NOME_CONTA, PALETA_CORES, hexDaCor, plataformaDaConta, rotuloDaCor, validarNomeConta } from '../../core/contas';
import { aplicarPlataformaDoTema, plataformaDoTema } from '../lib/tema-plataforma';
import type { Conta, ContaId, CorConta } from '../../core/tipos';
import { avisar } from '../lib/avisos';
import { cn } from '../lib/utils';
import { resultadoSeguro } from '../ponte';
import { CampoTexto } from './CampoTexto';
import { ConfirmacaoRemocao } from './ConfirmacaoRemocao';
import { Button } from './ui/button';

type Passo = 'lista' | 'renomear' | 'cor' | 'limparCache' | 'remover' | 'usarFotoDoWhatsApp';

/** Uma opção da lista. O nome vira o data-testid (menu-conta-<nome>). A ação roda ao escolher a opção. */
interface ItemLista {
  nome: 'renomear' | 'trocarFoto' | 'usarFotoDoWhatsApp' | 'cor' | 'reconectar' | 'nuncaDormir' | 'limparCache' | 'remover';
  rotulo: string;
  icone: LucideIcon;
  perigo?: boolean;
  /** Opção de ligar e desligar: true mostra o sinal de marcado. */
  marcado?: boolean;
  aoEscolher: () => void;
}

const TITULOS: Record<Passo, string> = {
  lista: 'Opções do número',
  renomear: 'Renomear',
  cor: 'Trocar cor',
  limparCache: 'Limpar cache',
  remover: 'Remover número',
  usarFotoDoWhatsApp: 'Usar a foto do WhatsApp',
};

/**
 * Menu que abre ao clicar com o botão direito no número da faixa. Janela pequena: uma lista de opções, e cada
 * opção abre seu passo na mesma janela. Remover pede duas confirmações.
 */
export function TelaMenuConta({ contaId }: { contaId: string }) {
  const [conta, setConta] = useState<Conta | null>(null);
  const [passo, setPasso] = useState<Passo>('lista');
  const [ocupado, setOcupado] = useState(false);
  const [nome, setNome] = useState('');
  const [erroNome, setErroNome] = useState<string | null>(null);
  /** Contas com "Nunca dormir" (modo dormir). null enquanto as preferências não chegaram. */
  const [nuncaDormir, setNuncaDormir] = useState<ContaId[] | null>(null);

  useEffect(() => {
    void resultadoSeguro(window.arthenaZap.painel.estado()).then((r) => {
      if (!r.ok) return;
      const achada = r.dados.contas.find((item) => item.id === contaId) ?? null;
      setConta(achada);
      setNome(achada?.nome ?? '');
    });
  }, [contaId]);

  useEffect(() => {
    void resultadoSeguro(window.arthenaZap.preferencias.obter()).then((r) => {
      if (r.ok) setNuncaDormir(r.dados.nuncaDormir);
    });
  }, []);

  // A janela do menu é separada e não recebe o estado do painel: segue a plataforma da própria conta.
  const plataformaTema = conta === null ? null : plataformaDoTema(conta);
  useEffect(() => {
    if (plataformaTema !== null) aplicarPlataformaDoTema(plataformaTema);
  }, [plataformaTema]);

  function fechar() {
    window.close();
  }

  if (conta === null) {
    return <div className="flex h-screen items-center justify-center text-[13px] text-muted-foreground">Carregando…</div>;
  }

  async function reconectar() {
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.reconectar(contaId));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  /** Liga ou desliga "Nunca dormir" nesta conta: ela fica sempre aberta e continua avisando mensagem nova. */
  async function alternarNuncaDormir() {
    if (nuncaDormir === null) return;
    const lista = nuncaDormir.includes(contaId) ? nuncaDormir.filter((id) => id !== contaId) : [...nuncaDormir, contaId];
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.preferencias.salvar({ nuncaDormir: lista }));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  async function salvarNome(evento: FormEvent) {
    evento.preventDefault();
    const validacao = validarNomeConta(nome);
    if (!validacao.ok) {
      setErroNome(validacao.erro);
      return;
    }
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.renomear(contaId, validacao.nome));
    setOcupado(false);
    if (r.ok) fechar();
    else setErroNome(r.erro);
  }

  async function escolherCor(cor: CorConta) {
    if (cor === conta?.cor) {
      fechar();
      return;
    }
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.mudarCor(contaId, cor));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  async function trocarFoto() {
    setOcupado(true);
    const escolha = await resultadoSeguro(window.arthenaZap.contas.escolherArquivoFoto());
    if (!escolha.ok) {
      setOcupado(false);
      avisar('erro', escolha.erro);
      return;
    }
    if (escolha.dados === null) {
      // Cancelou o seletor: a janela continua aberta, sem mensagem.
      setOcupado(false);
      return;
    }
    const r = await resultadoSeguro(window.arthenaZap.contas.definirFotoPersonalizada(contaId, escolha.dados));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  async function usarFotoDoWhatsApp() {
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.definirFotoPersonalizada(contaId, null));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  async function limparCache() {
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.limparCache(contaId));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  async function remover() {
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.remover(contaId));
    setOcupado(false);
    if (r.ok) fechar();
    else avisar('erro', r.erro);
  }

  const ehTelegram = plataformaDaConta(conta) === 'telegram';
  const servico = ehTelegram ? 'Telegram' : 'WhatsApp';
  const tituloLista = ehTelegram ? 'Opções da conta' : 'Opções do número';
  const rotuloRemover = ehTelegram ? 'Remover conta' : 'Remover número';

  // Só aparece quando há foto escolhida. Descartar a foto pede confirmação antes (passo usarFotoDoWhatsApp).
  const itemUsarFotoDoWhatsApp: ItemLista = {
    nome: 'usarFotoDoWhatsApp',
    rotulo: 'Usar a foto do WhatsApp',
    icone: Undo2,
    aoEscolher: () => setPasso('usarFotoDoWhatsApp'),
  };

  const itens: ItemLista[] = [
    { nome: 'renomear', rotulo: 'Renomear', icone: Pencil, aoEscolher: () => setPasso('renomear') },
    { nome: 'trocarFoto', rotulo: 'Trocar foto…', icone: ImagePlus, aoEscolher: () => void trocarFoto() },
    ...(conta.fotoPersonalizada === undefined || ehTelegram ? [] : [itemUsarFotoDoWhatsApp]),
    { nome: 'cor', rotulo: 'Trocar cor', icone: Palette, aoEscolher: () => setPasso('cor') },
    { nome: 'reconectar', rotulo: 'Reconectar', icone: RefreshCw, aoEscolher: () => void reconectar() },
    ...(nuncaDormir === null
      ? []
      : [
          {
            nome: 'nuncaDormir' as const,
            rotulo: 'Nunca dormir',
            icone: Moon,
            marcado: nuncaDormir.includes(contaId),
            aoEscolher: () => void alternarNuncaDormir(),
          },
        ]),
    { nome: 'limparCache', rotulo: 'Limpar cache', icone: Eraser, aoEscolher: () => setPasso('limparCache') },
    { nome: 'remover', rotulo: rotuloRemover, icone: Trash, perigo: true, aoEscolher: () => setPasso('remover') },
  ];

  return (
    <div data-testid="menu-conta-janela" className="flex h-screen flex-col gap-3 bg-background p-3 text-foreground">
      <div className="flex items-center gap-2">
        {passo !== 'lista' ? (
          <Button variante="fantasma" tamanho="icone" aria-label="Voltar" disabled={ocupado} onClick={() => setPasso('lista')}>
            <ArrowLeft />
          </Button>
        ) : null}
        <div className="min-w-0">
          <h1 className="truncate text-[14px] font-semibold tracking-[-0.01em]">{passo === 'lista' ? tituloLista : passo === 'remover' ? rotuloRemover : TITULOS[passo]}</h1>
          <p className="truncate text-[12px] text-muted-foreground">{conta.nome}</p>
        </div>
      </div>

      {passo === 'lista' ? (
        <ul className="flex flex-col gap-1" role="menu" aria-label={tituloLista}>
          {itens.map((item) => (
            <li key={item.nome} role="none">
              <button
                type="button"
                role={item.marcado === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={item.marcado}
                title={item.nome === 'nuncaDormir' ? 'A conta fica sempre aberta e continua avisando mensagem nova. Usa mais memória.' : undefined}
                data-testid={`menu-conta-${item.nome}`}
                disabled={ocupado}
                onClick={item.aoEscolher}
                className={cn(
                  'flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius)] px-3 text-left text-[13px] outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                  item.perigo ? 'text-destructive' : 'text-foreground',
                )}
              >
                <item.icone className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.rotulo}</span>
                {item.marcado ? <Check className="ml-auto size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {passo === 'renomear' ? (
        <form onSubmit={(e) => void salvarNome(e)} className="flex flex-col gap-3">
          <CampoTexto
            id="campo-renomear"
            data-testid="campo-renomear-conta"
            rotulo={ehTelegram ? 'Nome da conta' : 'Nome do número'}
            valor={nome}
            maxLength={LIMITE_NOME_CONTA}
            erro={erroNome}
            autoFocus
            onChange={(valor) => {
              setNome(valor);
              setErroNome(null);
            }}
          />
          <div className="flex justify-end gap-2">
            <Button variante="secundario" disabled={ocupado} onClick={() => setPasso('lista')}>
              Cancelar
            </Button>
            <Button variante="primario" type="submit" carregando={ocupado} data-testid="salvar-renomear-conta">
              Salvar
            </Button>
          </div>
        </form>
      ) : null}

      {passo === 'cor' ? (
        <RadioGroupPrimitive.Root
          aria-label="Cor do número"
          value={conta.cor}
          onValueChange={(valor) => void escolherCor(valor as CorConta)}
          className="grid grid-cols-4 justify-items-center gap-3 py-1"
        >
          {PALETA_CORES.map((item) => (
            <RadioGroupPrimitive.Item
              key={item.id}
              value={item.id}
              aria-label={rotuloDaCor(item.id)}
              data-testid="opcao-cor"
              disabled={ocupado}
              className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:ring-2 data-[state=checked]:ring-foreground data-[state=checked]:ring-offset-2 data-[state=checked]:ring-offset-background"
              style={{ background: hexDaCor(item.id) }}
            >
              <RadioGroupPrimitive.Indicator className="inline-flex items-center justify-center">
                <Check className="size-4 text-white" aria-hidden="true" />
              </RadioGroupPrimitive.Indicator>
            </RadioGroupPrimitive.Item>
          ))}
        </RadioGroupPrimitive.Root>
      ) : null}

      {passo === 'usarFotoDoWhatsApp' ? (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] leading-snug text-muted-foreground">
            A foto que você escolheu sai deste número.
            {conta.fotoPerfil ? '' : ' O WhatsApp ainda não enviou outra foto, então aparecem só as iniciais.'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variante="secundario" disabled={ocupado} onClick={() => setPasso('lista')}>
              Cancelar
            </Button>
            <Button
              variante="primario"
              carregando={ocupado}
              data-testid="confirmar-usar-foto-whatsapp"
              onClick={() => void usarFotoDoWhatsApp()}
            >
              Usar a foto do WhatsApp
            </Button>
          </div>
        </div>
      ) : null}

      {passo === 'limparCache' ? (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] leading-snug text-muted-foreground">
            {`Apaga só arquivos temporários ${ehTelegram ? 'desta conta' : 'deste número'}. A conexão com o ${servico} continua ativa.`}
          </p>
          <div className="flex justify-end gap-2">
            <Button variante="secundario" disabled={ocupado} onClick={() => setPasso('lista')}>
              Cancelar
            </Button>
            <Button variante="primario" carregando={ocupado} data-testid="confirmar-limpar-cache" onClick={() => void limparCache()}>
              Limpar cache
            </Button>
          </div>
        </div>
      ) : null}

      {passo === 'remover' ? (
        <ConfirmacaoRemocao nome={conta.nome} ocupado={ocupado} plataforma={plataformaDaConta(conta)} onCancelar={() => setPasso('lista')} onConfirmar={() => void remover()} />
      ) : null}
    </div>
  );
}
