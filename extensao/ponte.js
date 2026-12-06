// Ponte entre a página do jogo e a extensão.
// O helper.js roda dentro da página (para enxergar o WebSocket do jogo) e não
// tem acesso às APIs da extensão. Este script roda isolado, ao lado dele:
//  - manda a configuração (do painel de configuração) para o helper.js
//  - recebe os replays capturados pelo helper.js e guarda no armazenamento da extensão
/* global PkhResumos, pkhCarregarConfig, pkhSalvarConfig, pkhAreaConfig, pkhMesclarConfig, pkhMetaDoReplay */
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
    if (!frame || ev.source !== frame.contentWindow || ev.data?.pkh !== 'replays') return;
    if (ev.data.tipo === 'fechar') fecharReplays();
    // download pedido de dentro do iframe: o navegador pode bloquear lá dentro, então baixa daqui
    else if (ev.data.tipo === 'baixar' && ev.data.blob instanceof Blob && typeof ev.data.nome === 'string') {
      const url = URL.createObjectURL(ev.data.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ev.data.nome.replace(/[\\/:*?"<>|]/g, '_');
      document.documentElement.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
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
      const req = indexedDB.open(BANCO, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('replays')) db.createObjectStore('replays', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        // resumos das partidas (simulador): sem limite, também com cópia
        if (!db.objectStoreNames.contains('resumos')) db.createObjectStore('resumos', { keyPath: 'id' });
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
  const copiaResumos = (lista) => noBanco('resumos', 'readwrite', (st) => { for (const r of lista) st.put(r); });
  const copiaIdsResumos = () => noBanco('resumos', 'readonly', (st) => st.getAllKeys());
  const copiaApagarResumos = (ids) => noBanco('resumos', 'readwrite', (st) => { for (const id of ids) st.delete(id); });
  const copiaTodosResumos = () => noBanco('resumos', 'readonly', (st) => st.getAll());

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
        // em lotes: milhares de replays num set só passam do limite de mensagem do Chrome
        const chaves = Object.keys(novos);
        for (let i = 0; i < chaves.length; i += 100) {
          await chrome.storage.local.set(Object.fromEntries(chaves.slice(i, i + 100).map((k) => [k, novos[k]])));
        }
        await chrome.storage.local.set({ pkhIndice: indice });
        if (metas.length) console.info(`[Oak’s Lab] ${metas.length} replays recuperados da cópia de segurança`);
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
    // torneios salvos antes da cópia existir: entram nela agora
    if (pkhInstalado) {
      const { pkhTorneios } = await chrome.storage.local.get('pkhTorneios');
      const naCopiaT = await noBanco('kv', 'readonly', (st) => st.get('torneios')).catch(() => null);
      if (pkhTorneios && Object.keys(pkhTorneios).some((k) => !naCopiaT?.[k])) {
        await noBanco('kv', 'readwrite', (st) => st.put(pkhTorneios, 'torneios')).catch(() => {});
        const dets = await chrome.storage.local.get(Object.keys(pkhTorneios).map((k) => `pkhTorneio:${k}`));
        for (const [k, det] of Object.entries(dets)) await noBanco('kv', 'readwrite', (st) => st.put(det, k)).catch(() => {});
      }
    }
    // os que só existem na extensão (versões antigas, importados) entram na cópia
    const regs = await chrome.storage.local.get(pkhIndice.filter((m) => !naCopia.has(m.id)).map((m) => `pkhRp:${m.id}`));
    for (const reg of Object.values(regs)) await copiaGuardar(reg);
    await sincronizarResumos(!pkhInstalado);
  }
  async function sincronizarResumos(restaurar) {
    const naCopia = new Set(await copiaIdsResumos());
    const naExtensao = new Set(await PkhResumos.ids());
    if (restaurar) {
      const faltam = (await copiaTodosResumos()).filter((r) => !naExtensao.has(r.id));
      if (faltam.length) await PkhResumos.salvar(faltam);
    } else {
      // apagados na extensão (ex.: "apagar dados do simulador") saem da cópia
      const sobrando = [...naCopia].filter((id) => !naExtensao.has(id));
      if (sobrando.length) await copiaApagarResumos(sobrando);
    }
    const faltamNaCopia = [...naExtensao].filter((id) => !naCopia.has(id));
    for (let i = 0; i < faltamNaCopia.length; i += 100) {
      const obj = await chrome.storage.local.get(faltamNaCopia.slice(i, i + 100).map(PkhResumos.chave));
      await copiaResumos(Object.values(obj));
    }
  }

  // ------------------------------------------------------------ simulador
  // Catálogo enxuto das espécies (tipos, stats base e golpes com poder e
  // cooldown) para as páginas da extensão, que não leem os arquivos do jogo.
  const CATALOGO_URLS = ['/assets/creatures.json', '/assets/creatures-novos.json', '/assets/creatures-outland-novos.json', '/assets/creatures-formas.json'];
  async function atualizarCatalogo() {
    const { pkhCatalogo } = await chrome.storage.local.get('pkhCatalogo');
    if (pkhCatalogo && pkhCatalogo.v >= 2 && Date.now() - (pkhCatalogo.em ?? 0) < 2 * 864e5) return;
    const porId = {};
    for (const url of CATALOGO_URLS) {
      try {
        const r = await fetch(url);
        if (!r.ok) continue;
        const j = await r.json();
        for (const c of j?.creatures ?? (Array.isArray(j) ? j : [])) {
          if (!c?.name || c.pokeId == null) continue;
          porId[c.pokeId] = {
            n: c.name,
            t: [c.type1, c.type2].filter(Boolean).map((x) => String(x).toUpperCase()),
            b: [c.baseHp, c.baseAtk, c.baseDef, c.baseSpAtk, c.baseSpDef, c.baseSpeed].map((x) => Number(x) || 0),
            a: (c.attacks ?? []).map((g) => [g.name, Number(g.power) || 0, String(g.type ?? '').toUpperCase(), g.category === 'PHYSICAL' ? 'P' : 'S', Number(g.cooldownMs) || 0, Number(g.learnLevel) || 1]),
          };
        }
      } catch { /* arquivo fora do ar: fica o que deu */ }
    }
    // megas (shared/megas.mjs): tipos e stats próprios + golpes da espécie base
    // e o golpe mega (600, do primeiro tipo, 30 s)
    try {
      const txt = await (await fetch('/shared/megas.mjs')).text();
      const lista = (nome) => {
        const i = txt.indexOf(`export const ${nome} = [`);
        if (i < 0) return [];
        const ini = txt.indexOf('[', i);
        let fim = ini;
        for (let dep = 0; fim < txt.length; fim++) {
          if (txt[fim] === '[') dep++;
          else if (txt[fim] === ']' && --dep === 0) break;
        }
        const js = txt.slice(ini, fim + 1).replace(/\/\/[^\n]*/g, '').replace(/'/g, '"')
          .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":').replace(/,(\s*[\]}])/g, '$1');
        return JSON.parse(js);
      };
      const GOLPE_MEGA = { NORMAL: 'Mega Onslaught', FIRE: 'Mega Inferno', WATER: 'Mega Maelstrom', GRASS: 'Mega Bloom', ELECTRIC: 'Mega Thunderstorm', ICE: 'Mega Permafrost', FIGHTING: 'Mega Rampage', POISON: 'Mega Venom', GROUND: 'Mega Earthshock', FLYING: 'Mega Tempest', PSYCHIC: 'Mega Mindbreak', BUG: 'Mega Swarm', ROCK: 'Mega Landslide', GHOST: 'Mega Eclipse', DRAGON: 'Mega Cataclysm', DARK: 'Mega Abyss', STEEL: 'Mega Forge', FAIRY: 'Mega Radiance' };
      let n = 0;
      for (const m of [...lista('MEGAS'), ...lista('MEGAS_SEGUNDAS')]) {
        if (!m?.nome || !m.bases) continue;
        const base = porId[m.dex];
        const b = m.bases;
        porId[`mega-${m.slug ?? m.nome}`] = {
          n: m.nome,
          t: (m.tipos ?? []).map((x) => String(x).toUpperCase()),
          b: [b.hp, b.atk, b.def, b.spAtk, b.spDef, b.speed].map((x) => Number(x) || 0),
          a: [...(base?.a ?? []), [GOLPE_MEGA[m.tipos?.[0]] ?? 'Mega', 600, m.tipos?.[0] ?? 'NORMAL', (b.atk ?? 0) >= (b.spAtk ?? 0) ? 'P' : 'S', 30000, 1]],
        };
        n++;
      }
      if (!n) console.warn('[Oak’s Lab] megas: nada lido');
    } catch (err) { console.warn('[Oak’s Lab] megas', err); }
    // passivas do PvP (shared/pvp-passivas.mjs): números de cada uma e a
    // lista de espécies que têm. Lido do jogo para seguir os ajustes.
    let passivas = null;
    try {
      passivas = pkhLerPassivas(await (await fetch('/shared/pvp-passivas.mjs')).text());
    } catch (err) { console.warn('[Oak’s Lab] passivas', err); }
    if (Object.keys(porId).length) await chrome.storage.local.set({ pkhCatalogo: { v: 2, em: Date.now(), porId, passivas } });
  }
  // todo replay completo tem o seu resumo; os resumos do formato antigo
  // (pkhHits, sem compressão) passam para o novo e o antigo sai
  async function resumosDosReplays() {
    const { pkhIndice = [] } = await chrome.storage.local.get('pkhIndice');
    const tem = new Set(await PkhResumos.ids());
    const metaDe = new Map(pkhIndice.map((m) => [m.id, m]));
    // formato antigo (uma vez só: ler tudo do armazenamento é pesado)
    const { pkhResMigrado } = await chrome.storage.local.get('pkhResMigrado');
    const todas = pkhResMigrado ? {} : await chrome.storage.local.get(null);
    const antigos = Object.keys(todas).filter((k) => k.startsWith('pkhHits:'));
    const convertidos = [];
    for (const k of antigos) {
      const h = todas[k];
      const id = k.slice(8);
      if (tem.has(id) || !h?.units) continue;
      const m = metaDe.get(id);
      try { convertidos.push(await PkhResumos.deGolpes(h, { op: m?.oponente ?? null, conta: m?.meuNick ?? null })); } catch { /* pula */ }
    }
    if (convertidos.length) { await PkhResumos.salvar(convertidos); for (const r of convertidos) tem.add(r.id); }
    if (antigos.length) await chrome.storage.local.remove(antigos);
    if (!pkhResMigrado) await chrome.storage.local.set({ pkhResMigrado: Date.now() });
    // replays completos sem resumo
    const faltam = pkhIndice.filter((m) => !tem.has(m.id)).map((m) => m.id);
    for (let i = 0; i < faltam.length; i += 20) {
      const regs = await chrome.storage.local.get(faltam.slice(i, i + 20).map((id) => `pkhRp:${id}`));
      const novos = [];
      for (const reg of Object.values(regs)) { try { novos.push(await PkhResumos.deReplay(reg)); } catch { /* pula */ } }
      if (novos.length) await PkhResumos.salvar(novos);
    }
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
    // passou do limite: sai o replay completo mais antigo; o resumo (simulador) fica
    const sobra = indice.splice(cfg.replays.limite);
    let resumo = null;
    try { resumo = await PkhResumos.deReplay(registro); } catch { /* replay estranho */ }
    await chrome.storage.local.set({ [`pkhRp:${registro.id}`]: registro, pkhIndice: indice });
    if (resumo) await PkhResumos.salvar([resumo]);
    if (sobra.length) await chrome.storage.local.remove(sobra.map((m) => `pkhRp:${m.id}`));
    try {
      await copiaGuardar(registro);
      if (resumo) await copiaResumos([resumo]);
      if (sobra.length) await copiaApagar(sobra.map((m) => m.id));
    } catch (err) { console.warn('[Oak’s Lab] sem cópia de segurança do replay', err); }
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
      pkhSalvarConfig(config).catch((err) => console.warn('[Oak’s Lab] não salvou a configuração', err));
      enviarConfig();
    } else if (d.tipo === 'abrirReplays') abrirReplays(d.pagina === 'perfil' ? 'perfil.html' : d.pagina === 'simulador' ? 'simulador.html' : 'replays.html');
    else if (d.tipo === 'colecao' && Array.isArray(d.lista)) {
      const pkhMeusPokemons = { atualizadoEm: new Date().toISOString(), porId: Object.fromEntries(d.lista.map((p) => [p.id, p])) };
      chrome.storage.local.set({ pkhMeusPokemons }).catch(() => {});
    } else if (d.tipo === 'torneio') fila = fila.then(() => salvarTorneio(d.registro, d.detalhes)).catch((err) => console.warn('[Oak’s Lab] não salvou o torneio', err));
    else if (d.tipo === 'replay') {
      fila = fila.then(() => salvarReplay(d.registro)).then((meta) => {
        if (meta && config?.replays.avisar) paraPagina('replaySalvo', { meta });
        if (meta) enviarConfig(); // atualiza o contador de replays no painel
      }).catch((err) => console.warn('[Oak’s Lab] não salvou o replay', err));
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
      .catch((err) => console.warn('[Oak’s Lab] cópia de segurança indisponível', err))
      .then(resumosDosReplays).catch((err) => console.warn('[Oak’s Lab] resumos', err));
    atualizarCatalogo().catch(() => {});
  })();
})();
