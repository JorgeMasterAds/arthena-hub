import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Eraser, ImagePlus, Pencil, Plus, RefreshCw, Trash, Undo2, Users } from 'lucide-react';
import { LIMITE_NOME_CONTA, fotoDaConta, validarNomeConta } from '../../../core/contas';
import type { ContaInsta, EstadoInsta } from '../../nucleo/tipos';
import { avisar } from '../../../painel/lib/avisos';
import { CampoTexto } from '../../../painel/componentes/CampoTexto';
import { CartaoLuz } from '../../../painel/componentes/efeitos/cartao-luz';
import { ConfirmarAcao } from '../../../painel/componentes/ConfirmarAcao';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../../../painel/componentes/Estados';
import { TituloSecao } from '../../../painel/componentes/integracoes/Blocos';
import { Button } from '../../../painel/componentes/ui/button';
import { AvatarConta } from './AvatarConta';
import { pontePronta, resultadoSeguro } from '../ponte';

/** Ação que roda numa conta. Enquanto uma roda, os botões de todas as contas ficam travados. */
type AcaoConta = 'renomear' | 'trocarFoto' | 'usarFotoDoInstagram' | 'recarregar' | 'limparCache' | 'remover';
/** Editor que abre dentro do bloco da conta. Só um aberto por vez. */
type Editor = 'renomear';

/**
 * Seção Contas das Configurações: um bloco por conta, com nome, foto e as ações da conta.
 * Renomear abre um campo dentro do bloco. Limpar cache e remover pedem confirmação antes;
 * remover não apaga a conta no Instagram.
 */
