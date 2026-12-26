'use strict';

/* Tela do entregador: abre pelo link pessoal e só conversa com a função "entregador-moto". */

const SERVICO = 'https://qgpkswienjhfkbipiwio.supabase.co/functions/v1/entregador-moto';
const SALTO_KM = 500; // acima disso, pede confirmação: costuma ser número digitado errado
const el = id => document.getElementById(id);
const numero = n => Number(n).toLocaleString('pt-BR');
const dataBr = d => d.split('-').reverse().join('/');

let token = '', criarSenha = false, painel = null, foto = null;

function textoSituacao(moto) {
  const falta = moto.falta_km;
  const proxima = `Trocar com ${numero(moto.proxima_troca)} km. A moto está com ${numero(moto.km_atual)} km.`;
  if (moto.situacao === 'sem_troca') return {titulo: 'Sem troca de óleo registrada', detalhe: 'Fale com a loja.'};
  if (moto.situacao === 'vencida') {
    return {titulo: 'O óleo venceu. Tem que trocar!', detalhe: falta < 0 ? `Já passou ${numero(-falta)} km. ${proxima}` : proxima};
  }
  return {titulo: `Faltam ${numero(falta)} km para trocar o óleo`, detalhe: proxima};
}

// Aceita "15.300" e "15300"; qualquer outra coisa é recusada.
function lerKm(texto) {
  const limpo = String(texto).replace(/[.\s]/g, '');
  return /^\d{1,6}$/.test(limpo) ? Number(limpo) : null;
}

const chaveSessao = () => 'ranchao-moto-' + token;
let sessaoMemoria = ''; // usada quando o navegador não deixa guardar
function sessao() {
  try { return localStorage.getItem(chaveSessao()) || sessaoMemoria; } catch (e) { return sessaoMemoria; }
}
function guardarSessao(valor) {
  sessaoMemoria = valor;
  try {
    if (valor) localStorage.setItem(chaveSessao(), valor); else localStorage.removeItem(chaveSessao());
  } catch (e) { /* pede a senha a cada abertura */ }
}

async function pedir(acao, dados = {}) {
  const form = new FormData();
  form.set('acao', acao);
  Object.entries(dados).forEach(([campo, valor]) => form.set(campo, valor));
  let resposta;
  try { resposta = await fetch(SERVICO, {method: 'POST', body: form}); }
  catch (e) { throw new Error('Sem internet. Confira a conexão e tente de novo.'); }
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw Object.assign(new Error(corpo.erro || 'Não foi possível concluir. Tente de novo.'), {status: resposta.status});
  return corpo;
}

function mostrar(tela) {
  document.querySelectorAll('main > section').forEach(s => { s.hidden = s.id !== tela; });
  avisar('', '');
  window.scrollTo(0, 0);
}
function avisar(tipo, texto) {
  ['erro', 'certo'].forEach(t => { el(t).hidden = t !== tipo; el(t).textContent = t === tipo ? texto : ''; });
  if (tipo) window.scrollTo(0, 0);
}
function mensagem(titulo, texto, tentar) {
  mostrar('telaMensagem');
  el('mensagemTitulo').textContent = titulo;
  el('mensagemTexto').textContent = texto;
  el('tentar').hidden = !tentar;
}

function mostrarPainel(dados) {
  painel = dados;
  el('nome').textContent = dados.nome;
  const moto = dados.moto;
  if (!moto) { mensagem('Nenhuma moto cadastrada', 'Peça para a loja cadastrar a sua moto no sistema.', true); return; }
  mostrar('telaPainel');
  el('moto').textContent = '🏍️ ' + moto.modelo + (moto.placa ? ' · ' + moto.placa : '');
  const t = textoSituacao(moto);
  el('situacao').className = 'situacao ' + moto.situacao;
  el('situacaoTitulo').textContent = t.titulo;
  el('situacaoDetalhe').textContent = t.detalhe;
  el('kmInformada').textContent = !moto.data_km ? '' : moto.data_km === dados.hoje
    ? `Hoje você já informou ${numero(moto.km_atual)} km. Se errou, digite de novo.`
    : `A última foi ${numero(moto.km_atual)} km, em ${dataBr(moto.data_km)}.`;
  el('km').value = '';
  el('ultima').textContent = moto.data_troca ? `Última troca de óleo: ${dataBr(moto.data_troca)}, com ${numero(moto.km_troca)} km.` : '';
}

async function abrirSenha() {
  const dados = await pedir('link', {token});
  criarSenha = !dados.tem_senha;
  mostrar('telaSenha');
  el('nome').textContent = dados.nome;
  el('senhaTitulo').textContent = criarSenha ? 'Crie a sua senha' : 'Digite a sua senha';
  el('senhaTexto').textContent = criarSenha ? 'Use pelo menos 6 letras ou números. Você vai usar essa senha se trocar de celular.'
    : 'É a senha que você criou no primeiro acesso.';
  el('repetirArea').hidden = !criarSenha;
  el('repetir').required = criarSenha;
  el('senha').autocomplete = criarSenha ? 'new-password' : 'current-password';
  el('senhaBotao').textContent = criarSenha ? 'Criar senha e entrar' : 'Entrar';
  el('formSenha').reset();
}

