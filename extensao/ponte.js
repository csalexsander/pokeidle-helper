// Ponte entre a página do jogo e a extensão.
// O helper.js roda dentro da página (para enxergar o WebSocket do jogo) e não
// tem acesso às APIs da extensão. Este script roda isolado, ao lado dele:
//  - manda a configuração (do painel de configuração) para o helper.js
//  - recebe os replays capturados pelo helper.js e guarda no armazenamento da extensão
/* global pkhCarregarConfig, pkhSalvarConfig, pkhMesclarConfig, pkhMetaDoReplay */
(() => {
  'use strict';

  const ORIGEM = location.origin;
  const MAX_BYTES_REPLAY = 3 * 1024 * 1024;
  let config = null;
  const esperandoConfig = [];

  const paraPagina = (tipo, dados = {}) => window.postMessage({ pkh: 'ponte', tipo, ...dados }, ORIGEM);

  async function qtdReplays() {
    try { return ((await chrome.storage.local.get('pkhIndice')).pkhIndice ?? []).length; } catch { return null; }
  }
  async function enviarConfig() {
    if (config) paraPagina('config', { config, qtd: await qtdReplays() });
    else esperandoConfig.push(true);
  }

  // Lista de replays aberta por cima do jogo, num iframe. Funciona mesmo onde
  // não dá para abrir abas da extensão (ex.: IdleDeck) e usa o mesmo
  // armazenamento da conta que está jogando.
  let sobreposicao = null;
  let iframeReplays = null;
  function fecharReplays() { sobreposicao?.remove(); sobreposicao = null; }
  function abrirReplays() {
    if (sobreposicao) return;
    const host = document.createElement('div');
    host.id = 'pokeidle-helper-replays';
    const sombra = host.attachShadow({ mode: 'closed' });
    sombra.innerHTML = `<style>
      :host { all: initial; }
      .fundo { position: fixed; inset: 0; z-index: 2147483600; background: rgba(8,5,14,.72); display: grid; place-items: center; }
      .caixa { position: relative; width: min(1180px, 94vw); height: 90vh; border-radius: 14px; border: 1px solid #3a2d55; box-shadow: 0 20px 60px #000a; background: #181224; }
      iframe { width: 100%; height: 100%; border: 0; display: block; border-radius: 14px; }
      button { all: unset; position: absolute; top: -13px; right: -13px; width: 30px; height: 30px; border-radius: 50%; border: 1px solid #4a3a6c; box-shadow: 0 4px 14px #0008; display: grid; place-items: center;
        cursor: pointer; color: #cfc4ea; font: 18px/1 system-ui, sans-serif; background: #2a2040; z-index: 1; }
      button:hover { background: #3a2d55; color: #fff; }
    </style>
    <div class="fundo"><div class="caixa"><button title="Fechar (Esc)">✕</button><iframe src="${chrome.runtime.getURL('replays.html')}?embutido=1"></iframe></div></div>`;
    iframeReplays = sombra.querySelector('iframe');
    sombra.querySelector('button').addEventListener('click', fecharReplays);
    sombra.querySelector('.fundo').addEventListener('click', (e) => { if (e.target === e.currentTarget) fecharReplays(); });
    (document.body ?? document.documentElement).appendChild(host);
    sobreposicao = host;
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sobreposicao) fecharReplays(); });
  // Esc apertado dentro do iframe (as páginas da extensão avisam por mensagem)
  window.addEventListener('message', (ev) => {
    const frame = sobreposicao && iframeReplays;
    if (frame && ev.source === frame.contentWindow && ev.data?.pkh === 'replays' && ev.data.tipo === 'fechar') fecharReplays();
  });

  // fila para gravar um replay por vez (evita corrida no índice)
  let fila = Promise.resolve();

  async function salvarReplay(registro) {
    const cfg = config ?? (await pkhCarregarConfig());
    if (!cfg.replays.ativo) return null;
    if (!registro || typeof registro.id !== 'string' || !Array.isArray(registro.replay?.atores)) return null;
    if (cfg.replays.categorias[registro.categoria] === false) return null;
    if (JSON.stringify(registro).length > MAX_BYTES_REPLAY) return null;

    const { pkhIndice = [] } = await chrome.storage.local.get('pkhIndice');
    if (pkhIndice.some((m) => m.id === registro.id)) return null; // já salvo

    const meta = pkhMetaDoReplay(registro);
    const indice = [meta, ...pkhIndice];
    const sobra = indice.splice(cfg.replays.limite);
    await chrome.storage.local.set({ [`pkhRp:${registro.id}`]: registro, pkhIndice: indice });
    if (sobra.length) await chrome.storage.local.remove(sobra.map((m) => `pkhRp:${m.id}`));
    return meta;
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== ORIGEM) return;
    const d = ev.data;
    if (!d || d.pkh !== 'main') return;
    if (d.tipo === 'pedirConfig') enviarConfig();
    else if (d.tipo === 'salvarConfig') {
      // mudança feita pelo próprio painel do jogo (engrenagem ou atalho)
      config = pkhMesclarConfig({ ...config, ...d.config, replays: { ...config?.replays, ...d.config?.replays } });
      pkhSalvarConfig(config).catch((err) => console.warn('[PokeIdle Helper] não salvou a configuração', err));
      enviarConfig();
    } else if (d.tipo === 'abrirReplays') abrirReplays();
    else if (d.tipo === 'replay') {
      fila = fila.then(() => salvarReplay(d.registro)).then((meta) => {
        if (meta && config?.replays.avisar) paraPagina('replaySalvo', { meta });
        if (meta) enviarConfig(); // atualiza o contador de replays no painel
      }).catch((err) => console.warn('[PokeIdle Helper] não salvou o replay', err));
    }
  });

  chrome.storage.onChanged.addListener((mudou, area) => {
    if (mudou.pkhConfig && (area === 'sync' || area === 'local')) {
      config = pkhMesclarConfig(mudou.pkhConfig.newValue);
      enviarConfig();
    }
  });

  pkhCarregarConfig().catch(() => pkhMesclarConfig(null)).then((c) => {
    config = c;
    enviarConfig();
    esperandoConfig.length = 0;
  });
})();