export function SecaoContas() {
  const [estado, setEstado] = useState<EstadoInsta | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [emAndamento, setEmAndamento] = useState<{ id: string; acao: AcaoConta } | null>(null);
  const [editando, setEditando] = useState<{ id: string; tipo: Editor } | null>(null);
  const [nomeEdicao, setNomeEdicao] = useState('');
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<{ id: string; acao: 'limparCache' | 'remover' } | null>(null);

  const carregar = useCallback(async () => {
    setErroCarga(null);
    const r = await resultadoSeguro(window.arthenaInsta.painel.estado());
    if (r.ok) setEstado(r.dados);
    else setErroCarga(r.erro);
  }, []);

  useEffect(() => {
    if (!pontePronta()) return;
    const cancelarEscuta = window.arthenaInsta.eventos.aoMudarEstado((novo) => setEstado(novo));
    void carregar();
    return cancelarEscuta;
  }, [carregar]);

  const contas = estado?.contas ?? [];
  const travado = emAndamento !== null;
  const nomeEmConfirmacao = contas.find((conta) => conta.id === confirmar?.id)?.nome ?? 'esta conta';

  function abrirEditor(conta: ContaInsta, tipo: Editor) {
    if (editando?.id === conta.id && editando.tipo === tipo) {
      setEditando(null);
      return;
    }
    setNomeEdicao(conta.nome);
    setErroNome(null);
    setEditando({ id: conta.id, tipo });
  }

  async function abrirNovaConta() {
    const r = await resultadoSeguro(window.arthenaInsta.painel.abrirNovaConta());
    if (!r.ok) avisar('erro', r.erro);
  }

  async function salvarNome(conta: ContaInsta, evento: FormEvent) {
    evento.preventDefault();
    if (travado) return;
    const validacao = validarNomeConta(nomeEdicao);
    if (!validacao.ok) {
      setErroNome(validacao.erro);
      return;
    }
    setEmAndamento({ id: conta.id, acao: 'renomear' });
    const r = await resultadoSeguro(window.arthenaInsta.contas.renomear(conta.id, validacao.nome));
    setEmAndamento(null);
    if (r.ok) {
      setEstado(r.dados);
      // Fecha só o editor de nome desta conta: se o usuário já abriu outro editor enquanto a resposta chegava, ele fica.
      setEditando((atual) => (atual?.id === conta.id && atual.tipo === 'renomear' ? null : atual));
      avisar('sucesso', 'Nome da conta salvo.');
    } else {
      setErroNome(r.erro);
    }
  }

  async function trocarFoto(conta: ContaInsta) {
    if (travado) return;
    setEmAndamento({ id: conta.id, acao: 'trocarFoto' });
    const escolha = await resultadoSeguro(window.arthenaInsta.contas.escolherArquivoFoto());
    if (!escolha.ok) {
      setEmAndamento(null);
      avisar('erro', escolha.erro);
      return;
    }
    // Cancelar o seletor não muda a foto.
    if (escolha.dados === null) {
      setEmAndamento(null);
      return;
    }
    const r = await resultadoSeguro(window.arthenaInsta.contas.definirFotoPersonalizada(conta.id, escolha.dados));
    setEmAndamento(null);
    if (r.ok) {
      setEstado(r.dados);
      avisar('sucesso', 'Foto da conta atualizada.');
    } else {
      avisar('erro', r.erro);
    }
  }

  async function usarFotoDoInstagram(conta: ContaInsta) {
    if (travado) return;
    setEmAndamento({ id: conta.id, acao: 'usarFotoDoInstagram' });
    const r = await resultadoSeguro(window.arthenaInsta.contas.definirFotoPersonalizada(conta.id, null));
    setEmAndamento(null);
    if (r.ok) {
      setEstado(r.dados);
      avisar('sucesso', 'A conta voltou a usar a foto do Instagram.');
    } else {
      avisar('erro', r.erro);
    }
  }

  async function recarregar(conta: ContaInsta) {
    if (travado) return;
    setEmAndamento({ id: conta.id, acao: 'recarregar' });
    const r = await resultadoSeguro(window.arthenaInsta.contas.recarregar(conta.id));
    setEmAndamento(null);
    if (r.ok) avisar('sucesso', 'Recarregando esta conta.');
    else avisar('erro', r.erro);
  }

  async function confirmarLimparCache() {
    if (confirmar === null) return;
    const { id } = confirmar;
    setEmAndamento({ id, acao: 'limparCache' });
    const r = await resultadoSeguro(window.arthenaInsta.contas.limparCache(id));
    setEmAndamento(null);
    setConfirmar(null);
    if (r.ok) avisar('sucesso', 'Cache limpo. A conta continua conectada.');
    else avisar('erro', r.erro);
  }

  async function confirmarRemover() {
    if (confirmar === null) return;
    const { id } = confirmar;
    setEmAndamento({ id, acao: 'remover' });
    const r = await resultadoSeguro(window.arthenaInsta.contas.remover(id));
    setEmAndamento(null);
    setConfirmar(null);
    if (r.ok) {
      setEstado(r.dados);
      avisar('sucesso', 'Conta removida.');
    } else {
      avisar('erro', r.erro);
    }
  }

  return (
    <section className="flex flex-col gap-3" data-testid="secao-contas" aria-labelledby="titulo-contas">
      <TituloSecao id="titulo-contas">Contas</TituloSecao>
      <p className="text-[12px] leading-relaxed text-muted-foreground">
        Cada conta tem a própria sessão do Instagram. Trocar de conta não mistura os dados.
      </p>

      {erroCarga && !estado ? (
        <EstadoErro
          mensagem={erroCarga}
          onTentar={() => void carregar()}
          testid="erro-carga-contas"
          testidTentar="tentar-carga-contas"
        />
      ) : null}
      {!estado && !erroCarga ? <CarregandoLista linhas={2} /> : null}
      {estado && contas.length === 0 ? (
        <EstadoVazio
          icone={Users}
          titulo="Nenhuma conta conectada."
          texto="Conecte uma conta do Instagram para começar a usar as ferramentas."
          acao={
            <Button variante="primario" data-testid="botao-conectar-conta-vazio" onClick={() => void abrirNovaConta()}>
              <Plus className="size-3.5" aria-hidden="true" />
              Conectar conta
            </Button>
          }
        />
      ) : null}

      {contas.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label="Contas conectadas">
          {contas.map((conta) => {
            const acaoAqui = emAndamento?.id === conta.id ? emAndamento.acao : null;
            const editor = editando?.id === conta.id ? editando.tipo : null;
            const idNome = `nome-conta-${conta.id}`;
            return (
              <li key={conta.id}>
                <CartaoLuz role="group" aria-labelledby={idNome} data-testid="cartao-conta" className="flex flex-col gap-3 p-3.5">
                  <div className="flex items-center gap-3">
                    <AvatarConta nome={conta.nome} foto={fotoDaConta(conta)} className="size-11 text-[15px]" />
                    <div className="min-w-0 flex-1">
                      <h4 id={idNome} className="truncate text-[14px] font-semibold tracking-[-0.01em]">
                        {conta.nome}
                      </h4>
                      <p className="truncate text-[12.5px] text-muted-foreground">
                        {conta.usuario ? `@${conta.usuario}` : 'Ainda sem login'}
                      </p>
                    </div>
                  </div>

                  {editor === 'renomear' ? (
                    <form onSubmit={(evento) => void salvarNome(conta, evento)} className="flex flex-col gap-2.5" noValidate>
                      <CampoTexto
                        id={`renomear-${conta.id}`}
                        data-testid="campo-renomear-conta"
                        rotulo="Nome da conta"
                        valor={nomeEdicao}
                        maxLength={LIMITE_NOME_CONTA}
                        erro={erroNome}
                        autoFocus
                        desabilitado={travado}
                        onChange={(valor) => {
                          setNomeEdicao(valor);
                          setErroNome(null);
                        }}
                      />
                      <div className="flex justify-end gap-2">
                        <Button variante="secundario" tamanho="pequeno" disabled={travado} onClick={() => setEditando(null)}>
                          Cancelar
                        </Button>
                        <Button
                          type="submit"
                          variante="primario"
                          tamanho="pequeno"
                          carregando={acaoAqui === 'renomear'}
                          data-testid="salvar-renomear-conta"
                        >
                          Salvar
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      variante="secundario"
                      tamanho="pequeno"
                      disabled={travado}
                      aria-expanded={editor === 'renomear'}
                      data-testid="conta-renomear"
                      onClick={() => abrirEditor(conta, 'renomear')}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                      Renomear
                    </Button>
                    <Button
                      variante="secundario"
                      tamanho="pequeno"
                      carregando={acaoAqui === 'trocarFoto'}
                      disabled={travado}
                      data-testid="conta-trocar-foto"
                      onClick={() => void trocarFoto(conta)}
                    >
                      {acaoAqui === 'trocarFoto' ? null : <ImagePlus className="size-3.5" aria-hidden="true" />}
                      Trocar foto
                    </Button>
                    {conta.fotoPersonalizada ? (
                      <Button
                        variante="fantasma"
                        tamanho="pequeno"
                        carregando={acaoAqui === 'usarFotoDoInstagram'}
                        disabled={travado}
                        data-testid="conta-usar-foto-instagram"
                        onClick={() => void usarFotoDoInstagram(conta)}
                      >
                        {acaoAqui === 'usarFotoDoInstagram' ? null : <Undo2 className="size-3.5" aria-hidden="true" />}
                        Usar a foto do Instagram
                      </Button>
                    ) : null}
                    <Button
                      variante="fantasma"
                      tamanho="pequeno"
                      carregando={acaoAqui === 'recarregar'}
                      disabled={travado}
                      data-testid="conta-recarregar"
                      onClick={() => void recarregar(conta)}
                    >
                      {acaoAqui === 'recarregar' ? null : <RefreshCw className="size-3.5" aria-hidden="true" />}
                      Recarregar
                    </Button>
                    <Button
                      variante="fantasma"
                      tamanho="pequeno"
                      disabled={travado}
                      data-testid="conta-limpar-cache"
                      onClick={() => setConfirmar({ id: conta.id, acao: 'limparCache' })}
                    >
                      <Eraser className="size-3.5" aria-hidden="true" />
                      Limpar cache
                    </Button>
                    <Button
                      variante="contorno"
                      tamanho="pequeno"
                      disabled={travado}
                      data-testid="conta-remover"
                      className="text-destructive"
                      onClick={() => setConfirmar({ id: conta.id, acao: 'remover' })}
                    >
                      <Trash className="size-3.5" aria-hidden="true" />
                      Remover conta
                    </Button>
                  </div>
                </CartaoLuz>
              </li>
            );
          })}
        </ul>
      ) : null}

      <ConfirmarAcao
        aberto={confirmar?.acao === 'limparCache'}
        titulo={`Limpar o cache de ${nomeEmConfirmacao}?`}
        descricao="Apaga só os arquivos temporários desta conta. O login continua salvo."
        textoConfirmar="Limpar cache"
        carregando={emAndamento?.acao === 'limparCache'}
        onConfirmar={() => void confirmarLimparCache()}
        onCancelar={() => setConfirmar(null)}
      />
      <ConfirmarAcao
        aberto={confirmar?.acao === 'remover'}
        titulo={`Remover ${nomeEmConfirmacao}?`}
        descricao="Remover esta conta apaga o login e os dados dela neste computador. Isso não apaga a conta no Instagram."
        textoConfirmar="Remover conta"
        perigoso
        carregando={emAndamento?.acao === 'remover'}
        onConfirmar={() => void confirmarRemover()}
        onCancelar={() => setConfirmar(null)}
      />
    </section>
  );
}
