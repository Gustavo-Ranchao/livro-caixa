'use strict';

// O rascunho pertence exclusivamente à loja em que o editor foi aberto.
let vpLojaEditor = null, vpCarga = 0, vpSalvando = false, vpAlterada = false;
let vpOriginal = null, vpDuplicada = false, vpEnderecoAlterado = false;
let vpSugestoesBusca = [], vpIndiceBusca = -1;
const vpCamposEndereco = {
  rua: 'vpRua', numero: 'vpNumeroEndereco', bairro: 'vpBairro', cidade: 'vpCidade',
  cep: 'vpCep', complemento: 'vpComplemento', referencia: 'vpReferencia',
  observacoes: 'vpObservacoesEntrega'
};

for (const evento of ['input', 'change']) {
  gcEl('vpEditor').addEventListener(evento, () => { vpAlterada = true; });
}
gcEl('vpEndereco').addEventListener('input', () => { vpEnderecoAlterado = true; });

async function abrirNovaVenda() {
  const loja = lojaAtual, carga = ++vpCarga;
  const editor = gcEl('vpEditor');
  editor.disabled = true;
  gcEl('vpCarregando').textContent = 'Carregando produtos e clientes…';
  if (vpLojaEditor !== loja) {
    vpLojaEditor = loja;
    vpClientes = [];
    vpProdutos = [];
    gcEl('vpTabela').replaceChildren();
    vpLimparVenda();
  }
  try {
    const [clientes, produtos] = await Promise.all([
      gcListar('clientes_vendas', '*', q => q.order('nome')),
      gcListar('produtos_estoque', '*', q => q.eq('ativo', true)
        .eq('encontrado_ultima_importacao', true).order('descricao')),
      gcCarregarTabelas(true)
    ]);
    if (loja !== lojaAtual || carga !== vpCarga) return;
    vpClientes = clientes;
    vpProdutos = produtos;
    vpListarClientes(gcEl('vpCliente').value);
    gcEl('vpTabela').innerHTML = gcOpcoesTabelas(gcEl('vpTabela').value || 'padrao');
    vpRenderItens();
    editor.disabled = vpSalvando;
    gcEl('vpCarregando').textContent = '';
  } catch (erro) {
    if (loja !== lojaAtual || carga !== vpCarga) return;
    gcEl('vpCarregando').innerHTML = '<button class="filter-btn" onclick="abrirNovaVenda()">Tentar carregar novamente</button>';
    gcErro(erro);
  }
}

function vpListarClientes(selecionado) {
  const select = gcEl('vpCliente');
  const historico = vpOriginal && !vpOriginal.cliente_id && vpOriginal.cliente_nome;
  const opcoes = [new Option(historico || 'Consumidor não identificado', '')];
  for (const c of vpClientes) {
    if (!c.ativo && c.id !== selecionado) continue;
    const nome = [gcNome(c), c.documento, vpTabelaLabel(c.tabela_preco), c.ativo ? '' : 'Inativo'];
    opcoes.push(new Option(nome.filter(Boolean).join(' — '), c.id));
  }
  select.replaceChildren(...opcoes);
  select.value = selecionado;
  gcEl('vpUsarCadastro').disabled = !selecionado;
}

function vpClienteSelecionado() {
  return vpClientes.find(c => c.id === gcEl('vpCliente').value);
}

function vpAbrirNovoCliente() {
  const loja = lojaAtual;
  gcFormCliente(null, async cliente => {
    if (loja !== lojaAtual || cliente.loja !== loja) return;
    if (!cliente.ativo) {
      alert('Cliente cadastrado como inativo. Ative-o em Clientes para usá-lo na venda.');
      return;
    }
    vpClientes.push(cliente);
    vpListarClientes(cliente.id);
    vpClienteMudou();
    vpAlterada = true;
  });
}

function vpClienteMudou() {
  const cliente = vpClienteSelecionado();
  const tabela = cliente?.tabela_preco || 'padrao';
  gcEl('vpUsarCadastro').disabled = !cliente;
  if (!vpEnderecoAlterado || !vpEntregaAtiva() ||
      confirm('Substituir o endereço digitado pelos dados do cliente selecionado?')) vpUsarEnderecoCliente();
  if (tabela !== gcEl('vpTabela').value) {
    gcEl('vpTabela').value = tabela;
    vpTabelaMudou();
  }
}

