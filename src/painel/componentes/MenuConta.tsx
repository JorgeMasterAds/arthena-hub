import { useState } from 'react';
import type { FormEvent } from 'react';
import { Ellipsis, Eraser, Pencil, RefreshCw, Trash, Upload } from 'lucide-react';
import { LIMITE_NOME_CONTA, plataformaDaConta, validarNomeConta } from '../../core/contas';
import type { Conta, EstadoPainel } from '../../core/tipos';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';
import { CampoTexto } from './CampoTexto';
import { ConfirmacaoRemocao } from './ConfirmacaoRemocao';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

type TipoDialogo = 'renomear' | 'limparCache' | 'remover';

export interface MenuContaProps {
  conta: Conta;
  onEstado: (estado: EstadoPainel) => void;
  /** Só contas do Instagram: abre a aba Publicar do painel. */
  aoPublicar?: () => void;
}

/** Opções da conta ativa: renomear, reconectar, limpar cache e remover. Cada ação abre o seu diálogo. Cor e foto ficam no menu do botão direito da faixa. */
export function MenuConta({ conta, onEstado, aoPublicar }: MenuContaProps) {
  const [dialogo, setDialogo] = useState<TipoDialogo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [nome, setNome] = useState(conta.nome);
  // Textos certos para cada plataforma: conta do Instagram e do Telegram não são "número" nem "WhatsApp".
  const ehInsta = conta.plataforma === 'instagram';
  const ehTelegram = plataformaDaConta(conta) === 'telegram';
  const servico = ehInsta ? 'Instagram' : ehTelegram ? 'Telegram' : 'WhatsApp';
  const item = ehInsta ? 'conta' : ehTelegram ? 'conta do Telegram' : 'número';
  const [erroNome, setErroNome] = useState<string | null>(null);

  function abrirDialogo(tipo: TipoDialogo) {
    if (tipo === 'renomear') {
      setNome(conta.nome);
      setErroNome(null);
    }
    setDialogo(tipo);
  }

  function fecharDialogo() {
    if (ocupado) return;
    setDialogo(null);
  }

  async function salvarNome() {
    if (ocupado) return;
    const validacao = validarNomeConta(nome);
    if (!validacao.ok) {
      setErroNome(validacao.erro);
      return;
    }
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.renomear(conta.id, validacao.nome));
    setOcupado(false);
    if (r.ok) {
      onEstado(r.dados);
      setDialogo(null);
      avisar('sucesso', 'Nome da conta salvo.');
    } else {
      setErroNome(r.erro);
    }
  }

  async function limparCache() {
    if (ocupado) return;
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.limparCache(conta.id));
    setOcupado(false);
    setDialogo(null);
    if (r.ok) avisar('sucesso', 'Cache limpo. A conta continua conectada.');
    else avisar('erro', r.erro);
  }

  async function reconectar() {
    if (ocupado) return;
    const r = await resultadoSeguro(window.arthenaZap.contas.reconectar(conta.id));
    if (r.ok) avisar('sucesso', `Recarregando o ${servico} ${ehInsta || ehTelegram ? 'desta conta' : 'deste número'}.`);
    else avisar('erro', r.erro);
  }

  async function removerConta() {
    if (ocupado) return;
    setOcupado(true);
    const r = await resultadoSeguro(window.arthenaZap.contas.remover(conta.id));
    setOcupado(false);
    if (r.ok) {
      setDialogo(null);
      onEstado(r.dados);
      avisar('sucesso', ehTelegram ? 'Conta do Telegram removida.' : 'Número removido.');
    } else {
      avisar('erro', r.erro);
    }
  }

  function enviarRenomear(evento: FormEvent) {
    evento.preventDefault();
    void salvarNome();
  }

  return (
    <>
      {/* Não modal: o diálogo que abre a partir do menu não herda a trava de cliques do menu (pointer-events preso). */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variante="fantasma"
            tamanho="icone"
            data-testid="botao-menu-conta"
            aria-label="Opções da conta"
            title="Opções da conta"
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent data-testid="menu-conta" aria-label="Opções da conta" className="min-w-44">
          {aoPublicar ? (
            <DropdownMenuItem data-testid="menu-conta-publicar" onSelect={() => aoPublicar()}>
              <Upload aria-hidden="true" />
              Publicar
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem data-testid="menu-conta-renomear" onSelect={() => abrirDialogo('renomear')}>
            <Pencil aria-hidden="true" />
            Renomear
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="menu-conta-reconectar" onSelect={() => void reconectar()}>
            <RefreshCw aria-hidden="true" />
            Reconectar
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="menu-conta-limpar-cache" onSelect={() => abrirDialogo('limparCache')}>
            <Eraser aria-hidden="true" />
            Limpar cache
          </DropdownMenuItem>
          <div role="separator" className="my-1 h-px bg-border" />
          <DropdownMenuItem variante="perigo" data-testid="menu-conta-remover" onSelect={() => abrirDialogo('remover')}>
            <Trash aria-hidden="true" />
            Remover {item}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialogo === 'renomear'} onOpenChange={(aberto) => { if (!aberto) fecharDialogo(); }}>
        <DialogContent data-testid="dialogo-renomear-conta">
          <DialogHeader>
            <DialogTitle>Renomear conta</DialogTitle>
            <DialogDescription>O nome aparece na faixa de contas, à esquerda.</DialogDescription>
          </DialogHeader>
          <form onSubmit={enviarRenomear} className="flex flex-col gap-4">
            <CampoTexto
              id="campo-renomear"
              data-testid="campo-renomear-conta"
              rotulo="Nome da conta"
              valor={nome}
              maxLength={LIMITE_NOME_CONTA}
              erro={erroNome}
              autoFocus
              onChange={(valor) => {
                setNome(valor);
                setErroNome(null);
              }}
            />
            <DialogFooter>
              <Button variante="secundario" data-testid="cancelar-renomear-conta" disabled={ocupado} onClick={fecharDialogo}>
                Cancelar
              </Button>
              <Button variante="primario" type="submit" data-testid="salvar-renomear-conta" carregando={ocupado}>
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogo === 'limparCache'} onOpenChange={(aberto) => { if (!aberto) fecharDialogo(); }}>
        <DialogContent data-testid="dialogo-limpar-cache">
          <DialogHeader>
            <DialogTitle>Limpar cache</DialogTitle>
            <DialogDescription>
              Isso apaga só arquivos temporários desta conta. A conexão com o {servico} continua ativa.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variante="secundario" data-testid="cancelar-limpar-cache" disabled={ocupado} onClick={fecharDialogo}>
              Cancelar
            </Button>
            <Button variante="primario" data-testid="confirmar-limpar-cache" carregando={ocupado} onClick={() => void limparCache()}>
              Limpar cache
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogo === 'remover'} onOpenChange={(aberto) => { if (!aberto) fecharDialogo(); }}>
        <DialogContent data-testid="dialogo-remover-conta">
          <DialogHeader>
            <DialogTitle>Remover {item}</DialogTitle>
            <DialogDescription>Serão duas confirmações antes de apagar.</DialogDescription>
          </DialogHeader>
          <ConfirmacaoRemocao
            key={conta.id}
            nome={conta.nome}
            plataforma={plataformaDaConta(conta)}
            ocupado={ocupado}
            onCancelar={fecharDialogo}
            onConfirmar={() => void removerConta()}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
