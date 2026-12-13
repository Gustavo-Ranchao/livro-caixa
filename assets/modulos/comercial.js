'use strict';

// Regras compartilhadas pelo editor, extratos e relatórios. Os recebimentos
// pertencem à nota comercial e não geram lançamentos nos demais módulos.
const gcViews = ['novaVenda', 'gerenciarVendas', 'clientesVendas', 'precosVendas'];
const gcEl = id => document.getElementById(id);
const gcHtml = valor => String(valor ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const gcLoja = loja => loja === 'loja2' ? 'Loja 02 · Inimutaba' : 'Loja 01 · Curvelo';
const gcNome = c => c?.nome?.trim() || c?.nome_fantasia?.trim()
  || (c?.id ? 'Cliente ' + c.id.slice(0, 8) : 'Consumidor não identificado');
const vpStatusLabel = s => ({
  cotacao: 'Cotação', pendente: 'Pendente', finalizada: 'Finalizada',
  cancelada: 'Cancelada', concluida: 'Concluída (legado)'
})[s] || 'Não informado';
const gcCor = n => n > 0 ? 'gc-pos' : n < 0 ? 'gc-neg' : 'gc-zero';
const gcDataLocal = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const gcHoje = () => gcDataLocal.format(new Date());

function gcErro(erro) {
  if (erro?.name === 'AbortError') return;
  const texto = ['42P01','PGRST202','PGRST205','42703'].includes(erro?.code)
    ? 'Confira se a migração de gestão comercial foi aplicada no Supabase.'
    : erro?.code === '23505' ? 'Já existe um registro com esses dados.'
    : erro?.message || String(erro);
  alert('Não foi possível concluir a operação. ' + texto);
}

// A escala do banco é de três casas para quantidade e quatro para preço e custo.
// Arredonde cada linha em centavos antes de somar, como na gravação em SQL.
function gcCentavos(valor) {
  const v = Number(valor) || 0;
  return Math.sign(v) * Math.round((Math.abs(v) + Number.EPSILON * Math.abs(v)) * 100);
}

function gcRentabilidade(liquido, custo) {
  const lucro = Math.round((liquido - custo) * 1e7) / 1e7;
  return {
    liquido, custo, lucro,
    markup: custo ? lucro / custo * 100 : 0,
    margem: liquido ? lucro / liquido * 100 : 0
  };
}

function gcCalcular(itens, desconto = 0, entrega = 0) {
  let subtotal = 0, custo = 0;
  for (const i of itens) {
    const q = Math.round(Number(i.quantidade || 0) * 1000);
    subtotal += Math.round(q * Math.round(Number(i.preco_unitario || 0) * 10000) / 1e5);
    custo += q * Math.round(Number(i.custo_unitario || 0) * 10000);
  }
  const desc = Math.max(0, Math.min(gcCentavos(desconto), subtotal));
  const taxa = Math.max(0, gcCentavos(entrega));
  return {
    subtotal: subtotal / 100, desconto: desc / 100, entrega: taxa / 100,
    total: (subtotal - desc + taxa) / 100,
    ...gcRentabilidade((subtotal - desc) / 100, custo / 1e7)
  };
}

function gcResumo(v) {
  const comercial = v.status === 'pendente' || v.status === 'finalizada';
  const legado = v.status === 'concluida';
  const total = gcCentavos(v.total);
  const recebido = (v.pagamentos || []).reduce((s, p) => s + gcCentavos(p.valor), 0);
  const saldo = legado ? null : comercial ? (total - recebido) / 100 : 0;
  const vencimento = !(saldo > 0) ? '' : !v.vencimento ? 'sem_data'
    : v.vencimento < gcHoje() ? 'vencido' : 'a_vencer';
  const subtotal = gcCentavos(v.subtotal);
  const liquido = (subtotal - gcCentavos(v.desconto)) / 100;
  return {
    comercial, legado, recebido: recebido / 100, saldo, vencimento,
    subtotal: subtotal / 100, total: total / 100,
    ...gcRentabilidade(liquido, gcCalcular(v.itens || []).custo)
  };
}

function gcTotais(vendas) {
  const t = { quantidade: 0, total: 0, recebido: 0, saldo: 0, ultima: null,
    pendentes: 0, cotacoes: 0, valorCotacoes: 0, legadas: 0 };
  let liquido = 0, custo = 0;
  for (const v of vendas) {
    if (v.status === 'cotacao') {
      t.cotacoes++;
      t.valorCotacoes += gcCentavos(v.total);
    }
    if (v.status === 'concluida') t.legadas++;
    if (v.status !== 'pendente' && v.status !== 'finalizada') continue;
    const r = gcResumo(v);
    t.quantidade++;
    t.total += gcCentavos(r.total);
    t.recebido += gcCentavos(r.recebido);
    t.saldo += gcCentavos(r.saldo);
    liquido += gcCentavos(r.liquido);
    custo += Math.round(r.custo * 1e7);
    if (v.status === 'pendente') t.pendentes++;
    if (!t.ultima || v.data_venda > t.ultima) t.ultima = v.data_venda;
  }
  for (const chave of ['total','recebido','saldo','valorCotacoes']) t[chave] /= 100;
  return { ...t, ticket: t.quantidade ? t.total / t.quantidade : 0,
    ...gcRentabilidade(liquido / 100, custo / 1e7) };
}

let gcSessao = 0, gcRetorno = null;
function gcConferirLoja(loja, sessao) {
  if (loja !== lojaAtual || sessao !== gcSessao)
    throw new DOMException('A loja ou a sessão mudou.', 'AbortError');
  if (!['loja1','loja2'].includes(loja)) throw new Error('Selecione a loja 01 ou 02.');
}

async function gcPaginar(consulta, loja, sessao) {
  const linhas = [], tamanho = 500;
  for (let inicio = 0; ; inicio += tamanho) {
    gcConferirLoja(loja, sessao);
    const { data, error } = await consulta().order('id').range(inicio, inicio + tamanho - 1);
    gcConferirLoja(loja, sessao);
    if (error) throw error;
    linhas.push(...data);
    if (data.length < tamanho) return linhas;
  }
}

function gcListar(tabela, colunas = '*', configurar = q => q, loja = lojaAtual) {
  return gcPaginar(() => configurar(sb.from(tabela).select(colunas).eq('loja', loja)), loja, gcSessao);
}

// A mesma consulta retorna nota, itens e pagamentos, inclusive sob edição
// simultânea. A próxima página começa antes do último número já recebido.
async function gcVendas(clienteId = null, id = null) {
  const loja = lojaAtual, sessao = gcSessao, vendas = [];
  let antesDe = null;
  do {
    gcConferirLoja(loja, sessao);
    const { data, error } = await sb.rpc('gc_consultar_vendas', {
      p_loja: loja, p_cliente_id: clienteId, p_venda_id: id, p_antes_de: antesDe
    });
    gcConferirLoja(loja, sessao);
    if (error) throw error;
    for (const { nota } of data) {
      if (nota.loja !== loja || (clienteId && nota.cliente_id !== clienteId) ||
          (id && nota.id !== id) || (antesDe !== null && nota.numero >= antesDe))
        throw new Error('A consulta retornou notas inconsistentes. Atualize a lista.');
      vendas.push(nota);
      antesDe = nota.numero;
    }
    if (id || data.length < 100) return vendas;
  } while (antesDe !== null);
  return vendas;
}

async function vpVendaCompleta(id) {
  if (!id) throw new Error('Selecione uma venda.');
  const [venda] = await gcVendas(null, id);
  if (!venda) throw new Error('A venda não está disponível nesta loja. Atualize a lista.');
  return { venda, itens: venda.itens };
}

async function gcGravar(funcao, v, parametros = {}) {
  const loja = lojaAtual, sessao = gcSessao;
  gcConferirLoja(v.loja || loja, sessao);
  const versao = funcao === 'gc_salvar_venda' ? {} :
    { p_venda_id: v.id, p_atualizado_em: v.atualizado_em };
  const { data, error } = await sb.rpc(funcao, { p_loja: loja, ...versao, ...parametros });
  gcConferirLoja(loja, sessao);
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}
function gcSalvarVenda(v, itens) {
  const { pagamentos, itens: anteriores, ...venda } = v;
  return gcGravar('gc_salvar_venda', v, { p_venda: venda, p_itens: itens });
}
const gcPagamento = (v, p, excluir = false) =>
  gcGravar('gc_pagamento', v, { p_pagamento: p, p_excluir: excluir });
const gcStatus = (v, status) => gcGravar('gc_status', v, { p_status: status });
const gcExcluir = v => gcGravar('gc_excluir_venda', v);

function gcModal(titulo, html, { largo = false, aoFechar } = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'gc-modal' + (largo ? ' gc-largo' : '');
  dialog.setAttribute('aria-label', titulo);
  dialog.innerHTML = '<header class="gc-modal-topo"><h2>' + gcHtml(titulo)
    + '</h2><button type="button" aria-label="Fechar" class="gc-fechar">×</button></header>'
    + '<div class="gc-modal-corpo">' + html + '</div>';
  dialog.querySelector('.gc-fechar').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    dialog.remove();
    aoFechar?.();
  }, { once: true });
  document.body.appendChild(dialog);
  dialog.showModal();
  return dialog;
}

async function gcAbrirView(view) {
  await ({ novaVenda: abrirNovaVenda, gerenciarVendas: abrirGerenciarVendas,
    clientesVendas: () => abrirClientesVendas({ restaurar: gcRetorno === 'clientesVendas' }), precosVendas: abrirPrecosVendas })[view]();
}
async function gcIrEditor() {
  if (['gerenciarVendas','clientesVendas'].includes(viewAtual)) gcRetorno = viewAtual;
  await mudarViewPrincipal('novaVenda');
}
async function gcVoltarDoEditor() {
  const anterior = gcRetorno;
  try {
    if (anterior && viewAtual === 'novaVenda') await mudarViewPrincipal(anterior);
  } finally { gcRetorno = null; }
}
function gcLimparContexto() {
  gcSessao++;
  gcRetorno = null;
  document.querySelectorAll('dialog.gc-modal').forEach(d => d.close());
  for (const id of ['viewGerenciarVendas','viewClientesVendas','viewPrecosVendas'])
    gcEl(id).replaceChildren();
  gcpCatalogo = undefined;
  vpReiniciarEditor();
}