function vpTabelaMudou() {
  const tabela = gcEl('vpTabela').value;
  if ((vpItensVenda.length || vpProdutoAtual) &&
      !confirm('Aplicar os preços de ' + vpTabelaLabel(tabela) + ' aos itens já informados? Ao cancelar, os preços atuais serão mantidos.')) return;
  const produtos = new Map(vpProdutos.map(p => [p.id, p]));
  for (const item of vpItensVenda) {
    const produto = produtos.get(item.produto_id);
    if (produto) item.preco_unitario = gcCentavos(vpPrecoProduto(produto, tabela)) / 100;
  }
  const selecionado = produtos.get(vpProdutoAtual?.id);
  if (selecionado) gcEl('vpPreco').value = gcCentavos(vpPrecoProduto(selecionado, tabela)) / 100;
  vpRenderItens();
}

function vpPreencherEndereco(endereco) {
  vpEnderecoAlterado = false;
  for (const [campo, id] of Object.entries(vpCamposEndereco)) {
    gcEl(id).value = endereco?.[campo] || '';
  }
}

function vpUsarEnderecoCliente() {
  const c = vpClienteSelecionado();
  // Observações do cadastro são internas e nunca acompanham a nota do cliente.
  vpPreencherEndereco(c && {
    rua: c.rua, numero: c.numero, bairro: c.bairro,
    cidade: c.cidade, cep: c.cep, complemento: c.complemento
  });
  vpAlterada = true;
}

function vpEntregaAtiva() {
  return gcEl('vpModalidade').value === 'entrega';
}

function vpModalidadeMudou() {
  const entrega = vpEntregaAtiva();
  gcEl('vpEndereco').hidden = !entrega;
  gcEl('vpCampoEntrega').hidden = !entrega;
  gcEl('vpEntrega').disabled = !entrega;
  vpAtualizarTotais();
}

function vpFecharBusca() {
  vpSugestoesBusca = [];
  vpIndiceBusca = -1;
  gcEl('vpSugestoes').classList.remove('open');
  gcEl('vpBuscaProduto').setAttribute('aria-expanded', 'false');
  gcEl('vpBuscaProduto').removeAttribute('aria-activedescendant');
}

function vpPesquisarProdutos() {
  vpFecharBusca();
  vpProdutoAtual = null;
  gcEl('vpPreco').value = '';
  vpAtualizarTotais();
  const texto = peNorm(gcEl('vpBuscaProduto').value);
  if (!texto) return;
  const tabela = gcEl('vpTabela').value;
  const exato = vpProdutos.find(p => peNorm(p.codigo) === texto);
  if (exato) vpSugestoesBusca.push(exato);
  for (const p of vpProdutos) {
    if (vpSugestoesBusca.length >= 30) break;
    if (p !== exato && peNorm([p.codigo, p.descricao, p.categoria].join(' ')).includes(texto)) {
      vpSugestoesBusca.push(p);
    }
  }
  const caixa = gcEl('vpSugestoes');
  caixa.innerHTML = vpSugestoesBusca.map((p, i) => `
    <button id="vpOpcao${i}" tabindex="-1" role="option" aria-selected="false" onclick="vpEscolherProduto(${i})">
      <span><strong>${gcHtml(p.codigo)}</strong> — ${gcHtml(p.descricao)}</span>
      <span>${vpMoedaUnitario(vpPrecoProduto(p, tabela))}</span>
    </button>`).join('') || '<div class="gc-empty">Nenhum produto encontrado.</div>';
  caixa.classList.add('open');
  gcEl('vpBuscaProduto').setAttribute('aria-expanded', 'true');
}

function vpBuscaTecla(e) {
  if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return;
  e.preventDefault();
  if (e.key === 'Escape') return vpCancelarEdicaoItem();
  if (!vpSugestoesBusca.length) {
    if (vpProdutoAtual) return gcEl('vpQuantidade').focus();
    vpPesquisarProdutos();
  }
  const n = vpSugestoesBusca.length;
  if (!n) return;
  if (e.key === 'Enter') return vpEscolherProduto(Math.max(0, vpIndiceBusca));
  if (vpIndiceBusca >= 0) gcEl('vpOpcao' + vpIndiceBusca).setAttribute('aria-selected', 'false');
  if (e.key === 'ArrowDown') vpIndiceBusca = (vpIndiceBusca + 1) % n;
  else vpIndiceBusca = vpIndiceBusca <= 0 ? n - 1 : vpIndiceBusca - 1;
  const opcao = gcEl('vpOpcao' + vpIndiceBusca);
  opcao.setAttribute('aria-selected', 'true');
  e.target.setAttribute('aria-activedescendant', opcao.id);
  opcao.scrollIntoView({ block: 'nearest' });
}

