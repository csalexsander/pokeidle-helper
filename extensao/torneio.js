/* global */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const params = new URLSearchParams(location.search);
  const chaveT = params.get('t');
  const embutido = params.has('embutido') || window.top !== window;
  const NOME_MODO = { campeonato: 'Campeonato', showdown: 'Showdown', torneio: 'Torneio da comunidade' };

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

  // ------------------------------------------------------------------ a chave
  // Mesma regra do jogo: dupla eliminação montada só com o número de
  // participantes. Seeds em ordem 1×N, 2×N-1…; quem perde na chave de
  // vencedores cai na de perdedores; duas derrotas eliminam.
  function tamanhoDaChave(n) { let s = 2; while (s < n) s *= 2; return s; }
  function ordemDasSeeds(tamanho) {
    let ordem = [1, 2];
    while (ordem.length < tamanho) {
      const soma = ordem.length * 2 + 1;
      ordem = ordem.flatMap((s) => [s, soma - s]);
    }
    return ordem;
  }
  function montarChave(n) {
    const total = Math.max(0, Math.floor(Number(n) || 0));
    if (total < 2) return null;
    const tamanho = tamanhoDaChave(total);
    const k = Math.log2(tamanho);
    const partidas = new Map();
    const nova = (id, lado, rodada, a, b) => { const p = { id, lado, rodada, a, b, bye: false }; partidas.set(id, p); return p; };
    const vencedores = [];
    const ordem = ordemDasSeeds(tamanho);
    const r1 = [];
    for (let i = 0; i < tamanho / 2; i++) {
      const lado = (s) => (s <= total ? { seed: s } : { bye: true });
      r1.push(nova(`V1-${i + 1}`, 'V', 1, lado(ordem[2 * i]), lado(ordem[2 * i + 1])));
    }
    vencedores.push(r1);
    for (let r = 2; r <= k; r++) {
      const ant = vencedores[r - 2];
      const rodada = [];
      for (let i = 0; i < ant.length / 2; i++) rodada.push(nova(`V${r}-${i + 1}`, 'V', r, { vence: ant[2 * i].id }, { vence: ant[2 * i + 1].id }));
      vencedores.push(rodada);
    }
    const perdedores = [];
    for (let j = 1; j <= 2 * (k - 1); j++) {
      const rodada = [];
      if (j === 1) {
        for (let i = 0; i < r1.length / 2; i++) rodada.push(nova(`P1-${i + 1}`, 'P', 1, { perde: r1[2 * i].id }, { perde: r1[2 * i + 1].id }));
      } else if (j % 2 === 0) {
        const m = j / 2;
        const ant = perdedores[j - 2];
        const caem = vencedores[m];
        const inverte = m % 2 === 1;
        for (let i = 0; i < ant.length; i++) {
          const queda = caem[inverte ? caem.length - 1 - i : i];
          rodada.push(nova(`P${j}-${i + 1}`, 'P', j, { vence: ant[i].id }, { perde: queda.id }));
        }
      } else {
        const ant = perdedores[j - 2];
        for (let i = 0; i < ant.length / 2; i++) rodada.push(nova(`P${j}-${i + 1}`, 'P', j, { vence: ant[2 * i].id }, { vence: ant[2 * i + 1].id }));
      }
      perdedores.push(rodada);
    }
    const campeaoV = vencedores[k - 1][0];
    const deBaixo = perdedores.length ? { vence: perdedores[perdedores.length - 1][0].id } : { perde: campeaoV.id };
    const gf = nova('GF', 'F', 1, { vence: campeaoV.id }, deBaixo);
    // byes: quem não tem adversário passa direto
    const cache = new Map();
    const resolver = (lado) => {
      if (lado.seed != null || lado.bye) return lado;
      const p = partidas.get(lado.vence ?? lado.perde);
      const { a, b } = resolverPartida(p);
      if (lado.vence) {
        if (a.bye && b.bye) return { bye: true };
        if (a.bye) return b;
        if (b.bye) return a;
        return lado;
      }
      if (a.bye || b.bye) return { bye: true };
      return lado;
    };
    const resolverPartida = (p) => {
      if (cache.has(p.id)) return cache.get(p.id);
      const r = { a: resolver(p.a), b: resolver(p.b) };
      cache.set(p.id, r);
      return r;
    };
    for (const p of partidas.values()) {
      const r = resolverPartida(p);
      p.a = r.a;
      p.b = r.b;
      p.bye = !!(r.a.bye || r.b.bye);
    }
    return { tamanho, k, participantes: total, vencedores, perdedores, final: [gf], partidas };
  }

  // ------------------------------------------------------------------ dados
  let { pkhTorneios = {}, pkhIndice = [], [`pkhTorneio:${chaveT}`]: det = null } = await chrome.storage.local.get(['pkhTorneios', 'pkhIndice', `pkhTorneio:${chaveT}`]);
  const resumo = pkhTorneios[chaveT] ?? null;
  const [modo, ...resto] = String(chaveT ?? '').split(':');
  const tid = resto.join(':');
  const prefixoReplay = `${modo}-${tid}-`;
  let salvos = new Set(pkhIndice.filter((m) => m.id.startsWith(prefixoReplay)).map((m) => m.id.slice(prefixoReplay.length)));
  const buscando = new Map(); // partida -> timer

  const nickPorSeed = new Map((det?.inscritos ?? []).map(([s, n]) => [s, n]));
  const resultados = new Map((det?.partidas ?? []).map((x) => [x.id, x]));
  const minhaSeed = resumo?.seed ?? null;
  const chave = montarChave(det?.participantes ?? resumo?.participantes);

  // lado resolvido com os resultados: quem veio de cada partida anterior
  function lado(l) {
    if (l.seed != null || l.bye) return l;
    const r = resultados.get(l.vence ?? l.perde);
    if (!r) return l;
    const s = l.vence ? r.v : r.p;
    return s == null ? { bye: true } : { seed: s };
  }
  function info(p) {
    const a = lado(p.a);
    const b = lado(p.b);
    return { p, a, b, r: resultados.get(p.id) ?? null };
  }
  const nick = (seed) => nickPorSeed.get(seed) ?? (seed === minhaSeed ? (resumo?.meuNick ?? 'Você') : `Seed ${seed}`);

  function rotulo(p) {
    if (!chave) return { t: p.id, s: '' };
    if (p.lado === 'F') return { t: 'Grande final', s: 'vale o título', c: 'f' };
    if (p.lado === 'V') {
      const jog = chave.tamanho / 2 ** (p.rodada - 1);
      const r = p.rodada;
      const t = r === chave.k ? 'Final dos vencedores' : r === chave.k - 1 ? 'Semifinal dos vencedores' : r === chave.k - 2 ? 'Quartas dos vencedores' : `Rodada ${r} dos vencedores`;
      return { t, s: `top ${fmt(jog)}`, c: 'v' };
    }
    const L = chave.perdedores.length;
    const n = chave.perdedores[p.rodada - 1]?.length ?? 0;
    const t = p.rodada === L ? 'Final dos perdedores' : `Rodada ${p.rodada} dos perdedores`;
    return { t, s: p.rodada === L ? 'vale o 3º lugar' : `${fmt(n * 2)} na disputa`, c: 'p' };
  }
  // ordem em que as partidas acontecem (as dos perdedores esperam quem cai dos vencedores)
  const tempo = (p) => (p.lado === 'V' ? 2 * p.rodada : p.lado === 'P' ? (p.rodada === 1 ? 3 : p.rodada + 3) : 1e9);

  // colocação de quem cai em cada rodada dos perdedores (com byes é aproximada)
  function faixaDaQueda(p) {
    if (!chave) return null;
    if (p.lado === 'F') return [2, 2];
    const L = chave.perdedores.length;
    if (p.lado !== 'P') return null;
    if (p.rodada === L) return [3, 3];
    let pos = 4;
    for (let j = L - 1; j >= 1; j--) {
      const n = chave.perdedores[j - 1].filter((x) => !x.bye).length;
      if (j === p.rodada) return [pos, pos + Math.max(n, 1) - 1];
      pos += n;
    }
    return null;
  }

  // ------------------------------------------------------------------ desenho
  function botaoReplay(id, r, mini) {
    const cls = mini ? '' : 'btn-mini';
    if (salvos.has(id)) return `<button class="${cls}" data-assistir="${esc(id)}">▶ Assistir</button>`;
    if (!r?.rep) return '';
    if (buscando.has(id)) return `<button class="${cls} sec" disabled>Buscando…</button>`;
    return `<button class="${cls} sec" data-buscar="${esc(id)}" title="Pede o replay ao jogo (precisa estar aberto)">⬇ Buscar replay</button>`;
  }

  function minhasPartidas(seed = minhaSeed) {
    if (!chave) return [];
    return [...chave.partidas.values()].map(info)
      .filter((x) => !x.p.bye && (x.a.seed === seed || x.b.seed === seed))
      .sort((x, y) => tempo(x.p) - tempo(y.p));
  }

  // "Meu caminho": só as suas partidas, vencedores e perdedores juntos na
  // ordem em que aconteceram, cada uma com a partida de onde o adversário veio.
  function htmlCaminho() {
    const minhas = minhasPartidas();
    if (!minhas.length) return '<div class="nada">Sua primeira partida ainda não foi definida.</div>';
    return `<div class="caminho">${minhas.map((x, i) => {
      const op = x.a.seed === minhaSeed ? x.b.seed : x.a.seed;
      const rot = rotulo(x.p);
      let veio = '';
      if (op != null) {
        const antes = minhasPartidas(op).filter((y) => tempo(y.p) < tempo(x.p) && y.p.id !== x.p.id && y.a.seed !== minhaSeed && y.b.seed !== minhaSeed).pop();
        veio = antes
          ? `<div class="veio">${esc(nick(op))} chegou por: <em>${esc(rotulo(antes.p).t)}</em></div>${htmlJogo(antes)}`
          : `<div class="veio">${esc(nick(op))} estreou aqui</div>`;
      }
      return `<div class="etapa"><h3><span class="n">${i + 1}</span><span class="${rot.c}">${esc(rot.t)}</span><small>${esc(rot.s)}</small></h3>${htmlJogo(x)}${veio}</div>`;
    }).join('')}</div>`;
  }

  function htmlCampanha() {
    if (minhaSeed == null) return '';
    if (!chave || !det?.partidas) {
      return `<div class="cartao"><h2>Sua campanha</h2><div class="aviso">Ainda não temos a chave desse torneio. <b>Abra a tela dele no jogo</b> (com a extensão ligada) e as partidas aparecem aqui.</div></div>`;
    }
    const minhas = minhasPartidas();
    if (!minhas.length) return `<div class="cartao"><h2>Sua campanha</h2><div class="aviso">Sua primeira partida ainda não foi definida.</div></div>`;
    let derrotas = 0;
    const linhas = [];
    minhas.forEach((x, n) => {
      const euA = x.a.seed === minhaSeed;
      const op = euA ? x.b : x.a;
      const rot = rotulo(x.p);
      let cls = 'n';
      let letra = '…';
      let depois = '';
      if (x.r) {
        const venci = x.r.v === minhaSeed;
        cls = venci ? 'v' : 'd';
        letra = venci ? 'V' : 'D';
        if (!venci) {
          derrotas++;
          if (x.p.lado === 'V') depois = '<div class="marco p">↓ Caiu para a chave de perdedores</div>';
          else if (x.p.lado === 'F') depois = '<div class="marco prata">🥈 Vice-campeão</div>';
          else {
            const f = faixaDaQueda(x.p);
            depois = `<div class="marco fim">✕ Eliminado${f ? ` · ${f[0] === f[1] ? `${f[0]}º lugar` : `≈ ${f[0]}º–${f[1]}º lugar`}` : ''}</div>`;
          }
        } else if (x.p.lado === 'F') depois = '<div class="marco ouro">🏆 Campeão</div>';
      }
      const meu = euA ? x.r?.pa : x.r?.pb;
      const deles = euA ? x.r?.pb : x.r?.pa;
      const placar = x.r ? (x.r.wo ? '<span class="wo">W.O.</span>' : meu != null && deles != null ? `<b>${meu}</b><i>×</i>${deles}` : '') : '<span class="ajogar">a jogar</span>';
      const contra = op.seed != null ? `${esc(nick(op.seed))}<small>seed ${op.seed}</small>` : '<small>a definir</small>';
      linhas.push(`<div class="part ${cls}">
        <span class="num">${n + 1}</span>
        <span class="res">${letra}</span>
        <span class="rodada"><b class="${rot.c}">${esc(rot.t)}</b><small>${esc(rot.s)}</small></span>
        <span class="contra">${contra}</span>
        <span class="placar">${placar}</span>
        <span class="acao">${botaoReplay(x.p.id, x.r)}</span>
      </div>${depois}`);
    });
    const v = minhas.filter((x) => x.r?.v === minhaSeed).length;
    return `<div class="cartao"><h2>Sua campanha <em>${v}V · ${derrotas}D · na ordem em que você jogou</em></h2><div class="lista">${linhas.join('')}</div></div>`;
  }

  let aba = 'V';
  const POR_COLUNA = 48;
  const limites = new Map();
  let corte = minhaSeed != null ? 'meu' : '32';

  function htmlJogo(x) {
    const r = x.r;
    const linha = (l, pt) => {
      if (l.bye) return '<div class="lado vazio"><span class="sd"></span><span class="nm">—</span><span></span></div>';
      if (l.seed == null) return '<div class="lado vazio"><span class="sd"></span><span class="nm">a definir</span><span></span></div>';
      const est = r ? (r.v === l.seed ? ' ganhou' : ' perdeu') : '';
      return `<div class="lado${est}${l.seed === minhaSeed ? ' eu' : ''}"><span class="sd">${l.seed}</span><span class="nm">${esc(nick(l.seed))}</span><span class="pt">${pt ?? (r && r.v === l.seed ? '✓' : '')}</span></div>`;
    };
    const meu = x.a.seed === minhaSeed || x.b.seed === minhaSeed;
    const botao = botaoReplay(x.p.id, r, true);
    const rod = `<div class="rod"><span class="id">${esc(x.p.id)}</span>${r?.wo ? '<span class="wo">W.O.</span>' : ''}${botao}</div>`;
    return `<div class="jogo${meu ? ' meu' : ''}">${linha(x.a, r?.pa)}${linha(x.b, r?.pb)}${rod}</div>`;
  }

  function htmlChave() {
    if (!chave) return '';
    if (!det?.partidas) return '';
    const opcoesCorte = () => [['meu', 'Meu caminho'], ['8', 'Top 8'], ['16', 'Top 16'], ['32', 'Top 32'], ['64', 'Top 64'], ['128', 'Top 128'], ['tudo', 'Tudo']]
      .filter(([v]) => (v === 'meu' ? minhaSeed != null : v === 'tudo' || Number(v) < chave.tamanho));
    const seletor = `<select class="corte" id="corte">${opcoesCorte().map(([v, t]) => `<option value="${v}"${v === corte ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    if (corte === 'meu') {
      return `<div class="cartao">
        <h2>Chave <em>${fmt(chave.participantes)} jogadores · só o seu caminho, vencedores e perdedores juntos</em><span class="dir">${seletor}</span></h2>
        ${htmlCaminho()}
      </div>`;
    }
    const rodadas = aba === 'V' ? chave.vencedores : aba === 'P' ? chave.perdedores : [chave.perdedores.at(-1), chave.final].filter(Boolean);
    // quem cruzou o seu caminho (para o modo "meu caminho")
    const cruzei = new Set([minhaSeed]);
    if (corte === 'meu') {
      for (const p of chave.partidas.values()) {
        const x = info(p);
        if (x.a.seed === minhaSeed && x.b.seed != null) cruzei.add(x.b.seed);
        if (x.b.seed === minhaSeed && x.a.seed != null) cruzei.add(x.a.seed);
      }
    }
    let inicio = 0;
    const n = Number(corte);
    if (n && n < chave.tamanho) {
      const t = Math.log2(n);
      inicio = aba === 'V' ? chave.k - t + 1 : aba === 'P' ? 2 * (chave.k - t) : 0;
    }
    // chaves grandes (milhares de jogadores): cada coluna mostra um pedaço por
    // vez, com "mostrar mais", para a página não travar
    const colunas = [];
    rodadas.forEach((rodada, i) => {
      if (i < inicio) return;
      let jogos = rodada.filter((p) => !p.bye);
      if (corte === 'meu') jogos = jogos.map(info).filter((x) => cruzei.has(x.a.seed) || cruzei.has(x.b.seed));
      if (!jogos.length) return;
      const chaveCol = `${aba}${i}`;
      const limite = limites.get(chaveCol) ?? POR_COLUNA;
      const visiveis = jogos.slice(0, limite).map((x) => (x.p ? x : info(x)));
      const resto = jogos.length - visiveis.length;
      const rot = rotulo(rodada[0]);
      colunas.push(`<div class="coluna"><h3>${esc(rot.t)}<small>${esc(rot.s)}${corte === 'meu' ? '' : ` · ${fmt(jogos.length)} jogo${jogos.length > 1 ? 's' : ''}`}</small></h3>${visiveis.map(htmlJogo).join('')}${resto > 0 ? `<button class="btn-mini sec mais" data-mais="${chaveCol}">Mostrar mais (${fmt(resto)} restantes)</button>` : ''}</div>`);
    });
    const grande = '';
    return `<div class="cartao">
      <h2>Chave <em>${fmt(chave.participantes)} jogadores · dupla eliminação</em>
        <span class="dir">
          <span class="seg" id="abas"><button data-a="V" class="${aba === 'V' ? 'on' : ''}">Vencedores</button><button data-a="P" class="${aba === 'P' ? 'on' : ''}">Perdedores</button><button data-a="F" class="${aba === 'F' ? 'on' : ''}">Finais</button></span>
          ${seletor}
        </span></h2>
      <div class="chaves">${colunas.join('') || '<div class="nada">Nenhuma partida aqui.</div>'}</div>${grande}
    </div>`;
  }

  function htmlTopo() {
    const nome = resumo?.nome || `${NOME_MODO[modo] ?? modo}${resumo?.numero ? ` #${resumo.numero}` : ''}`;
    document.title = `${nome} · Torneio`;
    const lugar = resumo?.lugar;
    let med = '<div class="medalha">⏳</div>';
    let res = '<b>Em andamento</b>';
    if (lugar === 1) { med = '<div class="medalha ouro">🏆</div>'; res = '<b class="ouro-t">Campeão</b>'; }
    else if (lugar === 2) { med = '<div class="medalha prata">🥈</div>'; res = '<b class="prata-t">Vice-campeão</b>'; }
    else if (lugar === 3) { med = '<div class="medalha bronze">🥉</div>'; res = '<b class="bronze-t">3º lugar</b>'; }
    else if (lugar) { med = `<div class="medalha num">${lugar}º</div>`; res = `<b>${lugar}º lugar</b>`; }
    else if (resumo?.concluido) { med = '<div class="medalha">⚔️</div>'; res = '<b>Fora do pódio</b>'; }
    const data = Date.parse(resumo?.concluidaEm ?? resumo?.primeiroVisto);
    const sub = [
      `<span class="tag">${esc(NOME_MODO[modo] ?? modo)}</span>`,
      data ? new Date(data).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : '',
      (det?.participantes ?? resumo?.participantes) ? `${fmt(det?.participantes ?? resumo.participantes)} jogadores` : '',
      minhaSeed != null ? `sua seed: ${minhaSeed}` : '',
      resumo?.campeao && lugar !== 1 ? `campeão: <b>${esc(resumo.campeao)}</b>` : '',
    ].filter(Boolean).join('<span>·</span>');
    const atualizado = det?.atualizadoEm ? `<small>dados de ${new Date(det.atualizadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>` : '';
    return `<header class="topo">${med}<div><h1>${esc(nome)}</h1><div class="sub">${sub}</div></div><div class="resultado">${res}${atualizado}</div></header>`;
  }

  function pintar() {
    if (!resumo && !det) {
      $('conteudo').innerHTML = '<div class="cartao"><div class="aviso">Torneio não encontrado.</div></div>';
      return;
    }
    const rolagem = [...document.querySelectorAll('.chaves')].map((el) => el.scrollLeft);
    $('conteudo').innerHTML = htmlTopo() + htmlCampanha() + htmlChave();
    [...document.querySelectorAll('.chaves')].forEach((el, i) => { el.scrollLeft = rolagem[i] ?? 0; });
  }

  // ------------------------------------------------------------------ ações
  function toast(txt) {
    let t = $('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#1f1730;border:1px solid #3a2d55;padding:9px 16px;border-radius:10px;box-shadow:0 12px 30px #0008;font-size:13px;transition:opacity .2s;max-width:90vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = txt;
    t.style.opacity = '1';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.style.opacity = '0'; }, 3500);
  }

  async function buscar(partida) {
    buscando.set(partida, setTimeout(() => {
      buscando.delete(partida);
      if (!salvos.has(partida)) toast('O replay não chegou. Deixe o jogo aberto, com a gravação de replays ligada, e tente de novo.');
      pintar();
    }, 12000));
    pintar();
    await chrome.storage.local.set({ pkhPedidoFita: { modo, id: tid, partida, nome: resumo?.nome ?? null, numero: resumo?.numero ?? null, em: Date.now() } });
  }

  $('conteudo').addEventListener('click', (e) => {
    const a = e.target.closest('#abas button');
    if (a) { aba = a.dataset.a; limites.clear(); pintar(); return; }
    const mais = e.target.closest('[data-mais]');
    if (mais) { limites.set(mais.dataset.mais, (limites.get(mais.dataset.mais) ?? POR_COLUNA) + 200); pintar(); return; }
    const ass = e.target.closest('[data-assistir]');
    if (ass) { ir('player.html', { id: prefixoReplay + ass.dataset.assistir }); return; }
    const bus = e.target.closest('[data-buscar]');
    if (bus) buscar(bus.dataset.buscar);
  });
  $('conteudo').addEventListener('change', (e) => {
    if (e.target.id === 'corte') { corte = e.target.value; limites.clear(); pintar(); }
  });

  chrome.storage.onChanged?.addListener(async (mud, area) => {
    if (area !== 'local') return;
    if (mud.pkhIndice) {
      pkhIndice = mud.pkhIndice.newValue ?? [];
      salvos = new Set(pkhIndice.filter((m) => m.id.startsWith(prefixoReplay)).map((m) => m.id.slice(prefixoReplay.length)));
      for (const [p, timer] of buscando) if (salvos.has(p)) { clearTimeout(timer); buscando.delete(p); toast('Replay salvo ✓'); }
      pintar();
    }
    if (mud[`pkhTorneio:${chaveT}`] || mud.pkhTorneios) location.reload();
  });

  pintar();
})();