async function iniciar() {
  token = location.hash.slice(1);
  if (!token) { mensagem('Abra pelo seu link', 'Use o link que a loja mandou para você.', false); return; }
  mostrar('telaCarregando');
  try {
    if (sessao()) {
      try { mostrarPainel(await pedir('painel', {sessao: sessao()})); return; }
      catch (e) { if (e.status !== 401) throw e; guardarSessao(''); }
    }
    await abrirSenha();
  } catch (e) {
    mensagem(e.status === 404 ? 'Link inválido' : 'Não foi possível abrir', e.message, e.status !== 404);
  }
}

// Trava o botão durante o envio e volta para a senha se o acesso expirou.
async function enviar(form, tarefa) {
  const botao = form.querySelector('[type=submit]'), texto = botao.textContent;
  if (botao.disabled) return;
  avisar('', '');
  botao.disabled = true; botao.textContent = 'Salvando…';
  try { await tarefa(); }
  catch (e) {
    if (e.status === 401) { guardarSessao(''); await abrirSenha().catch(() => {}); }
    avisar('erro', e.message);
  } finally {
    botao.disabled = false;
    if (botao.textContent === 'Salvando…') botao.textContent = texto;
  }
}

function kmConferida(campo) {
  const km = lerKm(el(campo).value);
  if (km === null) throw new Error('Informe a quilometragem só com números, sem a casa depois da vírgula.');
  const atual = painel.moto.km_atual;
  if (atual !== null && km - atual > SALTO_KM
    && !confirm(`São ${numero(km - atual)} km a mais que a última informada (${numero(atual)} km). A quilometragem ${numero(km)} está certa?`)) return null;
  return km;
}

async function reduzirFoto(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.round(img.naturalWidth * escala);
    tela.height = Math.round(img.naturalHeight * escala);
    tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
    const blob = await new Promise(ok => tela.toBlob(ok, 'image/jpeg', .82));
    if (!blob) throw new Error('vazia');
    return blob;
  } catch (e) { throw new Error('A foto não pôde ser lida. Tire outra.'); }
  finally { URL.revokeObjectURL(url); }
}

function limparFoto() {
  foto = null;
  el('foto').value = '';
  if (el('fotoPrevia').src) URL.revokeObjectURL(el('fotoPrevia').src);
  el('fotoPrevia').removeAttribute('src');
  el('fotoPrevia').hidden = true;
  el('fotoTexto').textContent = '📷 Tirar foto do painel';
}

function ligar() {
  el('tentar').addEventListener('click', iniciar);
  window.addEventListener('hashchange', () => { sessaoMemoria = ''; iniciar(); });
  // Reabrir a página no dia seguinte precisa mostrar a situação do dia.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !el('telaPainel').hidden && !el('km').value) {
      pedir('painel', {sessao: sessao()}).then(d => { if (!el('telaPainel').hidden && !el('km').value) mostrarPainel(d); }).catch(() => {});
    }
  });
  el('formSenha').addEventListener('submit', ev => {
    ev.preventDefault();
    enviar(ev.target, async () => {
      const senha = el('senha').value;
      if (criarSenha && senha !== el('repetir').value) throw new Error('As duas senhas estão diferentes.');
      const r = await pedir('entrar', {token, senha});
      guardarSessao(r.sessao);
      mostrarPainel(r.painel);
    });
  });
  el('formKm').addEventListener('submit', ev => {
    ev.preventDefault();
    enviar(ev.target, async () => {
      const km = kmConferida('km');
      if (km === null) return;
      mostrarPainel(await pedir('km', {sessao: sessao(), km}));
      avisar('certo', 'Quilometragem salva.');
    });
  });
  el('abrirTroca').addEventListener('click', () => {
    mostrar('telaTroca');
    limparFoto();
    el('trocaData').value = painel.hoje;
    el('trocaData').max = painel.hoje;
    el('trocaKm').value = lerKm(el('km').value) ?? '';
  });
  el('voltar').addEventListener('click', () => mostrarPainel(painel));
  el('foto').addEventListener('change', async () => {
    const arquivo = el('foto').files[0];
    if (!arquivo) return;
    limparFoto();
    el('fotoTexto').textContent = 'Preparando a foto…';
    try {
      foto = await reduzirFoto(arquivo);
      el('fotoPrevia').src = URL.createObjectURL(foto);
      el('fotoPrevia').hidden = false;
      el('fotoTexto').textContent = 'Toque para tirar outra';
      avisar('', '');
    } catch (e) { limparFoto(); avisar('erro', e.message); }
  });
  el('formTroca').addEventListener('submit', ev => {
    ev.preventDefault();
    enviar(ev.target, async () => {
      if (!foto) throw new Error('Tire a foto do painel da moto.');
      const km = kmConferida('trocaKm');
      if (km === null) return;
      mostrarPainel(await pedir('troca', {sessao: sessao(), km, data: el('trocaData').value, foto}));
      limparFoto();
      avisar('certo', 'Troca de óleo registrada.');
    });
  });
  iniciar();
}

if (typeof document !== 'undefined') ligar();
