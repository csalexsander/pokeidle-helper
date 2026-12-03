/* global PKH_CATEGORIAS, PKH_PASSIVAS, PKH_NOME_TIPO, PKH_COR_TIPO, pkhQuando, pkhFormacoes, pkhPksDoLado, pkhTabuleiroHtml, pkhFmtTempo */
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
  $('simular').href = `simulador.html?${new URLSearchParams({ f: chaveF, ...(embutido ? { embutido: '1' } : {}) })}`;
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
  let colecao = {};
  let filtro = '';

  // Detalhes de cada Pokémon da formação: o que o replay guarda (alcance,
  // shiny, habilidade, mega pelo nome) + a sua coleção no jogo (tipos,
  // Z-move/TM elemental, AoE, poder) + como ele foi nas partidas dessa formação.
  function cartaoPokemon(p, partidas) {
    const daColecao = (p.pid != null && colecao[p.pid])
      || Object.values(colecao).find((c) => c.nome === p.n && c.level === p.nv) || null;
    const meus = partidas.map((m) => pkhPksDoLado(m.lados?.[m.meuG]).find((x) => x.n === p.n && x.cs === p.cs)).filter(Boolean);
    const danoMedio = meus.length ? Math.round(meus.reduce((s2, x) => s2 + (x.dano ?? 0), 0) / meus.length) : null;
    const vivo = meus.length ? Math.round((meus.filter((x) => !x.caiu).length / meus.length) * 100) : null;
    // MVP: quem mais causou dano no time em cada partida
    const mvp = partidas.filter((m) => {
      const time = pkhPksDoLado(m.lados?.[m.meuG]);
      const top = time.reduce((a, b) => ((b.dano ?? 0) > (a?.dano ?? -1) ? b : a), null);
      return top && top.n === p.n && top.cs === p.cs;
    }).length;
    const ehMega = /\b(mega|primal)\b/i.test(p.n);
    const shiny = p.sh || daColecao?.shiny;
    const alc = p.alc;
    const selos = [
      shiny ? '<span class="s shiny">✨ Shiny</span>' : '',
      ehMega ? '<span class="s mega">Mega</span>' : '',
      alc != null ? `<span class="s alc">${alc <= 1 ? '⚔️ Corpo a corpo' : `🏹 Distância ${alc}`}</span>` : '',
      daColecao?.tmAoe ? '<span class="s aoe">AoE</span>' : '',
      daColecao?.tmElemental ? `<span class="s z" style="--c:${PKH_COR_TIPO[daColecao.tmElemental] ?? '#8b6cf0'}">Z-move ${esc(PKH_NOME_TIPO[daColecao.tmElemental] ?? daColecao.tmElemental)}${daColecao.tmFisico != null ? ` · ${daColecao.tmFisico ? 'físico' : 'especial'}` : ''}</span>` : '',
      p.pas ? `<span class="s hab" title="${esc(PKH_PASSIVAS[p.pas]?.desc ?? '')}">${esc(PKH_PASSIVAS[p.pas]?.icone ?? '✦')} ${esc(PKH_PASSIVAS[p.pas]?.nome ?? p.pas)}</span>` : '',
    ].filter(Boolean).join('');
    const tipos = (daColecao?.tipos ?? []).map((t) => `<span class="tipo" style="--c:${PKH_COR_TIPO[t] ?? '#666'}">${esc(PKH_NOME_TIPO[t] ?? t)}</span>`).join('');
    return `<div class="pkc">
      <div class="foto">${img(p.n, p.sp)}</div>
      <div class="info">
        <div class="nome"><b>${esc(p.n)}</b><span>Nv ${fmt(p.nv ?? 0)}</span></div>
        <div class="selos">${tipos}${selos}</div>
      </div>
      <div class="desemp">
        <div><b>${danoMedio != null ? fmt(danoMedio) : '–'}</b><small>dano/partida</small></div>
        <div><b class="${(vivo ?? 0) >= 50 ? 'verde' : 'verm'}">${vivo ?? '–'}${vivo != null ? '%' : ''}</b><small>terminou vivo</small></div>
        <div><b>${mvp}</b><small>vezes MVP</small></div>
        ${daColecao?.poder ? `<div><b>${fmt(daColecao.poder)}</b><small>poder</small></div>` : ''}
      </div>
    </div>`;
  }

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
      <section class="cab">
        <div>
          <h1>Formação ${ehAtual ? '<span class="selo">Time atual</span>' : ''}</h1>
          <div class="sub">${f.primeiro === f.ultimo ? `usada em ${data(f.ultimo)}` : `usada de ${data(f.primeiro)} a ${data(f.ultimo)}`} · ${modos.map((c) => esc(nomeCat(c))).join(', ')}</div>
        </div>
        <div class="nums">
            <div><b>${fmt(f.n)}</b><small>partidas</small></div>
            <div><b class="${(f.wr ?? 0) >= 50 ? 'verde' : 'verm'}">${f.wr ?? '–'}${f.wr != null ? '%' : ''}</b><small>${f.v}V · ${f.d}D</small></div>
            <div><b class="${f.pts >= 0 ? 'verde' : 'verm'}">${f.temPts ? `${f.pts > 0 ? '+' : ''}${fmt(f.pts)}` : '–'}</b><small>pontos</small></div>
        </div>
      </section>
      <section class="topo">
        <div class="tabbox">${pkhTabuleiroHtml(f.time, 'xl', img, esc)}</div>
        <div class="pkcs">${f.time.slice().sort((a, b) => a.cs - b.cs).map((p) => cartaoPokemon(p, todas)).join('')}</div>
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
  indice = indice.filter((m) => !m.importado);
  colecao = (await chrome.storage.local.get('pkhMeusPokemons')).pkhMeusPokemons?.porId ?? {};
  chrome.storage.onChanged?.addListener((mud, area) => {
    if (area === 'local' && mud.pkhIndice) { indice = (mud.pkhIndice.newValue ?? []).filter((m) => !m.importado); pintar(); }
  });
  pintar();
})();
