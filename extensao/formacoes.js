/* global PKH_CATEGORIAS, pkhQuando, pkhFormacoes, pkhTabuleiroHtml */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const params = new URLSearchParams(location.search);
  const embutido = params.has('embutido') || window.top !== window;

  function ir(pagina, p = {}) {
    const q = new URLSearchParams({ ...p, ...(embutido ? { embutido: '1' } : {}) }).toString();
    const url = `${pagina}${q ? `?${q}` : ''}`;
    if (embutido || !chrome.tabs?.create) location.href = url;
    else chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  }
  $('voltar').href = `perfil.html${embutido ? '?embutido=1' : ''}`;
  if (embutido) {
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

  const { pkhIndice: indice = [] } = await chrome.storage.local.get('pkhIndice');
  const minhas = indice.filter((m) => m.meuG != null && m.lados?.[m.meuG]);
  const recente = minhas.slice().sort((a, b) => pkhQuando(b) - pkhQuando(a))[0];
  const chaveAtual = recente ? pkhFormacoes([recente])[0]?.chave : null;

  for (const c of Object.keys(PKH_CATEGORIAS)) {
    if (!minhas.some((m) => m.categoria === c)) continue;
    const o = document.createElement('option');
    o.value = c;
    o.textContent = PKH_CATEGORIAS[c].nome;
    $('fModo').appendChild(o);
  }
  if (params.get('periodo')) $('fPeriodo').value = params.get('periodo');
  if (params.get('modo')) $('fModo').value = params.get('modo');

  const ORDEM = {
    n: (a, b) => b.n - a.n || b.ultimo - a.ultimo,
    wr: (a, b) => (b.wr ?? -1) - (a.wr ?? -1) || b.n - a.n,
    pts: (a, b) => b.pts - a.pts || b.n - a.n,
    recente: (a, b) => b.ultimo - a.ultimo,
  };

  function pintar() {
    const dias = Number($('fPeriodo').value) || 0;
    const desde = dias ? Date.now() - dias * 864e5 : 0;
    const modo = $('fModo').value;
    const lista = minhas.filter((m) => pkhQuando(m) >= desde && (!modo || m.categoria === modo));
    const forms = pkhFormacoes(lista).sort(ORDEM[$('fOrdem').value]);
    $('contagem').textContent = `${forms.length} formaç${forms.length === 1 ? 'ão' : 'ões'} · ${fmt(lista.length)} partidas`;
    if (!forms.length) {
      $('grade').innerHTML = '<div class="vazio">Nenhuma formação nesse filtro.</div>';
      return;
    }
    $('grade').innerHTML = forms.map((f) => {
      const data = (t) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
      return `<div class="card${f.chave === chaveAtual ? ' atual' : ''}" data-form="${esc(f.time.map((p) => p.n).join(','))}" title="Ver as partidas com essa formação">
        ${f.chave === chaveAtual ? '<span class="selo">Time atual</span>' : ''}
        <div class="cima">
          ${pkhTabuleiroHtml(f.time, 'medio', img, esc)}
          <div class="pks">${f.time.slice().sort((a, b) => a.cs - b.cs).map((p) => `<div class="pk" title="${esc(p.n)}">${img(p.n, p.sp)}<span>${esc(p.n)}<small>${p.nv ? `Nv ${fmt(p.nv)}` : ''}</small></span></div>`).join('')}</div>
        </div>
        <div class="nums">
          <div><b>${fmt(f.n)}</b><small>partida${f.n > 1 ? 's' : ''}</small></div>
          <div><b class="${(f.wr ?? 0) >= 50 ? 'verde' : 'verm'}">${f.wr ?? '–'}${f.wr != null ? '%' : ''}</b><small>${f.v}V · ${f.d}D</small></div>
          <div><b class="${f.pts >= 0 ? 'verde' : 'verm'}">${f.temPts ? `${f.pts > 0 ? '+' : ''}${fmt(f.pts)}` : '–'}</b><small>pontos</small></div>
        </div>
        <div class="barra"><i style="width:${f.wr ?? 0}%"></i></div>
        <div class="rodape"><span>${[...f.modos].map((c) => esc(PKH_CATEGORIAS[c]?.nome ?? c)).join(', ')}</span><span>${f.primeiro === f.ultimo ? data(f.ultimo) : `${data(f.primeiro)} → ${data(f.ultimo)}`}</span></div>
      </div>`;
    }).join('');
  }

  $('grade').addEventListener('click', (e) => {
    const card = e.target.closest('[data-form]');
    if (card) ir('replays.html', { pk: card.dataset.form, fechado: '1', lado: 'meu' });
  });
  for (const id of ['fOrdem', 'fPeriodo', 'fModo']) $(id).addEventListener('change', pintar);
  pintar();
})();
