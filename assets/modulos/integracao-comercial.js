'use strict';

// O pacote de atualização preserva o renderer.js de cada instalação e sua
// configuração de conexão. A ramificação atual já registra as telas nativamente.
(() => {
  if (VIEWS.includes('gerenciarVendas')) return;
  VIEWS.push('gerenciarVendas', 'clientesVendas', 'precosVendas');
  Object.assign(VIEW_IDS, {
    gerenciarVendas: 'viewGerenciarVendas', clientesVendas: 'viewClientesVendas',
    precosVendas: 'viewPrecosVendas'
  });
  Object.assign(TITULOS_JANELAS, {
    tabelaPrecos: 'Comparar Preços entre Lojas', gerenciarVendas: 'Gerenciar Vendas',
    clientesVendas: 'Clientes', precosVendas: 'Tabelas de Preços'
  });
  Object.assign(CATEGORIA_POR_VIEW, {
    tabelaPrecos: 'comprasEstoque', gerenciarVendas: 'vendas',
    clientesVendas: 'vendas', precosVendas: 'vendas'
  });
  // A ordem de restauração respeita as referências entre tabelas e notas.
  BACKUP_TABELAS.splice(BACKUP_TABELAS.indexOf('clientes_vendas'), 0, 'tabelas_vendas', 'precos_vendas');
  BACKUP_TABELAS.splice(BACKUP_TABELAS.indexOf('vendas_produtos_itens') + 1, 0, 'pagamentos_vendas');
  Object.assign(HISTORICO_TABELAS_NOMES, {
    tabelas_vendas: 'Tabelas comerciais', precos_vendas: 'Preços comerciais',
    pagamentos_vendas: 'Recebimentos comerciais'
  });

  const navegar = mudarViewPrincipal, selecionarLoja = trocarLoja, sessao = aplicarSessao;
  const atualizarLoja = loja => {
    const nome = gcEl('nomeLojaSelecionada');
    if (nome) nome.textContent = gcLoja(loja);
  };
  // O renderer antigo já chama abrirNovaVenda nas duas rotas.
  const telaAdicional = view => view !== 'novaVenda' && gcViews.includes(view);
  mudarViewPrincipal = async function (view) {
    await navegar(view);
    if (viewAtual !== view) return;
    atualizarLoja(lojaAtual);
    if (EH_JANELA_MODULO && gcViews.includes(view)) {
      document.title = TITULOS_JANELAS[view] + ' — Ranchão Bebidas';
    }
    if (telaAdicional(view)) await gcAbrirView(view).catch(gcErro);
  };
  trocarLoja = function (loja) {
    if (loja === lojaAtual && viewAtual === 'novaVenda') {
      const codigo = gcEl('codigoLojaModulo');
      if (codigo) codigo.value = loja === 'loja2' ? '02' : '01';
      atualizarLoja(loja);
      return;
    }
    if (loja !== lojaAtual) gcLimparContexto();
    selecionarLoja(loja);
    atualizarLoja(loja);
    if (telaAdicional(viewAtual)) gcAbrirView(viewAtual).catch(gcErro);
  };
  aplicarSessao = function (session, opts) {
    if (!session) gcLimparContexto();
    return sessao(session, opts);
  };
  // A sessão do Electron pode ter sido restaurada antes do registro das telas.
  if (EH_JANELA_MODULO && !moduloInicialDaJanelaAberto && gcEl('app').classList.contains('on')) {
    abrirModuloInicialDaJanela().catch(gcErro);
  }
})();