function vpItemTecla(e) {
  if (e.key === 'Escape') return vpCancelarEdicaoItem();
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (e.target.id === 'vpPreco') return vpAdicionarItem();
  gcEl('vpPreco').focus();
  gcEl('vpPreco').select();
}

function vpEscolherProduto(indice) {
  const produto = vpSugestoesBusca[indice];
  if (!produto) return;
  vpPreencherItem(produto, gcEl('vpQuantidade').value || 1, vpPrecoProduto(produto, gcEl('vpTabela').value));
}

function vpPreencherItem(produto, quantidade, preco) {
  vpFecharBusca();
  vpProdutoAtual = produto;
  gcEl('vpBuscaProduto').value = produto.codigo + ' — ' + produto.descricao;
  gcEl('vpQuantidade').value = quantidade;
  gcEl('vpPreco').value = (gcCentavos(preco) / 100).toFixed(2);
  gcEl('vpQuantidade').focus();
  gcEl('vpQuantidade').select();
  vpAtualizarTotais();
}

function vpEditarItem(indice) {
  const item = vpItensVenda[indice];
  if (!item) return;
  vpItemEditando = indice;
  // Uma nota continua editável mesmo que o produto tenha saído do catálogo.
  const produto = vpProdutos.find(p => p.id === item.produto_id) || { ...item, id: item.produto_id };
  gcEl('vpAdicionarBtn').textContent = 'Salvar item';
  vpPreencherItem(produto, item.quantidade, item.preco_unitario);
}

function vpCancelarEdicaoItem() {
  vpFecharBusca();
  vpItemEditando = -1;
  vpProdutoAtual = null;
  gcEl('vpBuscaProduto').value = '';
  gcEl('vpQuantidade').value = 1;
  gcEl('vpPreco').value = '';
  gcEl('vpAdicionarBtn').textContent = 'Adicionar item';
  vpAtualizarTotais();
}

function vpLerItem() {
  const p = vpProdutoAtual, anterior = vpItensVenda[vpItemEditando];
  const quantidade = gcEl('vpQuantidade').valueAsNumber;
  const digitado = gcEl('vpPreco').valueAsNumber;
  const preco_unitario = anterior && anterior.produto_id === p?.id && gcCentavos(anterior.preco_unitario) / 100 === digitado ? anterior.preco_unitario : gcCentavos(digitado) / 100;
  if (!p || !(quantidade > 0) || !(preco_unitario > 0)) return null;
  // Alterar preço ou quantidade não deve trocar o custo histórico pelo de hoje.
  if (anterior && anterior.produto_id === p.id) return { ...anterior, quantidade, preco_unitario };
  return {
    produto_id: p.id, codigo: p.codigo, descricao: p.descricao, unidade_comercial: p.unidade_comercial,
    custo_unitario: Number(p.custo_unitario || 0), preco_padrao: Number(p.preco_padrao ?? preco_unitario),
    quantidade, preco_unitario
  };
}

function vpItensComPrevia() {
  const item = vpLerItem();
  if (!item) return vpItensVenda;
  const itens = vpItensVenda.slice();
  if (vpItemEditando >= 0) {
    itens[vpItemEditando] = item;
    return itens;
  }
  const indice = itens.findIndex(i => i.produto_id === item.produto_id &&
    i.preco_unitario === item.preco_unitario && i.custo_unitario === item.custo_unitario &&
    i.preco_padrao === item.preco_padrao);
  if (indice < 0) itens.push(item);
  else itens[indice] = { ...item, id: itens[indice].id, quantidade: Number((itens[indice].quantidade + item.quantidade).toFixed(3)) };
  return itens;
}

function vpAdicionarItem() {
  if (!vpProdutoAtual) {
    alert('Selecione um produto da lista.');
    return gcEl('vpBuscaProduto').focus();
  }
  if (!gcEl('vpQuantidade').reportValidity() || !gcEl('vpPreco').reportValidity()) return;
  vpItensVenda = vpItensComPrevia();
  vpAlterada = true;
  vpCancelarEdicaoItem();
  vpRenderItens();
  gcEl('vpBuscaProduto').focus();
}

