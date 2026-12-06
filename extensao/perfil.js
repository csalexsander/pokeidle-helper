/* global PKH_CATEGORIAS, PKH_CASAS, pkhMetaDoReplay, pkhRotuloElo, pkhFormacoes, pkhTabuleiroHtml */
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
  $('linkSim').href = `simulador.html${sufixo ? `?${sufixo}` : ''}`;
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
  // perfil pronto da última vez (sem filtro): aparece na hora; o cálculo com as
  // partidas novas vem logo depois e substitui
  const PRONTO = 'pkhPerfilPronto';
  const telaSalva = (() => { try { return JSON.parse(localStorage.getItem('pkhPerfilTela') ?? '{}'); } catch { return {}; } })();
  const abasDe = (t) => `${t.abaFreg ?? 'jog'}|${t.abaCount ?? 'jog'}`;
  try {
    const { [PRONTO]: pronto } = await chrome.storage.local.get(PRONTO);
    if (pronto && !telaSalva.periodo && !telaSalva.modo && pronto.abas === abasDe(telaSalva)) {
      for (const id of ['nick', 'elo', 'avatar', 'resumo', 'conteudo']) $(id).innerHTML = pronto[id] ?? '';
      document.title = pronto.titulo ?? document.title;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    }
  } catch { /* ok */ }
  let salvarProntoT = null;
  const guardarPronto = () => {
    if ($('fPeriodo').value || $('fModo').value) return;
    clearTimeout(salvarProntoT);
    salvarProntoT = setTimeout(() => {
      const pronto = { abas: abasDe({ abaFreg, abaCount }), titulo: document.title };
      for (const id of ['nick', 'elo', 'avatar', 'resumo', 'conteudo']) pronto[id] = $(id).innerHTML;
      chrome.storage.local.set({ [PRONTO]: pronto }).catch(() => {});
    }, 1500);
  };

  let indice = await pkhLerIndice();
  let { pkhTorneios: torneiosSalvos = {} } = await chrome.storage.local.get('pkhTorneios');
  // índices de versões antigas não têm os sprites: refaz uma vez
  const velhos = indice.filter((m) => (m.versao ?? 0) < 6);
  if (velhos.length) {
    const regs = await chrome.storage.local.get(velhos.map((m) => `pkhRp:${m.id}`));
    indice = indice.map((m) => {
      const reg = (m.versao ?? 0) < 6 && regs[`pkhRp:${m.id}`];
      try { return reg ? pkhMetaDoReplay(reg) : m; } catch { return m; }
    });
    await pkhGravarIndice(indice);
  }
  const pksDoLado = (l) => l?.pks ?? (l?.pokemons ?? []).map((t) => ({ n: String(t).replace(/\s+Nv\s+[\d.,]+$/i, '').trim() }));

  // só partidas em que você jogou
  let minhas = [];
  function usarIndice(novo) {
    indice = novo;
    for (const m of indice) for (const l of m.lados ?? []) for (const p of pksDoLado(l)) if (p.sp && !spritePorNome.has(chave(p.n))) spritePorNome.set(chave(p.n), p.sp);
    minhas = indice.filter((m) => !m.importado && m.meuG != null && (m.lados ?? [])[m.meuG]);
    const modosUsados = new Set(minhas.map((m) => m.categoria));
    const atual = $('fModo').value;
    $('fModo').innerHTML = '<option value="">Todos os modos</option>' + Object.keys(PKH_CATEGORIAS)
      .filter((c) => modosUsados.has(c)).map((c) => `<option value="${c}">${esc(nomeCat(c))}</option>`).join('');
    $('fModo').value = modosUsados.has(atual) ? atual : '';
  }
  usarIndice(indice);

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
      const destaque = tipo === 'uso' ? `${x.v}V · ${x.d}D` : tipo === 'freguês' ? `<b class="verde">${wr}%</b> · ${x.v}V ${x.d}D` : `<b class="verm">${wr}%</b> · ${x.v}V ${x.d}D`;
      return `<div class="linha${jogador ? ' clica' : ''}" ${jogador ? `data-oponente="${esc(x.nome)}" title="Ver as partidas contra ${esc(x.nome)}"` : ''}>
        <span class="pos">${i + 1}</span>
        <span class="rosto">${rosto ? img(rosto) : `<span class="ini">${esc(iniciais(x.nome))}</span>`}</span>
        <span class="nome"><b>${esc(x.nome)}</b><span class="mini"><i style="width:${wr}%"></i></span></span>
        <span class="placar">${destaque}<small>${x.v + x.d} partida${x.v + x.d > 1 ? 's' : ''}${tipo === 'uso' ? ` · ${wr}%` : ''}</small></span>
      </div>`;
    }).join('')}</div>`;
  }

  // Rankings de fregueses e counters.
  // - Mínimo de partidas adaptável: com muita rotatividade (pouca repetição)
  //   o mínimo cai até 2 para a lista não ficar vazia; conforme você enfrenta
  //   os mesmos várias vezes, ele sobe (até 3% do total) e quem tem poucas
  //   partidas sai da lista.
  // - Ordem pela taxa "com margem de erro" (limite inferior de Wilson): 5 de 5
  //   fica acima de 2 de 2, e 100% com poucas partidas não domina.
  const TOP = 6;
  function wilson(sucessos, n) {
    if (!n) return 0;
    const z = 1.28;
    const p = sucessos / n;
    return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
  }
  function ranking(lista, total, lado) {
    const teto = Math.max(2, Math.ceil(total * 0.03));
    const candidatos = lista.filter((x) => (lado === 'v' ? x.v > x.d : x.d > x.v) && x.v + x.d >= 2);
    const jogos = candidatos.map((x) => x.v + x.d).sort((a, b) => b - a);
    const min = jogos.length >= TOP ? Math.max(2, Math.min(teto, jogos[TOP - 1])) : 2;
    const itens = candidatos.filter((x) => x.v + x.d >= min)
      .sort((a, b) => wilson(b[lado], b.v + b.d) - wilson(a[lado], a.v + a.d) || (b.v + b.d) - (a.v + a.d) || b.ultimo - a.ultimo)
      .slice(0, TOP);
    return { itens, min };
  }

  // Gráfico dos pontos no ranqueado: linha + um ponto por partida (verde/vermelho),
  // grade com 3 valores.
  // o ranqueado zera todo domingo 00:00 de Brasília (UTC−3, sem horário de verão)
  const BRT = 3 * 3_600_000;
  const DIA = 86_400_000;
  function inicioDaSemanaPvp(t) {
    const local = t - BRT;
    const dia = Math.floor(local / DIA) * DIA;
    const dow = new Date(dia).getUTCDay(); // 0 = domingo
    return dia - dow * DIA + BRT;
  }
  // as ranqueadas da semana mais recente que tenha ao menos 2 (a escada da semana)
  function semanaDoGrafico(lista) {
    const rk = lista.filter((m) => m.categoria === 'ranqueado' && typeof m.pontos === 'number');
    if (!rk.length) return { pts: [], atual: true };
    const ini = inicioDaSemanaPvp(quando(rk.at(-1)));
    const desta = rk.filter((m) => quando(m) >= ini);
    if (desta.length >= 2 || rk.length === desta.length) return { pts: desta, atual: ini === inicioDaSemanaPvp(Date.now()) };
    const iniAnt = inicioDaSemanaPvp(ini - 1);
    const anterior = rk.filter((m) => quando(m) >= iniAnt && quando(m) < ini);
    return anterior.length >= 2 ? { pts: anterior, atual: false, anterior: true } : { pts: desta, atual: true };
  }
  // uma linha por semana do ranqueado: pontos no fim, partidas, V–D, % e saldo
  function htmlSemanas(lista) {
    const rk = lista.filter((m) => m.categoria === 'ranqueado').sort((a, b) => quando(a) - quando(b));
    if (!rk.length) return '';
    const porSemana = new Map();
    for (const m of rk) {
      const ini = inicioDaSemanaPvp(quando(m));
      const w = porSemana.get(ini) ?? { ini, v: 0, d: 0, saldo: 0, temSaldo: false, fim: null };
      if (m.resultado === 'vitoria') w.v++; else if (m.resultado === 'derrota') w.d++;
      if (typeof m.delta === 'number') { w.saldo += m.delta; w.temSaldo = true; }
      if (typeof m.pontos === 'number') w.fim = m;
      porSemana.set(ini, w);
    }
    const dia = (t) => new Date(t + 12 * 3_600_000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
    const linhas = [...porSemana.values()].sort((a, b) => b.ini - a.ini).map((w) => {
      const n = w.v + w.d;
      const wr = n ? Math.round((w.v / n) * 100) : 0;
      return `<div class="semana">
        <span class="sd">${dia(w.ini)} – ${dia(w.ini + 6 * DIA)}</span>
        <span class="sp">${w.fim ? `<b>${fmt(w.fim.pontos)}</b> <small>${esc(pkhRotuloElo(w.fim.pontos, w.fim.posicao))}</small>` : '–'}</span>
        <span class="sn">${fmt(n)} <small>partidas</small></span>
        <span class="sv"><b class="verde">${w.v}</b>–<b class="verm">${w.d}</b></span>
        <span class="${wr >= 50 ? 'verde' : 'verm'}">${wr}%</span>
        <span class="${w.saldo >= 0 ? 'verde' : 'verm'}">${w.temSaldo ? `${w.saldo > 0 ? '+' : ''}${fmt(w.saldo)}` : ''}</span>
      </div>`;
    }).join('');
    return `<h2 class="sub2">Semanas <em>pontos no fim · partidas · V–D · vitórias · saldo</em></h2><div class="semanas">${linhas}</div>`;
  }
  function graficoElo(lista, largura) {
    // as últimas 60 ranqueadas, sem atravessar o reset de domingo
    const pts = semanaDoGrafico(lista).pts.slice(-60);
    if (pts.length < 2) return `<div class="vazio">${pts.length ? 'A escada zerou no domingo 00:00. O gráfico da semana aparece a partir da 2ª ranqueada.' : 'O gráfico aparece com duas ou mais partidas ranqueadas salvas.'}</div>`;
    const W = Math.max(260, Math.floor(largura || 600));
    const H = 240;
    const esq = 44;
    const dir = 46;
    const topo = 24;
    const base = 20;
    const ys = pts.map((m) => m.pontos);
    let min = Math.min(...ys);
    let max = Math.max(...ys);
    const folga = Math.max(4, Math.round((max - min) * 0.12));
    min -= folga;
    max += folga;
    const x = (i) => esq + (i / (pts.length - 1)) * (W - esq - dir);
    const y = (v) => topo + (1 - (v - min) / (max - min)) * (H - topo - base);
    const caminho = pts.map((m, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(m.pontos).toFixed(1)}`).join(' ');
    const grade = [max - folga, (max + min) / 2, min + folga].map((v) => `
      <line x1="${esq}" x2="${W - dir}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="gl"/>
      <text x="${esq - 8}" y="${(y(v) + 3.5).toFixed(1)}" class="gt" text-anchor="end">${fmt(Math.round(v))}</text>`).join('');
    // com muitas partidas as bolinhas viram um borrão: fica só a linha (o detalhe aparece no mouse)
    const pontos = pts.length > 90 ? '' : pts.map((m, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(m.pontos).toFixed(1)}" r="${pts.length > 40 ? 2 : 3}" class="${m.resultado === 'vitoria' ? 'pv' : 'pd'}"/>`).join('');
    const ult = pts.at(-1);
    const subiu = ult.pontos >= pts[0].pontos;
    const mesmoDia = new Date(quando(pts[0])).toDateString() === new Date(quando(pts.at(-1))).toDateString();
    const data = (m) => (mesmoDia
      ? new Date(quando(m)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : new Date(quando(m)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', ''));
    const alvos = pts.map((m, i) => {
      const larg = (W - esq - dir) / (pts.length - 1);
      return `<rect x="${(x(i) - larg / 2).toFixed(1)}" y="0" width="${larg.toFixed(1)}" height="${H}" data-i="${i}" class="alvo"/>`;
    }).join('');
    // marcadores de mudança de time/formação entre uma ranqueada e a seguinte
    // com muitas partidas, marcos colados viram um borrão: fica um a cada ~18 px,
    // dando preferência a mudança de time sobre a de só nível
    const todosMarcos = mudancasDeTime(pts);
    const xm0 = (mc) => (x(mc.i - 1) + x(mc.i)) / 2;
    const marcos = [];
    for (const mc of [...todosMarcos].sort((a, b) => (a.soNivel ? 1 : 0) - (b.soNivel ? 1 : 0))) {
      if (marcos.every((o) => Math.abs(xm0(o) - xm0(mc)) >= 18)) marcos.push(mc);
    }
    marcos.sort((a, b) => a.i - b.i);
    const htmlMarcos = marcos.map((mc, k) => {
      const xm = (x(mc.i - 1) + x(mc.i)) / 2;
      return `<g class="marco${mc.soNivel ? ' nivel' : ''}">
        <line x1="${xm.toFixed(1)}" x2="${xm.toFixed(1)}" y1="${topo - 6}" y2="${H - base}" class="ml"/>
        <path d="M${xm.toFixed(1)} ${topo - 16} l6 6 l-6 6 l-6 -6 Z" class="mi"/>
        <rect x="${(xm - 9).toFixed(1)}" y="${topo - 19}" width="18" height="18" data-marco="${k}" class="mh"/>
      </g>`;
    }).join('');
    graficoAtual = { pts, x, y, marcos };
    return `<div class="grafico">
      <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
        <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8b6cf0" stop-opacity=".35"/><stop offset="1" stop-color="#8b6cf0" stop-opacity="0"/></linearGradient></defs>
        ${grade}
        <path d="${caminho} L${x(pts.length - 1).toFixed(1)} ${H - base} L${esq} ${H - base} Z" fill="url(#g)"/>
        <path d="${caminho}" class="linha"/>
        ${pontos}
        <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(ult.pontos).toFixed(1)}" r="5.5" class="atual"/>
        <text x="${(x(pts.length - 1) + 9).toFixed(1)}" y="${(y(ult.pontos) + 4).toFixed(1)}" class="vt ${subiu ? 'sobe' : 'desce'}">${fmt(ult.pontos)}</text>
        <text x="${esq}" y="${H - 4}" class="gt">${data(pts[0])}</text>
        <text x="${W - dir}" y="${H - 4}" class="gt" text-anchor="end">${data(ult)}</text>
        <line class="mira" x1="0" x2="0" y1="${topo}" y2="${H - base}" style="display:none"/>
        ${alvos}
        ${htmlMarcos}
      </svg>
      <div class="dica-graf" hidden></div>
      ${marcos.length ? `<div class="leg-marco"><span><i></i>mudança no time</span><span><i class="az"></i>time mais forte (nível/HP)</span><span class="obs">passe o mouse para ver o que mudou e como foi antes e depois</span></div>` : ''}
    </div>`;
  }
  let graficoAtual = null;

  // Compara o seu time de uma partida com o da anterior: quem entrou, quem
  // saiu e quem mudou de casa. Para cada mudança, o desempenho até a próxima
  // (e no trecho de antes), para dar para ver se a subida foi a troca ou sorte.
  const NOME_FILEIRA = ['1ª fileira (frente)', '2ª fileira', '3ª fileira', '4ª fileira', '5ª fileira (fundo)'];
  // Compara o seu time de cada ranqueada com o da anterior, usando o que o
  // replay guarda de cada Pokémon: quem é (id), espécie, casa, habilidade,
  // nível e HP máximo.
  const nomeHab = (id) => (typeof PKH_PASSIVAS !== 'undefined' && PKH_PASSIVAS[id]?.nome) || id;
  function mudancasDeTime(pts) {
    const timeDe = (m) => pksDoLado(m.lados?.[m.meuG]).filter((p) => p.cs != null);
    const marcos = [];
    for (let i = 1; i < pts.length; i++) {
      const antes = timeDe(pts[i - 1]);
      const depois = timeDe(pts[i]);
      if (!antes.length || !depois.length) continue;
      // casa cada Pokémon de depois com o de antes: pelo id do Pokémon quando
      // o replay tem, senão pela espécie
      const comId = depois.every((p) => p.pid != null) && antes.every((p) => p.pid != null);
      const chaveP = (p) => (comId ? `id:${p.pid}` : `n:${p.n}`);
      const mapaA = new Map(antes.map((p) => [chaveP(p), p]));
      const mapaD = new Map(depois.map((p) => [chaveP(p), p]));
      const entrou = depois.filter((p) => !mapaA.has(chaveP(p)));
      const saiu = antes.filter((p) => !mapaD.has(chaveP(p)));
      const linhas = [];
      // mesma espécie trocando de Pokémon (outro indivíduo)
      for (const e of [...entrou]) {
        const k = saiu.findIndex((x) => x.n === e.n);
        if (k >= 0) {
          const s0 = saiu.splice(k, 1)[0];
          entrou.splice(entrou.indexOf(e), 1);
          linhas.push({ t: 'm', txt: `${e.n}: trocou por outro (Nv ${fmt(s0.nv ?? 0)} → ${fmt(e.nv ?? 0)})` });
        }
      }
      for (const p of entrou) linhas.push({ t: 'e', txt: `${p.n}${p.nv ? ` (Nv ${fmt(p.nv)})` : ''} entrou` });
      for (const p of saiu) linhas.push({ t: 's', txt: `${p.n} saiu` });
      for (const p of depois) {
        const a = mapaA.get(chaveP(p));
        if (!a) continue;
        if (a.cs !== p.cs) {
          const de = PKH_CASAS[a.cs]?.fileira;
          const para = PKH_CASAS[p.cs]?.fileira;
          linhas.push({ t: 'm', txt: de === para || de == null || para == null ? `${p.n} mudou de casa` : `${p.n}: ${NOME_FILEIRA[de]} → ${NOME_FILEIRA[para]}` });
        }
        if ((a.pas ?? null) !== (p.pas ?? null) && (a.pas || p.pas)) {
          linhas.push({ t: 'm', txt: `${p.n}: habilidade ${a.pas ? nomeHab(a.pas) : 'nenhuma'} → ${p.pas ? nomeHab(p.pas) : 'nenhuma'}` });
        }
        // nível ou HP que subiram bastante (o resto é o crescimento normal do idle)
        if (a.nv && p.nv && p.nv >= a.nv * 1.1 && p.nv - a.nv >= 5) linhas.push({ t: 'n', txt: `${p.n}: Nv ${fmt(a.nv)} → ${fmt(p.nv)}` });
        else if (a.hp && p.hp && p.hp >= a.hp * 1.1 && p.nv === a.nv) linhas.push({ t: 'n', txt: `${p.n}: HP ${fmt(a.hp)} → ${fmt(p.hp)}` });
      }
      if (linhas.length) marcos.push({ i, linhas, soNivel: linhas.every((l) => l.t === 'n') });
    }
    const trecho = (de, ate) => {
      const t = pts.slice(de, ate);
      const v = t.filter((m) => m.resultado === 'vitoria').length;
      const d = t.filter((m) => m.resultado === 'derrota').length;
      return { n: t.length, v, d, wr: v + d ? Math.round((v / (v + d)) * 100) : null, pts: t.reduce((s2, m) => s2 + (m.delta ?? 0), 0) };
    };
    marcos.forEach((mc, k) => {
      mc.depois = trecho(mc.i, marcos[k + 1]?.i ?? pts.length);
      mc.antes = trecho(marcos[k - 1]?.i ?? 0, mc.i);
      mc.quando = quando(pts[mc.i]);
    });
    return marcos;
  }
  function htmlMarco(mc) {
    const ico = { e: '＋', s: '−', m: '⇄', n: '↑' };
    const lista = mc.linhas.map((l) => `<div class="mud ${l.t}">${ico[l.t]} ${esc(l.txt)}</div>`).join('');
    const lin = (t, rot) => `<div class="tr"><span>${rot}</span><b class="${(t.wr ?? 0) >= 50 ? 'verde' : 'verm'}">${t.wr ?? '–'}${t.wr != null ? '%' : ''}</b><span>${t.v}V ${t.d}D</span><b class="${t.pts >= 0 ? 'verde' : 'verm'}">${t.pts > 0 ? '+' : ''}${fmt(t.pts)} pts</b></div>`;
    const dt = new Date(mc.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return `<div class="mt">${mc.soNivel ? 'Time mais forte' : 'Mudança no time'} · ${dt}</div>${lista}<div class="trechos">${lin(mc.antes, `Antes (${mc.antes.n})`)}${lin(mc.depois, `Depois (${mc.depois.n})`)}</div>`;
  }

  // ---- formações (comum.js)
  const formacoes = pkhFormacoes;
  const htmlTabuleiro = (time, grande) => pkhTabuleiroHtml(time, grande ? 'grande' : 'mini', img, esc);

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
    pintarConteudo();
    redesenharGrafico();
    ajustarUltimas();
    guardarPronto();
  }
  // o gráfico é desenhado na largura real do cartão (responsivo)
  function redesenharGrafico() {
    const box = $('graficoBox');
    if (!box) return;
    const w = box.clientWidth;
    if (w && Math.abs(w - (box.dataset.w ?? 0)) > 2) {
      box.dataset.w = w;
      box.innerHTML = graficoElo(filtradas(), w);
    }
  }

  function pintarConteudo() {
    const lista = filtradas();
    const tudo = placar(lista);
    const seq = sequencias(lista);
    const adv = porAdversario(lista);
    const recentes = [...minhas].sort((a, b) => quando(b) - quando(a));
    const ultimoRank = recentes.find((m) => m.categoria === 'ranqueado' && m.pontos != null);
    const nick = recentes.find((m) => m.meuNick)?.meuNick;
    const favorito = adv.meus.slice().sort((a, b) => (b.v + b.d) - (a.v + a.d))[0];

    $('nick').textContent = nick ?? 'Perfil de PvP';
    document.title = `${nick ? `${nick} · ` : ''}Perfil de PvP`;
    $('avatar').innerHTML = favorito ? img(favorito.nome) : `<span class="ini">${esc(iniciais(nick ?? '?'))}</span>`;
    $('elo').innerHTML = ultimoRank
      ? `<b>${esc(pkhRotuloElo(ultimoRank.pontos, ultimoRank.posicao))}</b>${fmt(ultimoRank.pontos)} pts${ultimoRank.posicao ? ` · #${fmt(ultimoRank.posicao)}` : ''}`
      : '<span>Jogue uma ranqueada para aparecer o seu elo</span>';

    if (!minhas.length) {
      $('resumo').innerHTML = '';
      $('conteudo').innerHTML = `<div class="cartao"><div class="vazio">Nenhuma partida sua salva ainda. Com a gravação de replays ligada, cada PvP que você jogar entra aqui.</div></div>`;
      return;
    }

    const freg = ranking(adv[abaFreg], tudo.n, 'v');
    const cont = ranking(adv[abaCount], tudo.n, 'd');
    const saldo = lista.reduce((s2, m) => s2 + (typeof m.delta === 'number' ? m.delta : 0), 0);
    const temPts = lista.some((m) => typeof m.delta === 'number');
    // resumo enxuto ao lado do nome
    $('resumo').innerHTML = `
      <div class="anel" style="--p:${tudo.wr ?? 0}"><i>${tudo.wr ?? '–'}${tudo.wr != null ? '%' : ''}</i></div>
      <div class="dado"><b><span class="verde">${fmt(tudo.v)}V</span> <span class="verm">${fmt(tudo.d)}D</span></b><small>${fmt(lista.length)} partidas</small></div>
      <div class="dado"><b class="${seq.tipo === 'vitoria' ? 'verde' : seq.tipo === 'derrota' ? 'verm' : ''}">${seq.atual ? `${seq.atual}${seq.tipo === 'vitoria' ? 'V' : 'D'} seguidas` : '–'}</b><small>melhor ${seq.melhor || 0}V · pior ${seq.pior || 0}D</small></div>
      ${temPts ? `<div class="dado"><b class="${saldo >= 0 ? 'verde' : 'verm'}">${saldo > 0 ? '+' : ''}${fmt(saldo)} pts</b><small>saldo no ranqueado</small></div>` : ''}`;

    const porModo = Object.keys(PKH_CATEGORIAS).map((c) => [c, placar(lista.filter((m) => m.categoria === c))]).filter(([, p]) => p.n);
    const forms = formacoes(lista);
    const atual = formacoes(recentes.slice(0, 1))[0] ?? null;
    const statAtual = atual ? forms.find((f) => f.chave === atual.chave) : null;
    const listaForms = forms.sort((a, b) => b.n - a.n || b.ultimo - a.ultimo).slice(0, 5);
    const linhaForm = (f) => {
      const wr = f.v + f.d ? Math.round((f.v / (f.v + f.d)) * 100) : 0;
      return `<div class="form${atual && f.chave === atual.chave ? ' atual' : ''}" data-form="${esc(f.chave)}" title="Abrir a formação">
        ${htmlTabuleiro(f.time)}
        <div class="nomes">${f.time.slice().sort((a, b) => a.cs - b.cs).map((p) => esc(p.n)).join(' · ')}</div>
        <div class="nums">
          <span><b>${f.n}</b><small>partida${f.n > 1 ? 's' : ''}</small></span>
          <span><b class="${wr >= 50 ? 'verde' : 'verm'}">${wr}%</b><small>vitórias</small></span>
          <span><b class="${f.pts >= 0 ? 'verde' : 'verm'}">${f.temPts ? `${f.pts > 0 ? '+' : ''}${fmt(f.pts)}` : '–'}</b><small>pontos</small></span>
        </div>
      </div>`;
    };

    $('conteudo').innerHTML = `
      <div class="grade topo2">
        <div class="cartao">
          <h2>Pontos no ranqueado <em>${(() => { const sg = semanaDoGrafico(lista); const n = Math.min(60, sg.pts.length); return `últimas ${n} ranqueada${n === 1 ? '' : 's'}${sg.anterior ? ' da semana passada' : sg.pts.length <= 60 ? ' desde o reset' : ''} · zera domingo 00:00`; })()}</em></h2>
          <div id="graficoBox">${graficoElo(lista, 600)}</div>
          <h2 class="sub2">Por modo</h2>
          ${porModo.map(([c, p]) => `<div class="modo"><span>${esc(nomeCat(c))}</span><span class="barra"><i style="width:${p.wr}%"></i></span><small><b class="verde">${p.v}</b>–<b class="verm">${p.d}</b> · ${p.wr}%</small></div>`).join('')}
          <h2 class="sub2">Últimas partidas</h2>
          <div class="ultimas" id="ultimas">${lista.slice(-25).reverse().map(htmlPartida).join('')}</div>
          <button class="ver-mais" data-ver-mais>Ver mais partidas →</button>
        </div>

        <div class="cartao">
          <h2>Time atual <em>da sua última partida</em></h2>
          ${atual ? `<div class="atual-box">${htmlTabuleiro(atual.time, true)}
            <div class="atual-info">
              ${atual.time.slice().sort((a, b) => a.cs - b.cs).map((p) => `<div class="pkl">${img(p.n, p.sp)}<span>${esc(p.n)}</span><small>${p.nv ? `Nv ${fmt(p.nv)}` : ''}</small></div>`).join('')}
              ${statAtual ? `<div class="mini-res">${statAtual.n} partida${statAtual.n > 1 ? 's' : ''} com ela · <b class="${statAtual.v >= statAtual.d ? 'verde' : 'verm'}">${statAtual.v + statAtual.d ? Math.round((statAtual.v / (statAtual.v + statAtual.d)) * 100) : 0}%</b></div>` : ''}
            </div></div>` : '<div class="vazio">Sem formação nos replays salvos.</div>'}
          <h2 class="sub2">Formações usadas <em>${forms.length} diferentes</em></h2>
          <div class="forms">${listaForms.map(linhaForm).join('') || '<div class="vazio">—</div>'}</div>
          ${forms.length > listaForms.length ? `<button class="ver-mais ver-forms" data-ver-forms>Ver todas as ${forms.length} formações →</button>` : ''}
        </div>

        <div class="cartao">
          <h2>Seus Pokémon mais usados</h2>
          ${htmlRank(adv.meus.slice().sort((a, b) => (b.v + b.d) - (a.v + a.d) || b.v - a.v).slice(0, 6), { tipo: 'uso', vazio: '—' })}
        </div>

        <div class="cartao">
          <h2>🏆 Últimos torneios</h2>
          ${htmlTorneios()}
        </div>

        <div class="cartao">
          <h2>🍖 Maiores fregueses <em>maior % de vitórias · mín. ${freg.min} partidas</em>
            <span class="seg" data-aba="freg"><button data-v="jog" class="${abaFreg === 'jog' ? 'on' : ''}">Jogadores</button><button data-v="pks" class="${abaFreg === 'pks' ? 'on' : ''}">Pokémon</button></span></h2>
          ${htmlRank(freg.itens, { tipo: 'freguês', jogador: abaFreg === 'jog', vazio: 'Ninguém acima de 50% com 2+ partidas nesse filtro.' })}
        </div>

        <div class="cartao">
          <h2>🛡️ Maiores counters <em>menor % de vitórias · mín. ${cont.min} partidas</em>
            <span class="seg" data-aba="count"><button data-v="jog" class="${abaCount === 'jog' ? 'on' : ''}">Jogadores</button><button data-v="pks" class="${abaCount === 'pks' ? 'on' : ''}">Pokémon</button></span></h2>
          ${htmlRank(cont.itens, { tipo: 'counter', jogador: abaCount === 'jog', vazio: 'Ninguém abaixo de 50% com 2+ partidas nesse filtro. 👏' })}
        </div>
      </div>
      ${(() => { const h = htmlSemanas(lista); return h ? `<div class="cartao semanas-cartao">${h.replace('<h2 class="sub2">', '<h2>')}</div>` : ''; })()}`;
  }

  // uma linha de "Últimas partidas"
  function htmlPartida(m) {
    const c = m.resultado === 'vitoria' ? 'v' : m.resultado === 'derrota' ? 'd' : 'n';
    const outro = m.lados?.[1 - m.meuG];
    const time = pksDoLado(outro).slice(0, 5);
    const ms = Date.now() - quando(m);
    const ha = ms < 36e5 ? `há ${Math.max(1, Math.round(ms / 6e4))} min` : ms < 864e5 ? `há ${Math.round(ms / 36e5)} h` : new Date(quando(m)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
    const pts = typeof m.delta === 'number' ? `<b class="${m.delta >= 0 ? 'verde' : 'verm'}">${m.delta > 0 ? '+' : ''}${m.delta}</b>` : '<b class="mudo">–</b>';
    return `<div class="up ${c}" data-id="${esc(m.id)}" title="Assistir">
      <span class="r">${c === 'v' ? 'V' : c === 'd' ? 'D' : '·'}</span>
      <span class="q"><b>${esc(m.oponente ?? '?')}</b><small>${esc(nomeCat(m.categoria))} · ${ha}</small></span>
      <span class="t">${time.map((p) => `<span title="${esc(p.n)}">${img(p.n, p.sp)}</span>`).join('')}</span>
      <span class="p">${pts}</span>
    </div>`;
  }

  // a lista de últimas partidas vai até a altura do cartão da direita
  function ajustarUltimas() {
    const box = $('ultimas');
    if (!box) return;
    // volta a lista inteira antes de medir (a janela pode ter crescido)
    if (box.dataset.todas == null) box.dataset.todas = box.innerHTML;
    else box.innerHTML = box.dataset.todas;
    const esq = box.closest('.cartao');
    const dir = esq.nextElementSibling;
    if (!dir || getComputedStyle(esq.parentElement).gridTemplateColumns.split(' ').length < 2) {
      while (box.children.length > 8) box.lastElementChild.remove();
      return;
    }
    // mede as duas colunas sem o "esticar" da grade
    esq.style.alignSelf = 'start';
    dir.style.alignSelf = 'start';
    const alvo = dir.offsetHeight;
    while (box.children.length > 1 && esq.offsetHeight > alvo) box.lastElementChild.remove();
    esq.style.alignSelf = '';
    dir.style.alignSelf = '';
  }


  // dica do gráfico ao passar o mouse
  $('conteudo').addEventListener('mousemove', (e) => {
    const alvo = e.target.closest?.('rect.alvo');
    const caixa = document.querySelector('.dica-graf');
    const mira = document.querySelector('.mira');
    if (!caixa || !graficoAtual) return;
    const marco = e.target.closest?.('rect[data-marco]');
    if (marco) {
      const mc = graficoAtual.marcos[Number(marco.dataset.marco)];
      caixa.innerHTML = htmlMarco(mc);
      caixa.classList.add('larga');
      const svgEl = marco.ownerSVGElement;
      const graf = svgEl.parentElement.getBoundingClientRect();
      const r = marco.getBoundingClientRect();
      caixa.hidden = false;
      const larg = caixa.offsetWidth;
      caixa.style.left = `${Math.min(Math.max(r.left - graf.left + r.width / 2 - larg / 2, 0), graf.width - larg)}px`;
      caixa.style.top = `${r.bottom - graf.top + 6}px`;
      if (mira) mira.style.display = 'none';
      return;
    }
    caixa.classList.remove('larga');
    if (!alvo) { caixa.hidden = true; if (mira) mira.style.display = 'none'; return; }
    const i = Number(alvo.dataset.i);
    const m = graficoAtual.pts[i];
    const dt = new Date(quando(m)).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    caixa.innerHTML = `<b class="${m.resultado === 'vitoria' ? 'verde' : 'verm'}">${m.resultado === 'vitoria' ? 'Vitória' : 'Derrota'}${typeof m.delta === 'number' ? ` ${m.delta > 0 ? '+' : ''}${m.delta}` : ''}</b> vs ${esc(m.oponente ?? '?')}<br><span>${fmt(m.pontos)} pts · ${dt}</span>`;
    const svg = alvo.ownerSVGElement.getBoundingClientRect();
    const graf = alvo.ownerSVGElement.parentElement.getBoundingClientRect();
    const px = graficoAtual.x(i) * (svg.width / alvo.ownerSVGElement.viewBox.baseVal.width);
    caixa.style.left = `${Math.min(Math.max(px + (svg.left - graf.left) - 70, 0), graf.width - 150)}px`;
    caixa.style.top = `${graficoAtual.y(m.pontos) - 58}px`;
    caixa.hidden = false;
    if (mira) { mira.style.display = ''; mira.setAttribute('x1', graficoAtual.x(i)); mira.setAttribute('x2', graficoAtual.x(i)); }
  });
  $('conteudo').addEventListener('click', (e) => {
    const ponto = e.target.closest?.('rect.alvo');
    if (ponto && graficoAtual) { ir('player.html', { id: graficoAtual.pts[Number(ponto.dataset.i)].id }); }
  });
  let redesenho = null;
  window.addEventListener('resize', () => {
    clearTimeout(redesenho);
    redesenho = setTimeout(() => { redesenharGrafico(); ajustarUltimas(); }, 120);
  });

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
    if (e.target.closest('[data-ver-mais]')) return ir('replays.html');
    if (e.target.closest('[data-ver-forms]')) return ir('formacoes.html', { ...($('fPeriodo').value ? { periodo: $('fPeriodo').value } : {}), ...($('fModo').value ? { modo: $('fModo').value } : {}) });
    const up = e.target.closest('.up[data-id]');
    if (up) return ir('player.html', { id: up.dataset.id });
    const form = e.target.closest('[data-form]');
    if (form) return ir('formacao.html', { f: form.dataset.form });

  });
  $('fPeriodo').addEventListener('change', pintar);
  $('fModo').addEventListener('change', pintar);
  // partida nova ou torneio atualizado: refaz a tela no lugar, sem recarregar
  // a página (mantém abas, filtros e a rolagem)
  const refazer = () => {
    const rolagem = window.scrollY;
    const box = $('graficoBox');
    if (box) delete box.dataset.w;
    pintar();
    window.scrollTo(0, rolagem);
  };
  pkhOuvirIndice((lista) => { usarIndice(lista); refazer(); });
  chrome.storage.onChanged?.addListener((mud, area) => {
    if (area !== 'local' || !mud.pkhTorneios) return;
    torneiosSalvos = mud.pkhTorneios.newValue ?? {};
    refazer();
  });

  // lembra abas e filtros entre aberturas da página
  const LEMBRAR = 'pkhPerfilTela';
  try {
    const t = JSON.parse(localStorage.getItem(LEMBRAR) ?? '{}');
    if (t.abaFreg) abaFreg = t.abaFreg;
    if (t.abaCount) abaCount = t.abaCount;
    if (t.periodo != null) $('fPeriodo').value = t.periodo;
    if (t.modo && [...$('fModo').options].some((o) => o.value === t.modo)) $('fModo').value = t.modo;
  } catch { /* ok */ }
  const guardarTela = () => {
    try { localStorage.setItem(LEMBRAR, JSON.stringify({ abaFreg, abaCount, periodo: $('fPeriodo').value, modo: $('fModo').value })); } catch { /* ok */ }
  };
  for (const id of ['fPeriodo', 'fModo']) $(id).addEventListener('change', guardarTela);
  $('conteudo').addEventListener('click', (e) => { if (e.target.closest('.seg[data-aba] button')) guardarTela(); });

  pintar();
})();
