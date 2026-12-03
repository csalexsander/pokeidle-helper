/* global PKH_CATEGORIAS, pkhMetaDoReplay, pkhRotuloElo */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const nomeCat = (c) => PKH_CATEGORIAS[c]?.nome ?? c;
  const chave = (s) => String(s ?? '').trim().toLowerCase();
  const quando = (m) => Date.parse(m.criadoEm ?? m.salvoEm) || 0;
  const embutido = new URLSearchParams(location.search).has('embutido') || window.top !== window;
  const sufixo = embutido ? 'embutido=1' : '';

  // ---------- navegação (aba nova no navegador; dentro do jogo, no mesmo quadro)
  function ir(pagina, params = {}) {
    const q = new URLSearchParams({ ...params, ...(embutido ? { embutido: '1' } : {}) }).toString();
    const url = `${pagina}${q ? `?${q}` : ''}`;
    if (embutido || !chrome.tabs?.create) location.href = url;
    else chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  }
  $('linkReplays').href = `replays.html${sufixo ? `?${sufixo}` : ''}`;
  if (embutido) {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) window.parent.postMessage({ pkh: 'replays', tipo: 'fechar' }, '*');
    }, true);
  }

  // ---------- sprites
  const iniciais = (n) => String(n ?? '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const spritePorNome = new Map();
  const img = (nome, sp) => {
    const url = sp ?? spritePorNome.get(chave(nome));
    return url ? `<img src="${esc(url)}" alt="" loading="lazy" data-ini="${esc(iniciais(nome))}">` : `<span class="ini">${esc(iniciais(nome))}</span>`;
  };
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (el.tagName !== 'IMG' || !el.dataset.ini) return;
    const s = document.createElement('span');
    s.className = 'ini';
    s.textContent = el.dataset.ini;
    el.replaceWith(s);
  }, true);

  // ---------- dados
  let { pkhIndice: indice = [], pkhTorneios: torneiosSalvos = {} } = await chrome.storage.local.get(['pkhIndice', 'pkhTorneios']);
  // índices de versões antigas não têm os sprites: refaz uma vez
  const velhos = indice.filter((m) => !m.versao);
  if (velhos.length) {
    const regs = await chrome.storage.local.get(velhos.map((m) => `pkhRp:${m.id}`));
    indice = indice.map((m) => {
      const reg = !m.versao && regs[`pkhRp:${m.id}`];
      try { return reg ? pkhMetaDoReplay(reg) : m; } catch { return m; }
    });
    await chrome.storage.local.set({ pkhIndice: indice });
  }
  const pksDoLado = (l) => l?.pks ?? (l?.pokemons ?? []).map((t) => ({ n: String(t).replace(/\s+Nv\s+[\d.,]+$/i, '').trim() }));
  for (const m of indice) for (const l of m.lados ?? []) for (const p of pksDoLado(l)) if (p.sp && !spritePorNome.has(chave(p.n))) spritePorNome.set(chave(p.n), p.sp);

  // só partidas em que você jogou
  const minhas = indice.filter((m) => m.meuG != null && (m.lados ?? [])[m.meuG]);
  const modosUsados = [...new Set(minhas.map((m) => m.categoria))];
  for (const c of Object.keys(PKH_CATEGORIAS)) {
    if (!modosUsados.includes(c)) continue;
    const o = document.createElement('option');
    o.value = c;
    o.textContent = nomeCat(c);
    $('fModo').appendChild(o);
  }

  function filtradas() {
    const dias = Number($('fPeriodo').value) || 0;
    const desde = dias ? Date.now() - dias * 864e5 : 0;
    const modo = $('fModo').value;
    return minhas.filter((m) => quando(m) >= desde && (!modo || m.categoria === modo)).sort((a, b) => quando(a) - quando(b));
  }

  // ---------- contas
  function placar(lista) {
    const v = lista.filter((m) => m.resultado === 'vitoria').length;
    const d = lista.filter((m) => m.resultado === 'derrota').length;
    return { v, d, n: v + d, wr: v + d ? Math.round((v / (v + d)) * 100) : null };
  }

  function sequencias(lista) {
    let atual = 0;
    let tipo = null;
    let melhor = 0;
    let pior = 0;
    let corrida = 0;
    let corridaTipo = null;
    for (const m of lista) {
      if (m.resultado !== 'vitoria' && m.resultado !== 'derrota') continue;
      if (m.resultado === corridaTipo) corrida++;
      else { corrida = 1; corridaTipo = m.resultado; }
      if (corridaTipo === 'vitoria') melhor = Math.max(melhor, corrida);
      else pior = Math.max(pior, corrida);
    }
    atual = corrida;
    tipo = corridaTipo;
    return { atual, tipo, melhor, pior };
  }

  // contagem por oponente e por Pokémon do oponente (fregueses e counters)
  function porAdversario(lista) {
    const jog = new Map();
    const pks = new Map();
    const meus = new Map();
    const soma = (mapa, k, m, extra) => {
      const x = mapa.get(k) ?? { nome: k, v: 0, d: 0, ultimo: 0, rostos: new Map(), dano: 0 };
      if (m.resultado === 'vitoria') x.v++;
      else if (m.resultado === 'derrota') x.d++;
      else return;
      x.ultimo = Math.max(x.ultimo, quando(m));
      extra?.(x);
      mapa.set(k, x);
    };
    for (const m of lista) {
      const eu = m.lados[m.meuG];
      const outro = m.lados[1 - m.meuG];
      const nicks = outro?.nicks?.length ? outro.nicks : m.oponente ? [m.oponente] : [];
      const timeOutro = pksDoLado(outro);
      for (const n of nicks) {
        soma(jog, n, m, (x) => { for (const p of timeOutro) x.rostos.set(p.n, (x.rostos.get(p.n) ?? 0) + 1); });
      }
      for (const n of new Set(timeOutro.map((p) => p.n))) soma(pks, n, m);
      for (const p of pksDoLado(eu)) soma(meus, p.n, m, (x) => { x.dano += p.dano ?? 0; });
    }
    return { jog: [...jog.values()], pks: [...pks.values()], meus: [...meus.values()] };
  }

  const rostoDoJogador = (x) => [...x.rostos].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // ---------- desenho
  function htmlRank(itens, { tipo, vazio, jogador }) {
    if (!itens.length) return `<div class="vazio">${vazio}</div>`;
    return `<div class="rank">${itens.map((x, i) => {
      const wr = Math.round((x.v / (x.v + x.d)) * 100);
      const rosto = jogador ? rostoDoJogador(x) : x.nome;
      const saldo = x.v - x.d;
      const destaque = tipo === 'uso' ? `${x.v}V · ${x.d}D` : tipo === 'freguês' ? `<b class="verde">+${saldo}</b> · ${x.v}V ${x.d}D` : `<b class="verm">${saldo}</b> · ${x.v}V ${x.d}D`;
      return `<div class="linha${jogador ? ' clica' : ''}" ${jogador ? `data-oponente="${esc(x.nome)}" title="Ver as partidas contra ${esc(x.nome)}"` : ''}>
        <span class="pos">${i + 1}</span>
        <span class="rosto">${rosto ? img(rosto) : `<span class="ini">${esc(iniciais(x.nome))}</span>`}</span>
        <span class="nome"><b>${esc(x.nome)}</b><span class="mini"><i style="width:${wr}%"></i></span></span>
        <span class="placar">${destaque}<small>${wr}% de vitórias</small></span>
      </div>`;
    }).join('')}</div>`;
  }

  // freguês: você ganha mais do que perde; counter: você perde mais do que ganha.
  // Assim o mesmo jogador/Pokémon nunca aparece nas duas listas.
  function fregueses(lista) { return lista.filter((x) => x.v > x.d).sort((a, b) => (b.v - b.d) - (a.v - a.d) || b.v - a.v || b.ultimo - a.ultimo).slice(0, 6); }
  function counters(lista) { return lista.filter((x) => x.d > x.v).sort((a, b) => (b.d - b.v) - (a.d - a.v) || b.d - a.d || b.ultimo - a.ultimo).slice(0, 6); }

  function graficoElo(lista) {
    const pts = lista.filter((m) => m.categoria === 'ranqueado' && typeof m.pontos === 'number');
    if (pts.length < 2) return '<div class="vazio">O gráfico aparece com duas ou mais partidas ranqueadas salvas.</div>';
    const ys = pts.map((m) => m.pontos);
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    const W = 500;
    const H = 100;
    const x = (i) => (i / (pts.length - 1)) * W;
    const y = (v) => (max === min ? H / 2 : H - 6 - ((v - min) / (max - min)) * (H - 12));
    const linha = pts.map((m, i) => `${x(i).toFixed(1)},${y(m.pontos).toFixed(1)}`).join(' ');
    const subiu = ys[ys.length - 1] >= ys[0];
    const cor = subiu ? 'var(--v)' : 'var(--d)';
    const data = (m) => new Date(quando(m)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
    return `<div class="grafico">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${subiu ? '#4fd27a' : '#ff6f6f'}" stop-opacity=".35"/><stop offset="1" stop-opacity="0"/></linearGradient></defs>
        <polygon points="0,${H} ${linha} ${W},${H}" fill="url(#g)"/>
        <polyline points="${linha}" fill="none" stroke="${cor}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      </svg>
      <div class="legenda"><span>${data(pts[0])} · ${fmt(ys[0])} pts</span><span>mín ${fmt(min)} · máx ${fmt(max)}</span><span>${data(pts[pts.length - 1])} · <b class="${subiu ? 'verde' : 'verm'}">${fmt(ys[ys.length - 1])} pts</b></span></div>
    </div>`;
  }

  const NOME_MODO_TORNEIO = { campeonato: 'Campeonato', showdown: 'Showdown', torneio: 'Torneio da comunidade' };
  function htmlTorneios() {
    // torneios vistos na tela do jogo + os que só aparecem nos replays
    const mapa = new Map(Object.values(torneiosSalvos).map((t) => [t.chave, { ...t, v: 0, d: 0 }]));
    for (const m of minhas) {
      const t = m.torneio;
      if (!t?.id) continue;
      const k = `${t.modo}:${t.id}`;
      const x = mapa.get(k) ?? { chave: k, modo: t.modo, id: t.id, nome: t.nome, numero: t.numero, v: 0, d: 0, primeiroVisto: m.criadoEm ?? m.salvoEm };
      if (m.resultado === 'vitoria') x.v++;
      if (m.resultado === 'derrota') x.d++;
      mapa.set(k, x);
    }
    const modo = $('fModo').value;
    const lista = [...mapa.values()]
      .filter((t) => !modo || t.modo === modo)
      .sort((a, b) => (Date.parse(b.concluidaEm ?? b.primeiroVisto) || 0) - (Date.parse(a.concluidaEm ?? a.primeiroVisto) || 0))
      .slice(0, 10);
    if (!lista.length) {
      return `<div class="vazio">Nenhum torneio ainda. Abra no jogo a tela de um campeonato, showdown ou torneio em que você se inscreveu, e ele aparece aqui com o seu resultado.</div>`;
    }
    return lista.map((t) => {
      const nome = t.nome || `${NOME_MODO_TORNEIO[t.modo] ?? t.modo}${t.numero ? ` #${t.numero}` : ''}`;
      let medalha = '<div class="medalha">⏳</div>';
      let res = '<b>Em andamento</b>';
      if (t.lugar === 1) { medalha = '<div class="medalha ouro">🏆</div>'; res = '<b class="ouro">Campeão</b>'; }
      else if (t.lugar === 2) { medalha = '<div class="medalha prata">🥈</div>'; res = '<b class="prata">Vice-campeão</b>'; }
      else if (t.lugar === 3) { medalha = '<div class="medalha bronze">🥉</div>'; res = '<b class="bronze">3º lugar</b>'; }
      else if (t.lugar) { medalha = `<div class="medalha num">${t.lugar}º</div>`; res = `<b>${t.lugar}º lugar</b>`; }
      else if (t.concluido) { medalha = '<div class="medalha">⚔️</div>'; res = '<b>Fora do pódio</b>'; }
      else if (t.concluido == null) { medalha = '<div class="medalha">⚔️</div>'; res = '<b>Participou</b>'; }
      const data = Date.parse(t.concluidaEm ?? t.primeiroVisto);
      const detalhes = [
        `<span class="tag">${esc(NOME_MODO_TORNEIO[t.modo] ?? t.modo)}</span>`,
        data ? new Date(data).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '') : '',
        t.participantes ? `${fmt(t.participantes)} jogadores` : '',
        t.seed != null ? `seed ${t.seed}` : '',
        t.campeao && t.lugar !== 1 ? `campeão: ${esc(t.campeao)}` : '',
      ].filter(Boolean).join('<span>·</span>');
      const rec = t.v + t.d ? `<small>${t.v}V · ${t.d}D nos replays</small>` : '';
      return `<div class="torneio clica" data-torneio="${esc(t.chave)}" title="Ver partidas e chave">${medalha}<div class="info"><b>${esc(nome)}</b><div>${detalhes}</div></div><div class="res">${res}${rec}</div></div>`;
    }).join('') + '<div class="dica">Clique num torneio para ver as suas partidas e a chave. O resultado é atualizado quando você abre a tela do torneio no jogo.</div>';
  }

  let abaFreg = 'jog';
  let abaCount = 'jog';

  function pintar() {
    const lista = filtradas();
    const tudo = placar(lista);
    const seq = sequencias(lista);
    const adv = porAdversario(lista);
    const ultimoRank = [...minhas].sort((a, b) => quando(b) - quando(a)).find((m) => m.categoria === 'ranqueado' && m.pontos != null);
    const nick = [...minhas].sort((a, b) => quando(b) - quando(a)).find((m) => m.meuNick)?.meuNick;
    const favorito = adv.meus.slice().sort((a, b) => (b.v + b.d) - (a.v + a.d))[0];

    $('nick').textContent = nick ?? 'Perfil de PvP';
    document.title = `${nick ? `${nick} · ` : ''}Perfil de PvP`;
    $('avatar').innerHTML = favorito ? img(favorito.nome) : `<span class="ini">${esc(iniciais(nick ?? '?'))}</span>`;
    $('elo').innerHTML = ultimoRank
      ? `<b>${esc(pkhRotuloElo(ultimoRank.pontos, ultimoRank.posicao))}</b>${fmt(ultimoRank.pontos)} pts${ultimoRank.posicao ? ` · #${fmt(ultimoRank.posicao)} no ranking` : ''}`
      : '<span>Jogue uma ranqueada para aparecer o seu elo</span>';

    if (!minhas.length) {
      $('conteudo').innerHTML = `<div class="cartao"><div class="vazio">Nenhuma partida sua salva ainda. Com a gravação de replays ligada, cada PvP que você jogar entra aqui.</div></div>`;
      return;
    }

    const saldo = lista.reduce((s, m) => s + (typeof m.delta === 'number' ? m.delta : 0), 0);
    const temPts = lista.some((m) => typeof m.delta === 'number');
    const forma = lista.slice(-30);

    const porModo = Object.keys(PKH_CATEGORIAS).map((c) => [c, placar(lista.filter((m) => m.categoria === c))]).filter(([, p]) => p.n);

    $('conteudo').innerHTML = `
      <div class="kpis">
        <div class="kpi wr"><div class="anel" style="--p:${tudo.wr ?? 0}"><i>${tudo.wr ?? '–'}${tudo.wr != null ? '%' : ''}</i></div>
          <div><span>Vitórias</span><b class="verde">${fmt(tudo.v)}</b><small>${fmt(tudo.d)} derrota${tudo.d === 1 ? '' : 's'}</small></div></div>
        <div class="kpi"><span>Partidas</span><b>${fmt(lista.length)}</b><small>${porModo.length} modo${porModo.length === 1 ? '' : 's'}</small></div>
        <div class="kpi"><span>Sequência</span><b class="${seq.tipo === 'vitoria' ? 'verde' : seq.tipo === 'derrota' ? 'verm' : ''}">${seq.atual ? `${seq.atual}${seq.tipo === 'vitoria' ? 'V' : 'D'}` : '–'}</b><small>atual</small></div>
        <div class="kpi"><span>Melhor</span><b class="verde">${seq.melhor || '–'}</b><small>vitórias seguidas</small></div>
        <div class="kpi"><span>Pior</span><b class="verm">${seq.pior || '–'}</b><small>derrotas seguidas</small></div>
        <div class="kpi"><span>Pontos</span><b class="${saldo >= 0 ? 'verde' : 'verm'}">${temPts ? `${saldo > 0 ? '+' : ''}${fmt(saldo)}` : '–'}</b><small>saldo no ranqueado</small></div>
      </div>

      <div class="grade">
        <div class="cartao">
          <h2>Forma recente <em>últimas ${forma.length}</em></h2>
          <div class="forma">${forma.map((m) => {
            const c = m.resultado === 'vitoria' ? 'v' : m.resultado === 'derrota' ? 'd' : 'n';
            const dt = new Date(quando(m)).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            return `<i class="${c}" data-id="${esc(m.id)}" title="${c === 'v' ? 'Vitória' : c === 'd' ? 'Derrota' : 'Partida'} contra ${esc(m.oponente ?? '?')} · ${esc(nomeCat(m.categoria))} · ${dt}">${c === 'v' ? 'V' : c === 'd' ? 'D' : '·'}</i>`;
          }).join('')}</div>
          <h2>Pontos no ranqueado</h2>
          ${graficoElo(lista)}
        </div>

        <div class="cartao">
          <h2>Por modo</h2>
          ${porModo.map(([c, p]) => `<div class="modo"><span>${esc(nomeCat(c))}</span><span class="barra"><i style="width:${p.wr}%"></i></span><small><b class="verde">${p.v}</b>–<b class="verm">${p.d}</b> · ${p.wr}%</small></div>`).join('')}
          <h2 style="margin-top:18px">Seus Pokémon mais usados</h2>
          ${htmlRank(adv.meus.slice().sort((a, b) => (b.v + b.d) - (a.v + a.d) || b.v - a.v).slice(0, 5), { tipo: 'uso', vazio: '—' })}
        </div>

        <div class="cartao">
          <h2>🍖 Maiores fregueses <em>você ganha mais do que perde</em>
            <span class="seg" data-aba="freg"><button data-v="jog" class="${abaFreg === 'jog' ? 'on' : ''}">Jogadores</button><button data-v="pks" class="${abaFreg === 'pks' ? 'on' : ''}">Pokémon</button></span></h2>
          ${htmlRank(fregueses(adv[abaFreg]), { tipo: 'freguês', jogador: abaFreg === 'jog', vazio: 'Ninguém com mais vitórias do que derrotas nesse filtro.' })}
        </div>

        <div class="cartao">
          <h2>🛡️ Maiores counters <em>você perde mais do que ganha</em>
            <span class="seg" data-aba="count"><button data-v="jog" class="${abaCount === 'jog' ? 'on' : ''}">Jogadores</button><button data-v="pks" class="${abaCount === 'pks' ? 'on' : ''}">Pokémon</button></span></h2>
          ${htmlRank(counters(adv[abaCount]), { tipo: 'counter', jogador: abaCount === 'jog', vazio: 'Ninguém com mais derrotas do que vitórias nesse filtro. 👏' })}
        </div>

        <div class="cartao largo">
          <h2>🏆 Últimos torneios</h2>
          ${htmlTorneios()}
        </div>
      </div>`;
  }

  $('conteudo').addEventListener('click', (e) => {
    const aba = e.target.closest('.seg[data-aba] button');
    if (aba) {
      if (aba.parentElement.dataset.aba === 'freg') abaFreg = aba.dataset.v;
      else abaCount = aba.dataset.v;
      pintar();
      return;
    }
    const op = e.target.closest('[data-oponente]');
    if (op) return ir('replays.html', { oponente: op.dataset.oponente });
    const tor = e.target.closest('[data-torneio]');
    if (tor) return ir('torneio.html', { t: tor.dataset.torneio });
    const partida = e.target.closest('.forma i[data-id]');
    if (partida) ir('player.html', { id: partida.dataset.id });
  });
  $('fPeriodo').addEventListener('change', pintar);
  $('fModo').addEventListener('change', pintar);
  chrome.storage.onChanged?.addListener((mud, area) => {
    if (area !== 'local' || !(mud.pkhIndice || mud.pkhTorneios)) return;
    location.reload();
  });

  pintar();
})();