function vpRemoverItem(indice) {
  vpItensVenda.splice(indice, 1);
  if (vpItemEditando === indice) vpCancelarEdicaoItem();
  else if (vpItemEditando > indice) vpItemEditando--;
  vpAlterada = true;
  vpRenderItens();
}

function vpMoedaUnitario(valor) {
  return Number(valor).toLocaleString('pt-BR', {style:'currency', currency:'BRL', minimumFractionDigits:2, maximumFractionDigits:2});
}

function vpEconomiaItem(item) {
  return Math.max(0, (item.preco_padrao - item.preco_unitario) * item.quantidade);
}

function vpRenderItens() {
  gcEl('vpItens').innerHTML = vpItensVenda.map((item, i) => `
    <tr>
      <td data-label="Código">${gcHtml(item.codigo)}</td><td>${gcHtml(item.descricao)}</td>
      <td data-label="Unidade">${gcHtml(item.unidade_comercial)}</td><td data-label="Quantidade">${peNum(item.quantidade, 3)}</td>
      <td data-label="Preço padrão">${vpMoedaUnitario(item.preco_padrao)}</td><td data-label="Preço aplicado">${vpMoedaUnitario(item.preco_unitario)}</td>
      <td data-label="Economia">${brl(vpEconomiaItem(item))}</td><td data-label="Total">${brl(gcCalcular([item]).subtotal)}</td>
      <td>
        <button class="iconbtn edit" title="Editar item" aria-label="Editar item" onclick="vpEditarItem(${i})">✎</button>
        <button class="iconbtn del" title="Excluir item" aria-label="Excluir item" onclick="vpRemoverItem(${i})">✕</button>
      </td>
    </tr>`).join('') || '<tr><td class="gc-empty" colspan="9">Adicione os produtos da venda.</td></tr>';
  vpAtualizarTotais();
}

function vpIndicador(id, valor, moeda = false) {
  const el = gcEl(id);
  el.textContent = moeda ? brl(valor) : peNum(valor) + '%';
  el.className = 'valor ' + gcCor(gcCentavos(valor));
}

function vpAtualizarTotais() {
  const itens = vpItensComPrevia();
  const entrega = vpEntregaAtiva() ? peN(gcEl('vpEntrega').value) : 0;
  const totais = gcCalcular(itens, peN(gcEl('vpDesconto').value), entrega);
  gcEl('vpCancelarEdicao').hidden = !vpProdutoAtual && vpItemEditando < 0;
  gcEl('vpPrevia').hidden = itens === vpItensVenda;
  gcEl('vpEconomia').value = brl(itens.reduce((soma, i) => soma + vpEconomiaItem(i), 0));
  gcEl('vpSubtotal').value = brl(totais.subtotal);
  gcEl('vpTotal').value = brl(totais.total);
  vpIndicador('vpMarkup', totais.markup);
  vpIndicador('vpMargemBruta', totais.margem);
  vpIndicador('vpLucroBruto', totais.lucro, true);
  if (vpOriginal?.pagamentos?.length) {
    gcEl('vpStatus').value = gcCentavos(gcResumo(vpOriginal).recebido) === gcCentavos(totais.total)
      ? 'finalizada' : 'pendente';
  }
  return totais;
}

function vpAtualizarAcao() {
  const cotacao = gcEl('vpStatus').value === 'cotacao';
  gcEl('vpSalvar').textContent = vpVendaEditandoId ? 'Salvar alterações' : cotacao ? 'Salvar cotação' : 'Salvar venda';
  gcEl('vpCancelarVendaEdicao').textContent = vpVendaEditandoId ? 'Cancelar edição' : vpDuplicada ? 'Cancelar cópia' : 'Limpar';
}

function vpDefinirStatus(status) {
  const select = gcEl('vpStatus');
  const opcoes = ['cotacao', 'pendente', 'finalizada', 'cancelada'];
  if (status === 'concluida') opcoes.push(status);
  select.replaceChildren(...opcoes.map(s => {
    const opcao = new Option(vpStatusLabel(s) + (s === 'finalizada' ? ' (automática)' : ''), s);
    opcao.disabled = s === 'finalizada';
    return opcao;
  }));
  select.value = status;
  select.disabled = !!vpOriginal?.pagamentos?.length;
  vpAtualizarAcao();
}

