/* global PKH_CATEGORIAS, pkhCarregarConfig, pkhSalvarConfig */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  $('versao').textContent = `v${chrome.runtime.getManifest().version}`;

  let config = await pkhCarregarConfig();

  // categorias de replay
  const host = $('categorias');
  for (const [chave, info] of Object.entries(PKH_CATEGORIAS)) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" data-cat="${chave}"> ${info.nome}`;
    host.appendChild(l);
  }

  function pintar() {
    $('painel').checked = config.painel;
    $('replays').checked = config.replays.ativo;
    $('avisar').checked = config.replays.avisar;
    $('limite').value = config.replays.limite;
    $('subReplays').classList.toggle('desligado', !config.replays.ativo);
    for (const cb of host.querySelectorAll('input[data-cat]')) cb.checked = config.replays.categorias[cb.dataset.cat] !== false;
  }

  let avisoTimer = null;
  async function salvar() {
    await pkhSalvarConfig(config);
    $('salvo').textContent = 'Salvo ✓';
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => { $('salvo').textContent = ''; }, 1200);
  }

  $('painel').addEventListener('change', (e) => { config.painel = e.target.checked; salvar(); });
  $('replays').addEventListener('change', (e) => { config.replays.ativo = e.target.checked; pintar(); salvar(); });
  $('avisar').addEventListener('change', (e) => { config.replays.avisar = e.target.checked; salvar(); });
  $('limite').addEventListener('change', (e) => {
    const v = Math.max(10, Math.min(5000, Math.round(Number(e.target.value) || 300)));
    config.replays.limite = v;
    e.target.value = v;
    salvar();
  });
  host.addEventListener('change', (e) => {
    const cat = e.target.dataset?.cat;
    if (!cat) return;
    config.replays.categorias[cat] = e.target.checked;
    salvar();
  });

  $('abrirSim').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('simulador.html') });
    window.close();
  });
  $('abrirPerfil').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('perfil.html') });
    window.close();
  });
  $('abrirReplays').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('replays.html') });
    window.close();
  });

  const { pkhIndice = [] } = await chrome.storage.local.get('pkhIndice');
  $('qtd').textContent = `(${pkhIndice.length})`;

  pintar();
})();
