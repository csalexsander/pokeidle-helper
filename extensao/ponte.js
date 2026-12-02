// Ponte entre a página do jogo e a extensão.
// O helper.js roda dentro da página (para enxergar o WebSocket do jogo) e não
// tem acesso às APIs da extensão. Este script roda isolado, ao lado dele:
//  - manda a configuração (do painel de configuração) para o helper.js
//  - recebe os replays capturados pelo helper.js e guarda no armazenamento da extensão
/* global pkhCarregarConfig, pkhMesclarConfig, pkhMetaDoReplay */
(() => {
  'use strict';

  const ORIGEM = location.origin;
  const MAX_BYTES_REPLAY = 3 * 1024 * 1024;
  let config = null;
  const esperandoConfig = [];

  const paraPagina = (tipo, dados = {}) => window.postMessage({ pkh: 'ponte', tipo, ...dados }, ORIGEM);

  function enviarConfig() {
    if (config) paraPagina('config', { config });
    else esperandoConfig.push(true);
  }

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
    else if (d.tipo === 'replay') {
      fila = fila.then(() => salvarReplay(d.registro)).then((meta) => {
        if (meta && config?.replays.avisar) paraPagina('replaySalvo', { meta });
      }).catch((err) => console.warn('[PokeIdle Helper] não salvou o replay', err));
    }
  });

  chrome.storage.onChanged.addListener((mudou, area) => {
    if (area === 'sync' && mudou.pkhConfig) {
      config = pkhMesclarConfig(mudou.pkhConfig.newValue);
      paraPagina('config', { config });
    }
  });

  pkhCarregarConfig().then((c) => {
    config = c;
    paraPagina('config', { config });
    esperandoConfig.length = 0;
  });
})();