function vpLimparVenda() {
  vpOriginal = null;
  vpDuplicada = false;
  vpVendaEditandoId = null;
  vpItensVenda = [];
  gcEl('vpData').value = gcHoje();
  gcEl('vpVencimento').value = '';
  gcEl('vpObs').value = '';
  gcEl('vpDesconto').value = 0;
  gcEl('vpEntrega').value = 0;
  gcEl('vpModalidade').value = 'retirada';
  gcEl('vpTabela').value = 'padrao';
  gcEl('vpFormTitulo').textContent = 'Cadastrar venda';
  gcEl('vpAviso').hidden = true;
  gcEl('vpAviso').textContent = '';
  vpListarClientes('');
  vpPreencherEndereco(null);
  vpDefinirStatus('pendente');
  vpCancelarEdicaoItem();
  vpModalidadeMudou();
  vpRenderItens();
  vpAlterada = false;
}

function vpReiniciarEditor() {
  vpCarga++;
  vpLojaEditor = null;
  vpSalvando = false;
  vpClientes = [];
  vpProdutos = [];
  gcEl('vpEditor').disabled = true;
  gcEl('vpTabela').replaceChildren();
  gcEl('vpSugestoes').replaceChildren();
  vpLimparVenda();
}

async function vpDescartarVenda() {
  if (vpAlterada && !confirm('Descartar as alterações que ainda não foram salvas?')) return;
  vpLimparVenda();
  await gcVoltarDoEditor();
}

async function vpEditarVendaSalva(id, duplicar = false) {
  if (vpSalvando) return;
  if (vpAlterada && vpLojaEditor === lojaAtual && !confirm('Descartar o rascunho em andamento e abrir esta nota?')) return;
  const loja = lojaAtual;
  try {
    const { venda: v, itens } = await vpVendaCompleta(id);
    if (loja !== lojaAtual || v.loja !== loja) return;
    await gcIrEditor();
    if (loja !== lojaAtual || gcEl('vpEditor').disabled) return;
    vpLimparVenda();
    vpOriginal = duplicar ? null : v;
    vpVendaEditandoId = duplicar ? null : id;
    vpDuplicada = duplicar;
    const produtos = new Map(vpProdutos.map(p => [p.id, p]));
    vpItensVenda = itens.map(item => {
      const atual = duplicar ? produtos.get(item.produto_id) : null;
      return {
        ...(duplicar ? {} : { id: item.id }),
        produto_id: item.produto_id, codigo: item.codigo, descricao: item.descricao,
        unidade_comercial: item.unidade_comercial, quantidade: Number(item.quantidade),
        custo_unitario: Number(atual?.custo_unitario ?? item.custo_unitario ?? 0),
        preco_padrao: Number(atual?.preco_padrao ?? item.preco_padrao ?? item.preco_unitario),
        preco_unitario: duplicar ? gcCentavos(item.preco_unitario) / 100 : Number(item.preco_unitario)
      };
    });
    const cliente = vpClientes.find(c => c.id === v.cliente_id);
    const inativo = duplicar && v.cliente_id && !cliente?.ativo;
    vpListarClientes(inativo ? '' : v.cliente_id || '');
    gcEl('vpData').value = duplicar ? gcHoje() : v.data_venda;
    gcEl('vpTabela').value = v.tabela_preco;
    gcEl('vpVencimento').value = duplicar ? '' : v.vencimento || '';
    gcEl('vpObs').value = v.observacoes || '';
    gcEl('vpDesconto').value = v.desconto;
    gcEl('vpEntrega').value = v.taxa_entrega || 0;
    gcEl('vpModalidade').value = v.modalidade || (Number(v.taxa_entrega) > 0 ? 'entrega' : 'retirada');
    // A entrega anterior pode ser diferente do endereço atual do cliente.
    if (vpEntregaAtiva()) vpPreencherEndereco(v.endereco_entrega);
    else vpUsarEnderecoCliente();
    vpDefinirStatus(duplicar && v.status !== 'cotacao' ? 'pendente' : v.status);
    const tipo = v.status === 'cotacao' ? 'cotação' : 'venda';
    gcEl('vpFormTitulo').textContent = (duplicar ? 'Duplicar ' : 'Editar ') + tipo + ' ' + vpNumero(v.numero);
    const aviso = gcEl('vpAviso');
    if (duplicar) {
      aviso.textContent = 'A cópia terá nova numeração e não incluirá pagamentos nem vencimento.' +
        (inativo ? ' Cliente inativo. Escolha outro cliente.' : '');
    } else if (v.pagamentos?.length) {
      aviso.textContent = 'Esta venda já recebeu ' + brl(gcResumo(v).recebido) +
        '. Mudanças de valor recalculam o saldo e o status automaticamente.';
    } else if (v.status === 'concluida') {
      aviso.textContent = 'Nota antiga sem confirmação de recebimento. Mantenha o status original ou confirme como pendente para registrar pagamentos.';
    }
    aviso.hidden = !aviso.textContent;
    vpModalidadeMudou();
    vpRenderItens();
    vpAlterada = duplicar;
    gcEl('viewNovaVenda').scrollIntoView({ block: 'start' });
  } catch (erro) {
    if (loja === lojaAtual) gcErro(erro);
  }
}

