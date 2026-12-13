'use strict';

// Apenas o modelo da nota pode chegar à impressão e aos arquivos do cliente.
// O relatório gerencial tem outro modelo, outras colunas e outro nome de arquivo.
const gcDocumentos = (() => {
  const azul = [30, 53, 91];
  const juntar = (...valores) => valores.filter(v => v != null && String(v).trim()).join(' • ');
  const loja = () => gcLoja(lojaAtual);
  const data = valor => valor ? fmtData(String(valor).slice(0, 10)) : '—';
  const formatos = {
    moeda: '"R$" #,##0.00;[Red]-"R$" #,##0.00',
    unitario: '"R$" #,##0.00##',
    lucro: '[Color10]"R$" #,##0.00;[Red]-"R$" #,##0.00;[Color16]"R$" 0.00',
    percentual: '[Color10]0.00%;[Red]-0.00%;[Color16]0.00%',
    quantidade: '#,##0.000'
  };

  class Numero {
    constructor(valor, tipo) {
      this.valor = Number(valor);
      this.tipo = tipo;
    }
    toString() {
      if (this.tipo === 'moeda' || this.tipo === 'lucro') return brl(this.valor);
      if (this.tipo === 'unitario') return 'R$ ' + this.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
      if (this.tipo === 'percentual') return peNum(this.valor * 100) + '%';
      return peNum(this.valor, 3);
    }
  }
  const moeda = n => new Numero(n, 'moeda');
  const lucro = n => new Numero(n, 'lucro');
  const unitario = n => new Numero(n, 'unitario');
  const percentual = n => new Numero(n / 100, 'percentual');
  const texto = linhas => linhas.map(linha => linha.map(c => String(c ?? '')));

  function conferirLoja(registro) {
    if (registro.loja !== lojaAtual) throw new Error('A loja mudou. Reabra os dados antes de exportar.');
  }

  function endereco(e) {
    return [e.rua, e.numero, e.complemento, e.bairro, e.cidade, e.cep && 'CEP ' + e.cep]
      .filter(Boolean).join(', ');
  }

  function informacoesEntrega(v) {
    const entrega = v.modalidade === 'entrega' || (!v.modalidade && Number(v.taxa_entrega) > 0);
    if (!entrega) return [['Modalidade', v.modalidade === 'retirada' ? 'Retirada na loja' : 'Não informada']];
    const e = v.endereco_entrega || {};
    const linhas = [['Entrega', endereco(e) || 'Endereço não informado']];
    if (e.referencia) linhas.push(['Referência', String(e.referencia)]);
    if (e.observacoes) linhas.push(['Instruções de entrega', String(e.observacoes)]);
    return linhas;
  }

  async function nota(id) {
    const unidade = lojaAtual, sessao = gcSessao;
    const { venda: v, itens } = await vpVendaCompleta(id);
    const cfg = await carregarDadosEmpresa(unidade) || {};
    gcConferirLoja(unidade, sessao);
    conferirLoja(v);
    const cotacao = v.status === 'cotacao';
    const numero = vpNumero(v.numero);
    const titulo = cotacao ? 'Cotação' : 'Nota de Venda';
    const dados = [
      ['Empresa', juntar(cfg.empresa_nome_fantasia || 'Ranchão Bebidas', cfg.empresa_cnpj, cfg.empresa_whatsapp || cfg.empresa_telefone, cfg.empresa_endereco)],
      ['Cliente', v.cliente_nome || 'Consumidor não identificado'],
      ['Situação', juntar(vpStatusLabel(v.status), v.status === 'concluida' ? 'Pagamento a confirmar' : '')],
      ...informacoesEntrega(v)
    ];
    let economia = 0;
    const produtos = itens.map(i => {
      const padrao = Number(i.preco_padrao ?? i.preco_unitario);
      const desconto = Math.max(0, (padrao - Number(i.preco_unitario)) * Number(i.quantidade));
      economia += desconto;
      return [i.codigo, i.descricao, i.unidade_comercial, new Numero(i.quantidade, 'quantidade'),
        unitario(padrao), unitario(i.preco_unitario), moeda(desconto), moeda(i.total)];
    });
    const totais = [
      ['Subtotal dos produtos', moeda(v.subtotal)],
      ['Desconto geral', moeda(v.desconto)],
      ['Taxa de entrega', moeda(v.taxa_entrega || 0)]
    ];
    if (economia > 0) totais.push(['Economia nos produtos', moeda(economia)]);
    totais.push(['Total', moeda(v.total)]);
    if (v.status === 'pendente' || v.status === 'finalizada') {
      const resumo = gcResumo(v);
      totais.push(['Recebido', moeda(resumo.recebido)], ['Saldo a receber', moeda(resumo.saldo)]);
      if (resumo.saldo > 0 && v.vencimento) totais.push(['Vencimento', data(v.vencimento)]);
    }
    return {
      titulo, numero, data: data(v.data_venda), dados, produtos, totais,
      colunas: ['Código', 'Produto', 'Un.', 'Qtd.', 'Padrão', 'Aplicado', 'Economia', 'Total'],
      observacoes: v.observacoes || '',
      nome: (cotacao ? 'cotacao-' : 'nota-de-venda-') + numero
    };
  }

  function relatorio(vendas, cliente, filtros) {
    if (cliente) conferirLoja(cliente);
    vendas.forEach(v => {
      conferirLoja(v);
      if (cliente && v.cliente_id !== cliente.id) throw new Error('O histórico contém vendas de outro cliente.');
    });
    const t = gcTotais(vendas);
    const resumo = [
      ['Total em compras', moeda(t.total), 'Recebido', moeda(t.recebido), 'Saldo a receber', moeda(t.saldo)],
      ['Lucro bruto', lucro(t.lucro), 'Markup', percentual(t.markup), 'Margem bruta', percentual(t.margem)],
      ['Vendas', t.quantidade, 'Ticket médio', moeda(t.ticket), 'Última compra', data(t.ultima)],
      ['Pagamentos pendentes', t.pendentes, 'Cotações em aberto', t.cotacoes, 'Valor das cotações', moeda(t.valorCotacoes)]
    ];
    const dados = [['Filtros', String(filtros || 'Todos os registros')]];
    if (cliente) {
      dados.push(
        ['Cliente', juntar(gcNome(cliente), cliente.nome && cliente.nome_fantasia, cliente.documento)],
        ['Contato', juntar(cliente.telefone, cliente.email) || '—'],
        ['Endereço', endereco(cliente) || '—'],
        ['Cadastro', juntar(data(cliente.criado_em), cliente.ativo ? 'Ativo' : 'Inativo', 'Tabela ' + vpTabelaLabel(cliente.tabela_preco))]
      );
      if (cliente.observacoes) dados.push(['Observações', cliente.observacoes]);
    }
    const colunas = ['Número', 'Data', 'Cliente', 'Tabela', 'Situação', 'Vencimento',
      'Total', 'Recebido', 'Saldo', 'Produtos líquidos', 'Custo', 'Lucro bruto', 'Markup', 'Margem bruta'];
    const linhas = vendas.map(v => {
      const r = gcResumo(v);
      return [vpNumero(v.numero), data(v.data_venda), v.cliente_nome || 'Consumidor não identificado',
        vpTabelaLabel(v.tabela_preco), vpStatusLabel(v.status), data(v.vencimento), moeda(v.total),
        r.comercial ? moeda(r.recebido) : '—', r.comercial ? moeda(r.saldo) : '—',
        moeda(r.liquido), moeda(r.custo), lucro(r.lucro), percentual(r.markup), percentual(r.margem)];
    });
    const pagamentos = vendas.flatMap(v => (v.pagamentos || []).map(p =>
      [vpNumero(v.numero), data(p.data), moeda(p.valor), p.forma, p.observacao || '']));
    const criterio = 'O resumo inclui vendas pendentes e finalizadas. A rentabilidade exclui a taxa de entrega.' +
      (t.legadas ? ' Vendas antigas concluídas sem confirmação de pagamento ficam fora do resumo.' : '');
    return {
      titulo: cliente ? 'Histórico do cliente' : 'Relatório de vendas',
      nome: 'interno-' + (cliente ? 'cliente-' + cliente.id.slice(0, 8) : 'vendas') + '-' + lojaAtual + '-' + gcHoje(),
      dados, colunas, linhas, pagamentos, resumo, criterio,
      colunasPagamentos: ['Número', 'Data', 'Valor', 'Forma de pagamento', 'Observação']
    };
  }

  function criarPdf(paisagem = false) {
    if (!window.jspdf?.jsPDF) throw new Error('O módulo de PDF não foi carregado.');
    const doc = new window.jspdf.jsPDF({ orientation: paisagem ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    const largura = doc.internal.pageSize.getWidth();
    const altura = doc.internal.pageSize.getHeight();
    const margem = { top: 33, bottom: 17, left: 12, right: 12 };
    function tabela(linhas, opcoes = {}) {
      doc.autoTable({
        margin: margem, startY: doc.lastAutoTable ? doc.lastAutoTable.finalY + 5 : margem.top,
        body: texto(linhas), rowPageBreak: 'avoid', theme: 'striped',
        styles: { fontSize: paisagem ? 7.4 : 8.5, cellPadding: paisagem ? 1.7 : 2.1, valign: 'middle' },
        headStyles: { fillColor: azul }, alternateRowStyles: { fillColor: [243, 246, 250] },
        didParseCell: ({ row, column, cell, section }) => {
          if (section !== 'body') return;
          const valor = linhas[row.index][column.index];
          if (valor instanceof Numero && (valor.tipo === 'lucro' || valor.tipo === 'percentual')) {
            cell.styles.textColor = valor.valor > 0 ? [23, 115, 59] : valor.valor < 0 ? [180, 35, 58] : [91, 103, 116];
          }
        },
        ...opcoes
      });
    }
    function finalizar(titulo, detalhe, referencia) {
      doc.setProperties({ title: titulo + ' — ' + detalhe, author: 'Ranchão Bebidas' });
      const paginas = doc.getNumberOfPages();
      for (let i = 1; i <= paginas; i++) {
        doc.setPage(i);
        doc.setFillColor(...azul).rect(0, 0, largura, 26, 'F');
        doc.setFont('helvetica', 'bold').setTextColor(255).setFontSize(15);
        doc.text('Ranchão Bebidas', 12, 11);
        doc.text(titulo, largura - 12, 11, { align: 'right' });
        doc.setFont('helvetica', 'normal').setFontSize(9);
        doc.text(loja(), 12, 19);
        doc.text(detalhe, largura - 12, 19, { align: 'right' });
        doc.setDrawColor(206, 217, 230).line(12, altura - 13, largura - 12, altura - 13);
        doc.setTextColor(63, 82, 112).setFontSize(8);
        doc.text(referencia, 12, altura - 8);
        doc.text('Página ' + i + ' de ' + paginas, largura - 12, altura - 8, { align: 'right' });
      }
      return doc;
    }
    return { tabela, finalizar };
  }

  const rotulo = { fontStyle: 'bold', textColor: azul, cellWidth: 38 };
  const direita = { halign: 'right' };

  async function pdfNota(id) {
    const n = await nota(id);
    const { tabela, finalizar } = criarPdf();
    tabela(n.dados, { columnStyles: { 0: rotulo } });
    tabela(n.produtos, {
      head: [n.colunas],
      columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: 48 }, 2: { cellWidth: 11 },
        3: direita, 4: direita, 5: direita, 6: direita, 7: direita }
    });
    tabela(n.totais, {
      pageBreak: 'avoid', margin: { top: 33, bottom: 17, left: 104, right: 12 },
      columnStyles: { 0: { ...rotulo, cellWidth: 51 }, 1: direita },
      didParseCell: ({ row, cell }) => {
        if (row.raw[0] === 'Total') Object.assign(cell.styles, { fontStyle: 'bold', fillColor: azul, textColor: 255, fontSize: 11 });
      }
    });
    if (n.observacoes) tabela([['Observações', n.observacoes]], { columnStyles: { 0: rotulo } });
    const doc = finalizar(n.titulo, juntar(n.numero, n.data), n.titulo + ' ' + n.numero);
    return { doc, nome: n.nome + '.pdf' };
  }

  function pdfRelatorio(r) {
    const { tabela, finalizar } = criarPdf(true);
    tabela(r.dados, { columnStyles: { 0: rotulo } });
    tabela(r.resumo, {
      pageBreak: 'avoid', columnStyles: { 0: rotulo, 1: direita, 2: rotulo, 3: direita, 4: rotulo, 5: direita }
    });
    tabela([[r.criterio]], { theme: 'plain' });
    if (r.linhas.length) {
      tabela(r.linhas, {
        head: [r.colunas], styles: { fontSize: 7, cellPadding: 1.3, valign: 'middle' },
        columnStyles: { 2: { cellWidth: 32 }, 3: { cellWidth: 20 }, 4: { cellWidth: 20 },
          6: direita, 7: direita, 8: direita, 9: direita, 10: direita, 11: direita, 12: direita, 13: direita }
      });
    } else {
      tabela([['Nenhum registro para os filtros selecionados.']]);
    }
    if (r.pagamentos.length) {
      tabela(r.pagamentos, { head: [r.colunasPagamentos], columnStyles: { 2: direita, 4: { cellWidth: 105 } } });
    }
    finalizar(r.titulo, juntar('Uso interno', data(gcHoje())), 'Relatório gerencial de uso interno').save(r.nome + '.pdf');
  }

  function excel(arquivo, abas) {
    if (!window.XLSX) throw new Error('O módulo de Excel não foi carregado.');
    const wb = XLSX.utils.book_new();
    for (const { nome, linhas, larguras, filtro } of abas) {
      // Dados de texto entram sempre como strings, nunca fórmulas ou objetos de célula.
      const valores = linhas.map(linha => linha.map(c =>
        c instanceof Numero ? c.valor : typeof c === 'number' ? c : String(c ?? '')));
      const ws = XLSX.utils.aoa_to_sheet(valores);
      ws['!cols'] = larguras.map(wch => ({ wch }));
      linhas.forEach((linha, r) => linha.forEach((valor, c) => {
        if (valor instanceof Numero) ws[XLSX.utils.encode_cell({ r, c })].z = formatos[valor.tipo];
      }));
      if (filtro && linhas.length > 1) ws['!autofilter'] = { ref: ws['!ref'] };
      XLSX.utils.book_append_sheet(wb, ws, nome);
    }
    XLSX.writeFile(wb, arquivo + '.xlsx');
  }

  async function excelNota(id) {
    const n = await nota(id);
    const linhas = [[n.titulo, n.numero], ['Loja', loja()], ['Data', n.data], ...n.dados, [],
      n.colunas, ...n.produtos, [], ...n.totais.map(([chave, valor]) => ['', '', '', '', '', '', chave, valor])];
    if (n.observacoes) linhas.push([], ['Observações', n.observacoes]);
    excel(n.nome, [{ nome: n.titulo, linhas, larguras: [24, 52, 12, 14, 18, 18, 28, 18] }]);
  }

  function excelRelatorio(r) {
    excel(r.nome, [
      { nome: 'Resumo', linhas: [[r.titulo, 'Uso interno'], ['Loja', loja()], ['Emissão', data(gcHoje())],
        ...r.dados, [], ...r.resumo, [], [r.criterio]], larguras: [28, 53, 26, 20, 26, 20] },
      { nome: 'Vendas e cotações', linhas: [r.colunas, ...r.linhas], filtro: true,
        larguras: [16, 16, 40, 22, 22, 16, 16, 16, 16, 22, 16, 16, 14, 16] },
      { nome: 'Recebimentos comerciais', linhas: [r.colunasPagamentos, ...r.pagamentos], filtro: true,
        larguras: [18, 16, 18, 28, 60] }
    ]);
  }

  function exportarRelatorio(vendas, formato, { cliente = null, filtros = '' } = {}) {
    const r = relatorio(vendas, cliente, filtros);
    if (formato === 'pdf') return pdfRelatorio(r);
    if (formato === 'xlsx') return excelRelatorio(r);
    throw new Error('Formato de relatório inválido.');
  }

  // A impressão usa exclusivamente páginas da nota, nunca a tela gerencial.
  async function imprimirWeb(paginas, nome) {
    const quadro = document.createElement('iframe');
    quadro.title = nome;
    quadro.setAttribute('aria-hidden', 'true');
    quadro.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0';
    document.body.appendChild(quadro);
    try {
      const doc = quadro.contentDocument;
      doc.title = nome;
      const css = doc.createElement('style');
      css.textContent = '@page{size:A4;margin:0}html,body{margin:0;padding:0}img{display:block;width:209mm;height:296mm;object-fit:contain;break-after:page}img:last-child{break-after:auto}';
      doc.head.appendChild(css);
      await Promise.all(paginas.map(src => {
        const img = doc.createElement('img');
        img.src = src;
        doc.body.appendChild(img);
        return img.decode();
      }));
      const janela = quadro.contentWindow;
      if (!janela?.print) throw new Error('Impressão indisponível neste navegador.');
      const limpar = () => quadro.remove();
      janela.addEventListener('afterprint', limpar, { once: true });
      janela.print();
      // Safari e alguns navegadores móveis não emitem afterprint.
      if (quadro.isConnected) setTimeout(limpar, 120000);
    } catch (e) {
      quadro.remove();
      throw e;
    }
  }

  let imprimindo = false;
  async function imprimir(id) {
    if (imprimindo) return;
    imprimindo = true;
    let pdf;
    const unidade = lojaAtual, sessao = gcSessao;
    try {
      const { doc, nome } = await pdfNota(id);
      const lib = await lcCarregarPdfJsSeguro();
      pdf = await lib.getDocument({ data: new Uint8Array(doc.output('arraybuffer')), isEvalSupported: false, enableXfa: false }).promise;
      if (pdf.numPages > 50) throw new Error('Documento muito longo para impressão direta. Utilize o PDF.');
      const paginas = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const pagina = await pdf.getPage(i);
        const viewport = pagina.getViewport({ scale: 2.5 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await pagina.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        paginas.push(canvas.toDataURL('image/png'));
        canvas.width = canvas.height = 0;
        pagina.cleanup();
      }
      gcConferirLoja(unidade, sessao);
      if (window.ranchaoDesktop?.imprimirVenda) {
        const resultado = await window.ranchaoDesktop.imprimirVenda(paginas);
        if (!resultado?.ok && !resultado?.cancelado) throw new Error(resultado?.erro || 'Não foi possível imprimir.');
      } else {
        await imprimirWeb(paginas, nome);
      }
    } finally {
      try { await pdf?.destroy(); } finally { imprimindo = false; }
    }
  }

  return { pdfNota, excelNota, exportarRelatorio, imprimir };
})();

async function vpCriarPdfVenda(id) {
  return gcDocumentos.pdfNota(id);
}
async function vpExportarPdf(id) {
  try {
    const { doc, nome } = await vpCriarPdfVenda(id);
    doc.save(nome);
  } catch (e) { gcErro(e); }
}
async function vpExportarExcel(id) {
  try { await gcDocumentos.excelNota(id); } catch (e) { gcErro(e); }
}
async function vpImprimirVenda(id) {
  try { await gcDocumentos.imprimir(id); } catch (e) { gcErro(e); }
}
function gcRelatorio(vendas, formato, opcoes) {
  try { return gcDocumentos.exportarRelatorio(vendas, formato, opcoes); } catch (e) { gcErro(e); }
}
