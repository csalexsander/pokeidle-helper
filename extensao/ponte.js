// Ponte entre a página do jogo e a extensão.
// O helper.js roda dentro da página (para enxergar o WebSocket do jogo) e não
// tem acesso às APIs da extensão. Este script roda isolado, ao lado dele:
//  - manda a configuração (do painel de configuração) para o helper.js
//  - recebe os replays capturados pelo helper.js e guarda no armazenamento da extensão
/* global pkhCarregarConfig, pkhSalvarConfig, pkhAreaConfig, pkhMesclarConfig, pkhMetaDoReplay */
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
  function abrirReplays(pagina = 'replays.html') {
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
    <div class="fundo"><div class="caixa"><button title="Fechar (Esc)">✕</button><iframe src="${chrome.runtime.getURL(pagina)}?embutido=1"></iframe></div></div>`;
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

  // ------------------------------------------------------------ cópia de segurança
  // Remover/reinstalar a extensão apaga o armazenamento dela. Por isso cada
  // replay (e a configuração) também fica guardado no IndexedDB do próprio site
  // do jogo, que sobrevive à reinstalação. Ao abrir o jogo, o que sumiu da
  // extensão volta de lá.
  //  - pkhInstalado marca que este armazenamento já foi sincronizado. Se ele
  //    não existe, a extensão é nova (ou foi reinstalada): restaura tudo.
  //  - se existe, a extensão manda: o que foi apagado nela sai da cópia.
  const BANCO = 'pokeidle-helper';
  let bancoP = null;
  function banco() {
    bancoP ??= new Promise((ok, erro) => {
      const req = indexedDB.open(BANCO, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('replays')) db.createObjectStore('replays', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => erro(req.error);
    });
    return bancoP;
  }
  async function noBanco(loja, modo, fn) {
    const db = await banco();
    return new Promise((ok, erro) => {
      const tx = db.transaction(loja, modo);
      const req = fn(tx.objectStore(loja));
      tx.oncomplete = () => ok(req?.result);
      tx.onerror = () => erro(tx.error);
      tx.onabort = () => erro(tx.error);
    });
  }
  const copiaGuardar = (registro) => noBanco('replays', 'readwrite', (st) => st.put(registro));
  const copiaApagar = (ids) => noBanco('replays', 'readwrite', (st) => { for (const id of ids) st.delete(id); });
  const copiaIds = () => noBanco('replays', 'readonly', (st) => st.getAllKeys());
  const copiaPegar = (id) => noBanco('replays', 'readonly', (st) => st.get(id));
  const copiaConfig = (c) => noBanco('kv', 'readwrite', (st) => st.put(c, 'config'));
  const copiaLerConfig = () => noBanco('kv', 'readonly', (st) => st.get('config'));

  async function sincronizarCopia() {
    const { pkhInstalado, pkhIndice = [] } = await chrome.storage.local.get(['pkhInstalado', 'pkhIndice']);
    const naCopia = new Set(await copiaIds());
    const naExtensao = new Set(pkhIndice.map((m) => m.id));
    if (pkhInstalado) {
      // a extensão manda: apaga da cópia o que você apagou
      const sobrando = [...naCopia].filter((id) => !naExtensao.has(id));
      if (sobrando.length) await copiaApagar(sobrando);
    } else {
      // instalação nova ou reinstalação: traz de volta o que estava na cópia
      const faltando = [...naCopia].filter((id) => !naExtensao.has(id));
      if (faltando.length) {
        const cfg = config ?? (await pkhCarregarConfig());
        const novos = {};
        const metas = [];
        for (const id of faltando) {
          const reg = await copiaPegar(id);
          if (!reg?.replay?.atores) continue;
          try { metas.push(pkhMetaDoReplay(reg)); novos[`pkhRp:${id}`] = reg; } catch { /* replay estranho, pula */ }
        }
        const quando = (m) => Date.parse(m.criadoEm ?? m.salvoEm) || 0;
        const indice = [...pkhIndice, ...metas].sort((a, b) => quando(b) - quando(a));
        const sobra = indice.splice(cfg.replays.limite);
        for (const m of sobra) delete novos[`pkhRp:${m.id}`];
        await chrome.storage.local.set({ ...novos, pkhIndice: indice });
        if (metas.length) console.info(`[PokeIdle Helper] ${metas.length} replays recuperados da cópia de segurança`);
      }
      const { pkhTorneios } = await chrome.storage.local.get('pkhTorneios');
      if (!pkhTorneios) {
        const copia = await noBanco('kv', 'readonly', (st) => st.get('torneios')).catch(() => null);
        if (copia) {
          await chrome.storage.local.set({ pkhTorneios: copia });
          for (const k of Object.keys(copia)) {
            const det = await noBanco('kv', 'readonly', (st) => st.get(`pkhTorneio:${k}`)).catch(() => null);
            if (det) await chrome.storage.local.set({ [`pkhTorneio:${k}`]: det });
          }
        }
      }
      await chrome.storage.local.set({ pkhInstalado: Date.now() });
    }
    // os que só existem na extensão (versões antigas, importados) entram na cópia
    const regs = await chrome.storage.local.get(pkhIndice.filter((m) => !naCopia.has(m.id)).map((m) => `pkhRp:${m.id}`));
    for (const reg of Object.values(regs)) await copiaGuardar(reg);
  }

  // torneios em que você se inscreveu (para a página de perfil)
  const MAX_TORNEIOS = 1000;
  async function salvarTorneio(t, detalhes) {
    if (!t || typeof t.chave !== 'string') return;
    if (detalhes) {
      // chave completa do torneio, numa entrada separada (pode ser grande)
      const k = `pkhTorneio:${t.chave}`;
      const antes = (await chrome.storage.local.get(k))[k] ?? {};
      const novo = { ...antes };
      for (const [campo, valor] of Object.entries(detalhes)) if (valor != null) novo[campo] = valor;
      // resultados e inscritos se somam ao que já estava salvo: o histórico do
      // torneio fica guardado mesmo depois que ele sai da lista do jogo
      if (antes.partidas && detalhes.partidas) {
        const porId = new Map(antes.partidas.map((x) => [x.id, x]));
        for (const x of detalhes.partidas) porId.set(x.id, { ...porId.get(x.id), ...x });
        novo.partidas = [...porId.values()];
      }
      if (antes.inscritos && detalhes.inscritos) {
        const porSeed = new Map(antes.inscritos);
        for (const [seed, n] of detalhes.inscritos) if (n != null || !porSeed.has(seed)) porSeed.set(seed, n);
        novo.inscritos = [...porSeed];
      }
      novo.atualizadoEm = new Date().toISOString();
      await chrome.storage.local.set({ [k]: novo });
      noBanco('kv', 'readwrite', (st) => st.put(novo, k)).catch(() => {});
    }
    const { pkhTorneios = {} } = await chrome.storage.local.get('pkhTorneios');
    const antes = pkhTorneios[t.chave] ?? {};
    // não perde o que já sabíamos (ex.: pódio) se um pacote depois vier incompleto
    const novo = { ...antes, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v != null)) };
    novo.primeiroVisto = antes.primeiroVisto ?? t.vistoEm;
    pkhTorneios[t.chave] = novo;
    const ordem = Object.values(pkhTorneios).sort((a, b) => Date.parse(b.primeiroVisto) - Date.parse(a.primeiroVisto));
    const saem = ordem.slice(MAX_TORNEIOS).map((x) => x.chave);
    for (const k of saem) delete pkhTorneios[k];
    if (saem.length) await chrome.storage.local.remove(saem.map((k) => `pkhTorneio:${k}`));
    await chrome.storage.local.set({ pkhTorneios });
    noBanco('kv', 'readwrite', (st) => st.put(pkhTorneios, 'torneios')).catch(() => {});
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
    try {
      await copiaGuardar(registro);
      if (sobra.length) await copiaApagar(sobra.map((m) => m.id));
    } catch (err) { console.warn('[PokeIdle Helper] sem cópia de segurança do replay', err); }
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
    } else if (d.tipo === 'abrirReplays') abrirReplays(d.pagina === 'perfil' ? 'perfil.html' : 'replays.html');
    else if (d.tipo === 'colecao' && Array.isArray(d.lista)) {
      const pkhMeusPokemons = { atualizadoEm: new Date().toISOString(), porId: Object.fromEntries(d.lista.map((p) => [p.id, p])) };
      chrome.storage.local.set({ pkhMeusPokemons }).catch(() => {});
    } else if (d.tipo === 'torneio') fila = fila.then(() => salvarTorneio(d.registro, d.detalhes)).catch((err) => console.warn('[PokeIdle Helper] não salvou o torneio', err));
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
      copiaConfig(config).catch(() => {});
      enviarConfig();
    }
    // página do torneio pediu o replay de uma partida: repassa para o jogo
    if (area === 'local' && mudou.pkhPedidoFita?.newValue) {
      const pedido = mudou.pkhPedidoFita.newValue;
      if (Date.now() - (pedido.em ?? 0) < 15000 && document.visibilityState !== 'unload') paraPagina('pedirFita', { pedido });
    }
    // replays apagados na lista também saem da cópia
    if (area === 'local' && mudou.pkhIndice) {
      const antes = new Set((mudou.pkhIndice.oldValue ?? []).map((m) => m.id));
      for (const m of mudou.pkhIndice.newValue ?? []) antes.delete(m.id);
      if (antes.size) fila = fila.then(() => copiaApagar([...antes])).catch(() => {});
    }
  });

  (async () => {
    let c = null;
    let nova = false;
    try {
      nova = !(await chrome.storage.local.get('pkhInstalado')).pkhInstalado;
      const area = await pkhAreaConfig();
      const salva = (await area.get('pkhConfig')).pkhConfig;
      // extensão reinstalada sem configuração: usa a da cópia
      if (!salva && nova) {
        const copia = await copiaLerConfig().catch(() => null);
        if (copia) { c = pkhMesclarConfig(copia); await pkhSalvarConfig(c); }
      }
      c ??= pkhMesclarConfig(salva);
    } catch { c = pkhMesclarConfig(null); }
    config = c;
    copiaConfig(config).catch(() => {});
    enviarConfig();
    esperandoConfig.length = 0;
    fila = fila.then(sincronizarCopia).then(() => enviarConfig())
      .catch((err) => console.warn('[PokeIdle Helper] cópia de segurança indisponível', err));
  })();
})();
