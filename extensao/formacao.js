/* global PKH_CATEGORIAS, pkhQuando, pkhFormacoes, pkhPksDoLado, pkhTabuleiroHtml, pkhFmtTempo */
// Página de uma formação: o tabuleiro, os números e as partidas jogadas com
// exatamente esse time nessas casas, cada uma com o replay.
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const nomeCat = (c) => PKH_CATEGORIAS[c]?.nome ?? c;
  const params = new URLSearchParams(location.search);
  const chaveF = params.get('f') ?? '';
  const embutido = params.has('embutido') || window.top !== window;

  function ir(pagina, p = {}) {
    const q = new URLSearchParams({ ...p, ...(embutido ? { embutido: '1' } : {}) }).toString();
    const url = `${pagina}${q ? `?${q}` : ''}`;
    if (embutido || !chrome.tabs?.create) location.href = url;
    else chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  }
  if (embutido) {
    $('voltarPerfil').href = 'perfil.html?embutido=1';
    $('verTodas').href = 'formacoes.html?embutido=1';
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) window.parent.postMessage({ pkh: 'replays', tipo: 'fechar' }, '*');
    }, true);
  }

  const iniciais = (n) => String(n ?? '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const img = (nome, sp) => (sp ? `<img src="${esc(sp)}" alt="" loading="lazy" data-ini="${esc(iniciais(nome))}">` : `<span class="ini">${esc(iniciais(nome))}</span>`);
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (el.tagName !== 'IMG' || !el.dataset.ini) return;
    const s = document.createElement('span');
    s.className = 'ini';
    s.textContent = el.dataset.ini;
    el.replaceWith(s);
  }, true);

  let indice = [];
  let filtro = '';

  const daFormacao = (m) => m.meuG != null && pkhFormacoes([m])[0]?.chave === chaveF;

  function htmlPartida(m) {
    const c = m.resultado === 'vitoria' ? 'v' : m.resultado === 'derrota' ? 'd' : 'n';
    const time = pkhPksDoLado(m.lados?.[1 - m.meuG]).slice(0, 5);
    const quando = new Date(pkhQuando(m)).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const pts = typeof m.delta === 'number' ? `<span class="${m.delta >= 0 ? 'verde' : 'verm'}">${m.delta > 0 ? '+' : ''}${m.delta}</span>` : '<span class="mudo">–</span>';
    return `<div class="partida ${c}" data-id="${esc(m.id)}" title="Assistir o replay">
      <span class="r">${c === 'v' ? 'V' : c === 'd' ? 'D' : '·'}</span>
      <span class="q"><b>${esc(m.oponente ?? '?')}</b><small>${esc(nomeCat(m.categoria))} · ${quando}</small></span>
      <span class="t">${time.map((p) => `<span class="${p.caiu ? 'caiu' : ''}" title="${esc(p.n)}${p.nv ? ` · Nv ${fmt(p.nv)}` : ''}">${img(p.n, p.sp)}</span>`).join('')}</span>
      <span class="dur">${m.duracaoMs ? pkhFmtTempo(m.duracaoMs) : ''}</span>
      <span class="p">${pts}</span>
      <button class="play" title="Assistir"><svg width="12" height="12" viewBox="0 0 24 24" fill="#fff"><path d="M6 4l15 8-15 8z"/></svg></button>
    </div>`;
  }

  function pintar() {
    const todas = indice.filter(daFormacao).sort((a, b) => pkhQuando(b) - pkhQuando(a));
    if (!todas.length) {
      $('conteudo').innerHTML = '<div class="cartao"><div class="vazio">Nenhuma partida salva com essa formação.</div></div>';
      return;
    }
    const f = pkhFormacoes(todas)[0];
    const recentes = indice.filter((m) => m.meuG != null).sort((a, b) => pkhQuando(b) - pkhQuando(a));
    const ehAtual = recentes[0] && daFormacao(recentes[0]);
    const data = (t) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');
    document.title = `${f.time.map((p) => p.n).join(', ')} · Formação`;

    // contra quem essa formação jogou mais
    const contra = new Map();
    for (const m of todas) {
      const k = m.oponente ?? '?';
      const x = contra.get(k) ?? { n: 0, v: 0, d: 0 };
      x.n++;
      if (m.resultado === 'vitoria') x.v++;
      if (m.resultado === 'derrota') x.d++;
      contra.set(k, x);
    }
    const contraLista = [...contra].sort((a, b) => b[1].n - a[1].n || b[1].v - a[1].v).slice(0, 12);
    const modos = [...new Set(todas.map((m) => m.categoria))];
    const lista = todas.filter((m) => !filtro || m.resultado === filtro);

    $('conteudo').innerHTML = `
      <section class="topo">
        ${pkhTabuleiroHtml(f.time, 'grande', img, esc)}
        <div>
          <h1>Formação ${ehAtual ? '<span class="selo">Time atual</span>' : ''}</h1>
          <div class="sub">${f.primeiro === f.ultimo ? `usada em ${data(f.ultimo)}` : `usada de ${data(f.primeiro)} a ${data(f.ultimo)}`} · ${modos.map((c) => esc(nomeCat(c))).join(', ')}</div>
          <div class="pks">${f.time.slice().sort((a, b) => a.cs - b.cs).map((p) => `<div class="pk" title="${esc(p.n)}">${img(p.n, p.sp)}<span><b>${esc(p.n)}</b><small>${p.nv ? `Nv ${fmt(p.nv)}` : ''}</small></span></div>`).join('')}</div>
          <div class="nums">
            <div><b>${fmt(f.n)}</b><small>partidas</small></div>
            <div><b class="${(f.wr ?? 0) >= 50 ? 'verde' : 'verm'}">${f.wr ?? '–'}${f.wr != null ? '%' : ''}</b><small>${f.v}V · ${f.d}D</small></div>
            <div><b class="${f.pts >= 0 ? 'verde' : 'verm'}">${f.temPts ? `${f.pts > 0 ? '+' : ''}${fmt(f.pts)}` : '–'}</b><small>pontos</small></div>
          </div>
        </div>
      </section>

      <div class="cartao">
        <h2>Partidas com essa formação <em>${fmt(lista.length)} de ${fmt(todas.length)}</em>
          <span class="dir seg" id="filtro"><button data-r="" class="${filtro === '' ? 'on' : ''}">Todas</button><button data-r="vitoria" class="${filtro === 'vitoria' ? 'on' : ''}">Vitórias</button><button data-r="derrota" class="${filtro === 'derrota' ? 'on' : ''}">Derrotas</button></span></h2>
        <div class="lista">${lista.map(htmlPartida).join('') || '<div class="vazio">Nenhuma partida nesse filtro.</div>'}</div>
      </div>

      <div class="cartao">
        <h2>Contra quem <em>oponentes que essa formação mais enfrentou</em></h2>
        <div class="contra">${contraLista.map(([nick, x]) => `<div class="op" data-oponente="${esc(nick)}" title="Ver as partidas contra ${esc(nick)}" style="cursor:pointer"><b>${esc(nick)}</b><span><b class="${x.v >= x.d ? 'verde' : 'verm'}">${x.v}V ${x.d}D</b></span></div>`).join('')}</div>
      </div>`;
  }

  $('conteudo').addEventListener('click', (e) => {
    const f = e.target.closest('#filtro button');
    if (f) { filtro = f.dataset.r; pintar(); return; }
    const p = e.target.closest('.partida[data-id]');
    if (p) { ir('player.html', { id: p.dataset.id }); return; }
    const op = e.target.closest('[data-oponente]');
    if (op) ir('replays.html', { oponente: op.dataset.oponente });
  });

  ({ pkhIndice: indice = [] } = await chrome.storage.local.get('pkhIndice'));
  chrome.storage.onChanged?.addListener((mud, area) => {
    if (area === 'local' && mud.pkhIndice) { indice = mud.pkhIndice.newValue ?? []; pintar(); }
  });
  pintar();
})();