function vpDadosVenda(totais) {
  const cliente = vpClienteSelecionado();
  const cliente_id = cliente?.id || null;
  const antigo = vpOriginal && vpOriginal.cliente_id === cliente_id && vpOriginal.cliente_nome;
  const endereco = Object.fromEntries(Object.entries(vpCamposEndereco).map(([campo, id]) => [campo, gcEl(id).value.trim()]));
  return {
    ...(vpOriginal ? { id: vpOriginal.id, atualizado_em: vpOriginal.atualizado_em } : {}),
    data_venda: gcEl('vpData').value, vencimento: gcEl('vpVencimento').value || null,
    cliente_id, cliente_nome: antigo || (cliente ? gcNome(cliente) : null),
    tabela_preco: gcEl('vpTabela').value, status: gcEl('vpStatus').value,
    modalidade: gcEl('vpModalidade').value, endereco_entrega: vpEntregaAtiva() ? endereco : null,
    subtotal: totais.subtotal, desconto: totais.desconto, taxa_entrega: totais.entrega, total: totais.total,
    observacoes: gcEl('vpObs').value.trim() || null
  };
}

async function vpSalvarVenda() {
  const editor = gcEl('vpEditor'), loja = lojaAtual, carga = vpCarga, sessao = gcSessao;
  if (vpSalvando || editor.disabled || vpLojaEditor !== loja) return;
  if (vpProdutoAtual || vpItemEditando >= 0) {
    alert('Confirme ou descarte o item em edição antes de salvar a nota.');
    return gcEl('vpAdicionarBtn').focus();
  }
  if (!vpItensVenda.length) return alert('Adicione ao menos um produto.');
  for (const campo of ['vpData', 'vpVencimento', 'vpEntrega', 'vpDesconto']) {
    if (!gcEl(campo).reportValidity()) return;
  }
  if (!gcEl('vpTabela').value) return alert('Selecione uma tabela de preços.');
  const totais = vpAtualizarTotais();
  if (gcCentavos(peN(gcEl('vpDesconto').value)) > gcCentavos(totais.subtotal)) {
    return alert('O desconto não pode superar o subtotal dos produtos.');
  }
  if (vpOriginal?.pagamentos?.length) {
    const recebido = gcResumo(vpOriginal).recebido;
    if (gcCentavos(totais.total) < gcCentavos(recebido)) {
      return alert('O total não pode ser inferior ao valor já recebido. Confira os pagamentos em Gerenciar Vendas.');
    }
    if (!confirm('Esta venda já recebeu ' + brl(recebido) + '. Salvar com total de ' + brl(totais.total) + ' e recalcular o saldo?')) return;
  }
  const venda = vpDadosVenda(totais);
  const itens = vpItensVenda.map(i => ({ ...i, total: gcCalcular([i]).subtotal }));
  vpSalvando = true;
  editor.disabled = true;
  gcEl('vpSalvar').textContent = 'Salvando…';
  try {
    const salva = await gcSalvarVenda(venda, itens);
    if (loja !== lojaAtual || vpLojaEditor !== loja) return;
    alert((salva.status === 'cotacao' ? 'Cotação ' : 'Venda ') + vpNumero(salva.numero) +
      ' salva. Situação atual — ' + vpStatusLabel(salva.status) + '.');
    vpLimparVenda();
    await gcVoltarDoEditor();
  } catch (erro) {
    if (loja === lojaAtual) gcErro(erro);
  } finally {
    if (loja === vpLojaEditor && sessao === gcSessao) {
      vpSalvando = false;
      if (carga === vpCarga || !gcEl('vpCarregando').textContent) editor.disabled = false;
      vpAtualizarAcao();
    }
  }
}
