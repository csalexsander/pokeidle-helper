// Player de replays próprio da extensão. Não usa nada do jogo: lê o replay
// salvo (atores, golpes e quadros) e desenha tudo num <canvas>.
/* global PKH_CATEGORIAS, PKH_PASSIVAS, pkhAnalisar, pkhFmtTempo, pkhRank, pkhRotuloElo, pkhEstimarElo, pkhObservacoes, pkhUrlSprite */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');

  const COR_LADO = ['#4fb3ff', '#ff7a4d'];
  const COR_TIPO = {
    NORMAL: '#9fa19f', FIRE: '#e62829', WATER: '#2980ef', GRASS: '#3fa129', ELECTRIC: '#fac000',
    ICE: '#3dcef3', FIGHTING: '#ff8000', POISON: '#9141cb', GROUND: '#915121', FLYING: '#81b9ef',
    PSYCHIC: '#ef4179', BUG: '#91a119', ROCK: '#afa981', GHOST: '#704170', DRAGON: '#5060e1',
    DARK: '#624d4e', STEEL: '#60a1b8', FAIRY: '#ef70ef',
  };
  const NOME_TIPO = {
    NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico', ICE: 'Gelo',
    FIGHTING: 'Lutador', POISON: 'Veneno', GROUND: 'Terra', FLYING: 'Voador', PSYCHIC: 'Psíquico', BUG: 'Inseto',
    ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão', DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada',
  };
  const VELOCIDADES = [0.5, 1, 2, 4, 8];
  const MS_TIRO = 450; // duração da animação de um golpe
  const MS_NUMERO = 1000; // duração do número de dano

  // ---------------------------------------------------------------- carregar
  const qs = new URLSearchParams(location.search);
  const id = qs.get('id');
  // simulação feita no simulador (não é um replay salvo)
  const ehSim = qs.has('sim');
  const lerSim = async () => {
    try { const r = (await chrome.storage.session.get('pkhSimRp')).pkhSimRp; if (r) return r; } catch { /* sem session */ }
    return (await chrome.storage.local.get('pkhSimRp')).pkhSimRp ?? null;
  };
  const reg = ehSim ? await lerSim() : id ? (await chrome.storage.local.get(`pkhRp:${id}`))[`pkhRp:${id}`] : null;
  if (!reg?.replay?.atores) {
    $('grade').innerHTML = '<div class="erro">Replay não encontrado. Ele pode ter sido apagado.</div>';
    return;
  }

  const rep = reg.replay;
  const golpes = Array.isArray(rep.golpes) ? rep.golpes : [];
  const quadros = (rep.quadros ?? []).slice().sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  const duracao = Math.max(rep.dur ?? 0, (quadros.at(-1)?.t ?? 0) + 500);
  const analise = pkhAnalisar(reg);
  const meuG = analise.meuG;

  // cabeçalho
  if (ehSim) $('linkReplays')?.remove();
  const nomeCat = ehSim ? 'Simulação' : PKH_CATEGORIAS[reg.categoria]?.nome ?? reg.categoria;
  const nomeLado = (g) => {
    const nicks = analise.lados[g]?.nicks ?? [];
    return (nicks.join(', ') || (g === 0 ? 'Lado A' : 'Lado B')) + (meuG === g ? ' (você)' : '');
  };
  $('titulo').textContent = `${nomeCat}: ${nomeLado(0)} × ${nomeLado(1)}`;
  document.title = `${$('titulo').textContent} · Replay`;
  if (analise.resultado === 'vitoria') { $('resultado').textContent = 'Vitória'; $('resultado').className = 'res vitoria'; }
  else if (analise.resultado === 'derrota') { $('resultado').textContent = 'Derrota'; $('resultado').className = 'res derrota'; }
  // pontos ganhos/perdidos (só quando a partida vale pontos)
  const meta = reg.meta ?? {};
  if (typeof meta.delta === 'number') {
    const d = meta.delta;
    const de = meta.antes != null && meta.pontos != null ? ` <span class="mudo">(${num(meta.antes)} → ${num(meta.pontos)})</span>` : '';
    $('pontos').innerHTML = `<span class="${d >= 0 ? 'vitoria' : 'derrota'}">${d >= 0 ? '+' : ''}${d} pts</span>${de}`;
  }

  // elo e pontos de cada lado, ao lado do nome.
  // O replay do ranqueado traz os seus pontos e a sua colocação (meta.posicao),
  // então o seu elo sai exato. Do oponente vêm só os pontos.
  function eloDoLado(g) {
    if (meuG == null) return null;
    if (g === meuG) {
      if (meta.pontos == null) return null;
      const r = pkhRank(meta.pontos, meta.posicao);
      return {
        elo: pkhRotuloElo(meta.pontos, meta.posicao),
        pontos: meta.pontos,
        posicao: meta.posicao ?? null,
        dica: r.aguardandoVaga ? `Aguardando vaga no Mestre: faltam ${num(r.faltam)} posições` : '',
      };
    }
    const pts = meta.oponente?.pontos;
    if (pts == null) return null;
    if (pts < 1500) return { elo: pkhRotuloElo(pts), pontos: pts, dica: '' };
    // a colocação do oponente não vem no replay: estima pelas suas partidas
    const est = pkhEstimarElo(pts, refsDeElo);
    let dica = 'O replay não traz a colocação do oponente; o elo foi estimado pelos pontos dele comparados com os seus.';
    if (est?.posicaoEstimada) dica += ` Posição estimada: ~#${num(est.posicaoEstimada)}.`;
    if (est && !est.certo) dica += ' Pode variar porque ele está perto de um corte de vaga.';
    const aprox = est && !est.certo && est.posicaoEstimada ? '~' : '';
    return { elo: est ? `${aprox}${est.rotulo}` : pkhRotuloElo(pts), pontos: pts, posicao: null, dica };
  }

  // referências para estimar o elo do oponente: esta partida + suas outras
  // partidas ranqueadas de até 3 dias antes/depois (pontos e posição mudam com o tempo)
  const refsDeElo = [];
  if (meta.pontos != null && meta.posicao) refsDeElo.push({ pontos: meta.pontos, posicao: meta.posicao });
  if (meta.antes != null && meta.posicao) refsDeElo.push({ pontos: meta.antes, posicao: meta.posicao });
  try {
    const { pkhIndice = [] } = await chrome.storage.local.get('pkhIndice');
    const quando = Date.parse(meta.criadoEm ?? reg.salvoEm ?? '') || Date.now();
    for (const m of pkhIndice) {
      if (m.id === reg.id || m.categoria !== 'ranqueado' || !m.posicao || m.pontos == null) continue;
      const t = Date.parse(m.criadoEm ?? m.salvoEm ?? '');
      if (Number.isFinite(t) && Math.abs(t - quando) <= 3 * 86400000) refsDeElo.push({ pontos: m.pontos, posicao: m.posicao });
    }
  } catch { /* sem índice: usa só esta partida */ }

  // ---------------------------------------------------------------- posições e limites do campo
  const posInicial = new Map();
  const ini = Array.isArray(rep.inicio) ? rep.inicio : [];
  for (let i = 0; i + 2 < ini.length; i += 3) posInicial.set(ini[i], { c: ini[i + 1], r: ini[i + 2] });

  // ---- tabuleiro de PvP: as mesmas casas do jogo (shared/pvp-tabuleiro.mjs)
  // Cada lado tem 30 casas em 5 fileiras; o lado de cima é o de baixo girado
  // em torno do centro da arena (cx → 29 - cx, cy → 25 - cy).
  const GIRO = { cx: 29, cy: 25 };
  const FILEIRAS = [
    { cy: 13, de: 12, ate: 17 },
    { cy: 14, de: 11, ate: 18 },
    { cy: 15, de: 11, ate: 18 },
    { cy: 16, de: 13, ate: 16 },
    { cy: 17, de: 13, ate: 16 },
  ];
  const TREINADOR_BAIXO = { cx: 15, cy: 18 };
  const CASAS = [];
  FILEIRAS.forEach((f, fileira) => {
    for (let cx = f.de; cx <= f.ate; cx++) CASAS.push({ casa: CASAS.length, fileira, coluna: cx - f.de, cx, cy: f.cy });
  });
  const girar = (c, r) => ({ c: GIRO.cx - c, r: GIRO.cy - r });
  const ehTabuleiro = !!rep.tabuleiro;
  // quem assiste fica sempre embaixo, como no jogo
  const virarVista = ehTabuleiro && meuG === 1;
  const naVista = (p) => (virarVista ? girar(p.c, p.r) : p);

  // casas no mapa (coordenadas do jogo) -> { lado, fileira, coluna }
  const casaDoMapa = new Map();
  for (const k of CASAS) {
    casaDoMapa.set(`${k.cx},${k.cy}`, { lado: 0, ...k });
    const g = girar(k.cx, k.cy);
    casaDoMapa.set(`${g.c},${g.r}`, { lado: 1, ...k });
  }

  // enquadramento (em casas, já na vista)
  let quadroVista;
  if (ehTabuleiro) {
    // mesma área que o player do jogo mostra: as casas e os dois treinadores
    const meio = { x: GIRO.cx / 2 + 0.5, y: GIRO.cy / 2 + 0.5 };
    const cols = CASAS.map((k) => k.cx);
    const meiaLargura = Math.max(meio.x - Math.min(...cols), Math.max(...cols) + 1 - meio.x) + 0.5;
    const tCima = girar(TREINADOR_BAIXO.cx, TREINADOR_BAIXO.cy);
    quadroVista = { x0: meio.x - meiaLargura, x1: meio.x + meiaLargura, y0: tCima.r - 0.7, y1: TREINADOR_BAIXO.cy + 1.15 };
  } else {
    // outros replays (sem tabuleiro): enquadra onde os Pokémon andaram
    const lim = { c0: Infinity, c1: -Infinity, r0: Infinity, r1: -Infinity };
    const incluir = (c, r) => {
      lim.c0 = Math.min(lim.c0, c); lim.c1 = Math.max(lim.c1, c);
      lim.r0 = Math.min(lim.r0, r); lim.r1 = Math.max(lim.r1, r);
    };
    const ehTreinador = new Set(rep.atores.filter((x) => x.tr).map((x) => x.s));
    for (const [sl, p] of posInicial) if (!ehTreinador.has(sl)) incluir(p.c, p.r);
    for (const q of quadros) {
      for (let i = 0; Array.isArray(q.p) && i + 2 < q.p.length; i += 3) if (!ehTreinador.has(q.p[i])) incluir(q.p[i + 1], q.p[i + 2]);
    }
    if (!Number.isFinite(lim.c0)) Object.assign(lim, { c0: 0, c1: 10, r0: 0, r1: 10 });
    quadroVista = { x0: lim.c0 - 1, x1: lim.c1 + 2, y0: lim.r0 - 1, y1: lim.r1 + 2 };
    const ajustar = (a, b, n) => {
      const falta = n - (quadroVista[b] - quadroVista[a]);
      if (falta > 0) { quadroVista[a] -= falta / 2; quadroVista[b] += falta / 2; }
    };
    ajustar('x0', 'x1', 9);
    ajustar('y0', 'y1', 7);
  }

  // ---------------------------------------------------------------- estado da reprodução
  let est; // slot -> ator em cena
  let idx; // próximo quadro a aplicar
  let efeitos; // golpes recentes (para desenhar)
  let registro; // linhas do registro
  let aplicadoAte;

  function reiniciar() {
    est = new Map();
    for (const a of rep.atores) {
      const p = posInicial.get(a.s) ?? { c: (quadroVista.x0 + quadroVista.x1) / 2, r: (quadroVista.y0 + quadroVista.y1) / 2 };
      est.set(a.s, {
        a,
        treinador: !!a.tr,
        g: a.g,
        de: { ...p }, para: { ...p }, t0: 0, ms: a.ms ?? rep.passoMs ?? 250,
        hp: a.hp ?? a.mhp ?? 0,
        hpMax: a.mhp ?? a.hp ?? 1,
        morto: false, fora: false,
        dano: 0, abates: 0,
        tipo: null, // tipo do primeiro golpe (para a cor)
        status: new Map(), // passivas ativas nele: id -> até quando (ms)
      });
    }
    idx = 0;
    efeitos = [];
    registro = [];
    aplicadoAte = -1;
  }

  const posEm = (e, t) => {
    const k = Math.max(0, Math.min(1, (t - e.t0) / Math.max(1, e.ms)));
    return { c: e.de.c + (e.para.c - e.de.c) * k, r: e.de.r + (e.para.r - e.de.r) * k };
  };

  function aplicar(q) {
    const t = q.t ?? 0;
    for (let i = 0; Array.isArray(q.p) && i + 2 < q.p.length; i += 3) {
      const e = est.get(q.p[i]);
      if (!e) continue;
      e.de = posEm(e, t);
      e.para = { c: q.p[i + 1], r: q.p[i + 2] };
      e.t0 = t;
    }
    for (let i = 0; Array.isArray(q.a) && i + 5 < q.a.length; i += 6) {
      const [de, para, gi, dano, ef100] = q.a.slice(i, i + 5);
      const g = golpes[gi] ?? {};
      const atk = est.get(de);
      const alvo = est.get(para);
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (atk) {
        atk.tipo ??= g.t ?? null;
        atk.dano += util;
      }
      const ef = (Number(ef100) || 0) / 100;
      efeitos.push({ kind: 'golpe', t, de, para, dano, ef, tipo: g.t, golpe: g.n });
      // todo golpe entra no registro
      if (atk) {
        const efTxt = ef === 0 ? ' · sem efeito' : ef > 1 ? ` · super efetivo (${+ef.toFixed(2)}×)` : ef < 1 ? ` · pouco efetivo (${+ef.toFixed(2)}×)` : '';
        const pct = alvo?.hpMax ? ` (${Math.round((util / alvo.hpMax) * 100)}% do HP)` : '';
        const sobra = alvo && dano > util ? `, ${num(dano)} no total` : '';
        registro.push({
          t,
          tipo: 'golpe',
          g: atk.g,
          // Z-move e golpes de 600 sempre aparecem, mesmo quando batem pouco
          grande: !!(alvo?.hpMax && util >= alvo.hpMax * 0.4) || (g.pw ?? 0) >= 600 || /^Z-Move/.test(g.n ?? ''),
          txt: `${atk.a.n} → ${alvo?.a.n ?? '?'}: ${g.n ?? 'golpe'}${g.t ? ` [${NOME_TIPO[g.t] ?? g.t}]` : ''} · ${num(util)} de dano${sobra}${pct}${efTxt}`,
        });
      }
      if (alvo) alvo.hp = Math.max(0, alvo.hp - util);
    }
    // ---- habilidades (passivas)
    const tabPas = Array.isArray(rep.pas) ? rep.pas : [];
    const infoPas = (i) => {
      const id = tabPas[i]?.id;
      return { id, ...(PKH_PASSIVAS[id] ?? { nome: tabPas[i]?.n ?? id ?? 'habilidade', icone: '✦', tipo: tabPas[i]?.t }) };
    };
    const nomeAtor = (s) => est.get(s)?.a.n ?? '?';
    // golpe dado confuso: [confuso, vítima, golpe, dano, ef×100, stab, …]
    for (let i = 0; Array.isArray(q.cf) && i + 6 < q.cf.length; i += 7) {
      const [de, para, gi, dano, ef100] = q.cf.slice(i, i + 5);
      const g = golpes[gi] ?? {};
      const atk = est.get(de);
      const alvo = est.get(para);
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (alvo) alvo.hp = Math.max(0, alvo.hp - util);
      if (atk && alvo && alvo.g !== atk.g) atk.dano += util;
      efeitos.push({ kind: 'confuso', t, de, para, dano, ef: (Number(ef100) || 0) / 100, tipo: g.t, golpe: g.n });
      efeitos.push({ kind: 'texto', t, para: de, txt: '💫 confuso', cor: '#ef4179' });
      registro.push({ t, tipo: 'habilidade', g: atk?.g, txt: `💫 ${nomeAtor(de)} atacou confuso ${nomeAtor(para)}${alvo && atk && alvo.g === atk.g ? ' (aliado!)' : ''}: ${g.n ?? 'golpe'} · ${num(util)} de dano` });
    }
    // dano de passiva: [fonte, alvo, passiva, dano]
    for (let i = 0; Array.isArray(q.pd) && i + 3 < q.pd.length; i += 4) {
      const [de, para, pi, dano] = q.pd.slice(i, i + 4);
      const info = infoPas(pi);
      const fonte = est.get(de);
      const alvo = est.get(para);
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (alvo) alvo.hp = Math.max(0, alvo.hp - util);
      if (fonte && fonte !== alvo) fonte.dano += util;
      efeitos.push({ kind: 'passiva', t, para, dano: util, icone: info.icone, tipo: info.tipo });
      registro.push({ t, tipo: 'habilidade', g: fonte?.g, txt: `${info.icone} ${info.nome} de ${nomeAtor(de)} → ${nomeAtor(para)} · ${num(util)} de dano` });
    }
    // cura de passiva: [fonte, alvo, passiva, cura]
    for (let i = 0; Array.isArray(q.cu) && i + 3 < q.cu.length; i += 4) {
      const [de, para, pi, cura] = q.cu.slice(i, i + 4);
      const info = infoPas(pi);
      efeitos.push({ kind: 'cura', t, para, dano: cura, icone: info.icone });
      registro.push({ t, tipo: 'habilidade', g: est.get(para)?.g, txt: `${info.icone} ${info.nome}: ${nomeAtor(para)} curou ${num(cura)}${de !== para ? ` (de ${nomeAtor(de)})` : ''}` });
    }
    // esquiva: [atacante, quem esquivou, …]
    for (let i = 0; Array.isArray(q.ds) && i + 2 < q.ds.length; i += 3) {
      efeitos.push({ kind: 'texto', t, para: q.ds[i + 1], txt: '🕳️ esquivou', cor: '#d9a65a' });
      registro.push({ t, tipo: 'habilidade', g: est.get(q.ds[i + 1])?.g, txt: `🕳️ ${nomeAtor(q.ds[i + 1])} esquivou do golpe de ${nomeAtor(q.ds[i])}` });
    }
    // golpe que falhou (paralisia): [atacante, …]
    for (let i = 0; Array.isArray(q.fl) && i + 2 < q.fl.length; i += 3) {
      efeitos.push({ kind: 'texto', t, para: q.fl[i], txt: '🌩️ falhou', cor: '#fac000' });
      registro.push({ t, tipo: 'habilidade', g: est.get(q.fl[i])?.g, txt: `🌩️ ${nomeAtor(q.fl[i])} falhou o golpe (paralisado)` });
    }
    // ativação: [dono, passiva, alvo]
    for (let i = 0; Array.isArray(q.pv) && i + 2 < q.pv.length; i += 3) {
      const info = infoPas(q.pv[i + 1]);
      const alvo = q.pv[i + 2];
      efeitos.push({ kind: 'texto', t, para: q.pv[i], txt: `${info.icone} ${info.nome}`, cor: COR_TIPO[info.tipo] ?? '#fff' });
      registro.push({ t, tipo: 'habilidade', g: est.get(q.pv[i])?.g, txt: `${info.icone} ${nomeAtor(q.pv[i])} usou ${info.nome}${alvo && alvo !== q.pv[i] && est.get(alvo) ? ` em ${nomeAtor(alvo)}` : ''}` });
    }
    // estados: [slot, passiva, duração ms] (-1 = sem prazo, 0 = acabou)
    for (let i = 0; Array.isArray(q.st) && i + 2 < q.st.length; i += 3) {
      const e = est.get(q.st[i]);
      const info = infoPas(q.st[i + 1]);
      if (!e || !info.id) continue;
      const dur = Number(q.st[i + 2]) || 0;
      if (!dur) e.status.delete(info.id);
      else e.status.set(info.id, { ate: dur > 0 ? t + dur : Infinity, icone: info.icone });
    }

    for (let i = 0; Array.isArray(q.h) && i + 1 < q.h.length; i += 2) {
      const e = est.get(q.h[i]);
      if (e) e.hp = q.h[i + 1];
    }
    // troca de forma no meio da luta (mega/evolução): o jogo manda em "c"
    for (const c of Array.isArray(q.c) ? q.c : []) {
      const e = est.get(c.s);
      if (!e) continue;
      e.a = { ...e.a, n: c.n ?? e.a.n, lt: c.lt ?? e.a.lt, nv: c.nv ?? e.a.nv, sh: c.sh ?? e.a.sh, mhp: c.mhp ?? e.a.mhp };
      if (c.hp != null) e.hp = c.hp;
      if (c.mhp != null) e.hpMax = c.mhp;
    }
    for (const s of Array.isArray(q.m) ? q.m : []) {
      const e = est.get(s);
      if (e) { e.morto = true; e.hp = 0; e.status.clear(); }
    }
    for (const s of Array.isArray(q.x) ? q.x : []) {
      const e = est.get(s);
      if (e) e.fora = true;
    }
    for (const ev of Array.isArray(q.e) ? q.e : []) {
      if (ev?.k !== 'abate') continue;
      const e = est.get(ev.as);
      if (e) e.abates++;
      registro.push({ t, tipo: 'abate', g: e?.g ?? ev.g, txt: `☠️ ${ev.ap} (${ev.a}) derrotou ${ev.p} (${ev.v})` });
    }
    aplicadoAte = t;
  }

  function irPara(t) {
    if (t < aplicadoAte) reiniciar();
    while (idx < quadros.length && (quadros[idx].t ?? 0) <= t) aplicar(quadros[idx++]);
    // só guarda efeitos que ainda aparecem na tela
    efeitos = efeitos.filter((x) => t - x.t <= MS_NUMERO);
  }

  // ---------------------------------------------------------------- desenho
  const tela = $('tela');
  const ctx = tela.getContext('2d');
  let escala = 1;
  let ox = 0;
  let oy = 0;

  function ajustarTela() {
    const dpr = window.devicePixelRatio || 1;
    const w = tela.clientWidth;
    const h = tela.clientHeight;
    tela.width = Math.round(w * dpr);
    tela.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = quadroVista.x1 - quadroVista.x0;
    const lins = quadroVista.y1 - quadroVista.y0;
    escala = Math.min(w / cols, h / lins);
    ox = (w - cols * escala) / 2 - quadroVista.x0 * escala;
    oy = (h - lins * escala) / 2 - quadroVista.y0 * escala;
  }
  // posição do jogo (casa) -> pixel na tela
  const px = (p) => {
    const v = naVista(p);
    return { x: ox + (v.c + 0.5) * escala, y: oy + (v.r + 0.5) * escala };
  };

  const ladoDeBaixo = virarVista ? 1 : 0;
  const COR_CASA = [
    ['#1f2a44', '#1a2338'], // casas do lado de baixo (azuladas)
    ['#3a2424', '#311e1f'], // casas do lado de cima (avermelhadas)
  ];
  const LETRAS = 'ABCDEFGH';

  function desenharChao() {
    const v = quadroVista;
    if (!ehTabuleiro) {
      for (let c = Math.floor(v.x0); c < Math.ceil(v.x1); c++) {
        for (let r = Math.floor(v.y0); r < Math.ceil(v.y1); r++) {
          ctx.fillStyle = (c + r) % 2 === 0 ? '#211933' : '#1a1428';
          ctx.fillRect(ox + c * escala, oy + r * escala, escala + 0.5, escala + 0.5);
          if (mostrarCoordenadas && escala >= 22) {
            ctx.font = `600 ${Math.min(10, escala * 0.2)}px system-ui, sans-serif`;
            ctx.fillStyle = 'rgba(184,169,217,.3)';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(`${c},${r}`, ox + c * escala + 3, oy + r * escala + 2);
          }
        }
      }
      return;
    }
    // chão da arena (fora das casas)
    ctx.fillStyle = '#120d1c';
    ctx.fillRect(ox + v.x0 * escala, oy + v.y0 * escala, (v.x1 - v.x0) * escala, (v.y1 - v.y0) * escala);
    // linha do meio
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(ox + v.x0 * escala, oy + (GIRO.cy / 2 + 0.5) * escala);
    ctx.lineTo(ox + v.x1 * escala, oy + (GIRO.cy / 2 + 0.5) * escala);
    ctx.stroke();
    ctx.setLineDash([]);
    // as 30 casas de cada lado, quadriculadas
    for (const [chave, k] of casaDoMapa) {
      const [c, r] = chave.split(',').map(Number);
      const vv = naVista({ c, r });
      const ladoNaTela = k.lado === ladoDeBaixo ? 0 : 1;
      ctx.fillStyle = COR_CASA[ladoNaTela][(k.fileira + k.coluna) % 2];
      const x = ox + vv.c * escala;
      const y = oy + vv.r * escala;
      ctx.fillRect(x + 1, y + 1, escala - 2, escala - 2);
      if (mostrarCoordenadas && escala >= 22) {
        // fileira 1 = linha de frente; colunas A, B, C… da esquerda para a direita de quem joga aquele lado
        ctx.font = `600 ${Math.min(10, escala * 0.2)}px system-ui, sans-serif`;
        ctx.fillStyle = 'rgba(220,210,245,.35)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${k.fileira + 1}${LETRAS[k.coluna] ?? '?'}`, x + 4, y + 3);
      }
    }
  }

  function desenhar(t) {
    const w = tela.clientWidth;
    const h = tela.clientHeight;
    ctx.clearRect(0, 0, w, h);

    desenharChao();

    const raio = Math.max(7, Math.min(28, escala * 0.36));

    // golpes (linha + projétil)
    for (const x of efeitos) {
      if (x.kind !== 'golpe' && x.kind !== 'confuso') continue;
      const k = (t - x.t) / MS_TIRO;
      if (k < 0 || k > 1) continue;
      const a = est.get(x.de);
      const b = est.get(x.para);
      if (!a || !b) continue;
      const pa = px(posEm(a, t));
      const pb = px(posEm(b, t));
      const cor = COR_TIPO[x.tipo] ?? '#fff';
      ctx.globalAlpha = 0.5 * (1 - k);
      ctx.strokeStyle = cor;
      ctx.lineWidth = Math.max(1.5, raio * 0.18);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      const kp = Math.min(1, k * 2);
      ctx.globalAlpha = 1 - k * 0.6;
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(pa.x + (pb.x - pa.x) * kp, pa.y + (pb.y - pa.y) * kp, Math.max(3, raio * 0.28), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // atores
    const ordem = [...est.values()].filter((e) => !e.fora).sort((a, b) => naVista(posEm(a, t)).r - naVista(posEm(b, t)).r);
    for (const e of ordem) {
      const p = px(posEm(e, t));
      const cor = COR_LADO[e.g] ?? '#ccc';
      if (e.treinador) {
        const pt = naVista(posEm(e, t));
        if (pt.c + 1 < quadroVista.x0 || pt.c > quadroVista.x1 || pt.r + 1 < quadroVista.y0 || pt.r > quadroVista.y1) continue;
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = cor;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - raio * 0.6); ctx.lineTo(p.x + raio * 0.5, p.y); ctx.lineTo(p.x, p.y + raio * 0.6); ctx.lineTo(p.x - raio * 0.5, p.y);
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
        rotulo(e.a.n, p.x, p.y + raio * 0.6 + 11, '#b8a9d9', 10);
        continue;
      }
      ctx.globalAlpha = e.morto ? 0.3 : 1;
      const img = usarSprites ? spriteDe(e.a) : null;
      if (img) {
        // sombra na cor do time + sprite
        ctx.fillStyle = cor;
        ctx.globalAlpha = (e.morto ? 0.15 : 0.45);
        ctx.beginPath(); ctx.ellipse(p.x, p.y + raio * 0.75, raio * 0.95, raio * 0.38, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = e.morto ? 0.3 : 1;
        ctx.lineWidth = Math.max(1.5, raio * 0.1);
        ctx.strokeStyle = cor;
        ctx.stroke();
        const lado = Math.min(escala * 1.15, raio * 3.2);
        ctx.imageSmoothingEnabled = false;
        ctx.save();
        if (e.g !== ladoDeBaixo) { ctx.translate(p.x, 0); ctx.scale(-1, 1); ctx.translate(-p.x, 0); } // o time de cima olha para o outro lado
        ctx.drawImage(img, p.x - lado / 2, p.y - lado * 0.62, lado, lado);
        ctx.restore();
      } else {
        // sem sprite: círculo na cor do tipo com as iniciais
        ctx.fillStyle = COR_TIPO[e.tipo] ?? '#5b4c7a';
        ctx.beginPath(); ctx.arc(p.x, p.y, raio, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = Math.max(2, raio * 0.2);
        ctx.strokeStyle = cor;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.max(9, raio * 0.72)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(iniciais(e.a.n), p.x, p.y + 1);
      }
      if (e.morto) {
        ctx.strokeStyle = '#ff8a7a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - raio * 0.6, p.y - raio * 0.6); ctx.lineTo(p.x + raio * 0.6, p.y + raio * 0.6);
        ctx.moveTo(p.x + raio * 0.6, p.y - raio * 0.6); ctx.lineTo(p.x - raio * 0.6, p.y + raio * 0.6);
        ctx.stroke();
      }
      // barra de HP
      if (!e.morto) {
        const bw = raio * 2.2;
        const bh = Math.max(3, raio * 0.2);
        const by = p.y - raio - bh - 4;
        const k = Math.max(0, Math.min(1, e.hp / (e.hpMax || 1)));
        ctx.fillStyle = 'rgba(0,0,0,.6)';
        ctx.fillRect(p.x - bw / 2, by, bw, bh);
        ctx.fillStyle = k > 0.5 ? '#5ad16b' : k > 0.2 ? '#f2c14e' : '#ff6b5a';
        ctx.fillRect(p.x - bw / 2, by, bw * k, bh);
        // habilidades ativas nele (queimado, envenenado, Rocky Helmet…)
        const ativos = [...e.status.values()].filter((v) => v.ate > t).map((v) => v.icone);
        if (ativos.length) {
          ctx.font = `${Math.max(9, Math.min(13, raio * 0.5))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(ativos.join(''), p.x, by - 1);
        }
      }
      ctx.globalAlpha = 1;
      if (escala >= 46) rotulo(`${e.a.n} · Nv ${e.a.nv ?? '?'}`, p.x, p.y + raio + 11, e.morto ? '#6d6189' : '#ece6f7', 10);
      else rotulo(`Nv ${e.a.nv ?? '?'}`, p.x, p.y + raio + 10, e.morto ? '#6d6189' : '#c9b8f0', 9);
    }

    // números de dano
    for (const x of efeitos) {
      const k = (t - x.t) / MS_NUMERO;
      if (k < 0 || k > 1) continue;
      const b = est.get(x.para);
      if (!b) continue;
      const pb = px(posEm(b, t));
      ctx.globalAlpha = 1 - k;
      const y = pb.y - raio - 14 - k * 22;
      if (x.kind === 'texto') {
        rotulo(x.txt, pb.x, y - 12, x.cor ?? '#fff', 10, true);
      } else if (x.kind === 'cura') {
        rotulo(`${x.icone ?? ''}+${num(x.dano)}`, pb.x - raio * 0.6, y, '#7ee08a', 12, true);
      } else if (x.kind === 'passiva') {
        if (x.dano > 0) rotulo(`${x.icone ?? ''}-${num(x.dano)}`, pb.x - raio * 0.6, y + 6, COR_TIPO[x.tipo] ?? '#fff', 11, true);
      } else if (x.dano > 0) {
        const cor = x.ef === 0 ? '#9a8fb5' : x.ef > 1 ? '#ffd84d' : x.ef < 1 ? '#b5aacb' : '#ffffff';
        rotulo(`-${num(x.dano)}${x.ef > 1 ? '!' : ''}`, pb.x + raio * 0.6, y, cor, x.ef > 1 ? 13 : 11, true);
      }
      ctx.globalAlpha = 1;
    }
  }

  // Sprites: imagens públicas do repositório PokeAPI/sprites, baixadas na hora
  // (não vêm do jogo nem ficam dentro da extensão). O número da Pokédex sai do
  // "looktype" do replay: 6xxxx = normal, 7xxxx = shiny; formas regionais caem
  // no sprite da forma base.
  const sprites = new Map(); // url -> HTMLImageElement | null (falhou)
  const urlDoSprite = pkhUrlSprite;
  function spriteDe(a) {
    const url = urlDoSprite(a);
    if (!url) return null;
    if (sprites.has(url)) return sprites.get(url);
    const img = new Image();
    sprites.set(url, null);
    img.onload = () => sprites.set(url, img);
    img.onerror = () => sprites.set(url, null);
    img.src = url;
    return null;
  }

  function rotulo(txt, x, y, cor, tam, negrito = false) {
    ctx.font = `${negrito ? 800 : 600} ${tam}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10,6,18,.85)';
    ctx.strokeText(txt, x, y);
    ctx.fillStyle = cor;
    ctx.fillText(txt, x, y);
  }

  function iniciais(nome) {
    const partes = String(nome ?? '?').split(/\s+/).filter(Boolean);
    const ultimo = partes.at(-1) ?? '?';
    return ultimo.slice(0, 2);
  }

  // ---------------------------------------------------------------- painéis laterais
  // Z-move de cada Pokémon: o tipo do primeiro Z que ele usou na partida
  const zDoSlot = new Map();
  const tipoDoSlot = new Map(); // tipo do primeiro golpe, para a cor do ícone
  for (const q of rep.quadros ?? []) {
    const a = q.a ?? [];
    for (let i = 0; i + 5 < a.length; i += 6) {
      const g = rep.golpes?.[a[i + 2]];
      if (g?.t && !tipoDoSlot.has(a[i])) tipoDoSlot.set(a[i], g.t);
      const m = /^Z-Move\s+(\w+)/.exec(g?.n ?? '');
      if (m && !zDoSlot.has(a[i])) zDoSlot.set(a[i], m[1]);
    }
  }
  // a estrutura é montada uma vez; depois só os números e as barras mudam
  let ladosMontados = null;
  function montarLados() {
    $('lados').innerHTML = [0, 1].map((g) => {
      const lista = [...est.values()].filter((e) => !e.treinador && e.g === g);
      const linhas = lista.map((e) => {
        const url = urlDoSprite(e.a);
        const z = zDoSlot.get(e.a.s);
        const tipoA = tipoDoSlot.get(e.a.s) ?? z ?? null;
        return `<div class="pk" data-s="${e.a.s}">
          <span class="ic" style="--c:${COR_TIPO[tipoA] ?? '#6b4fa3'}">${url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('b'),{textContent:'${esc(iniciais(e.a.n))}'}))">` : `<b>${esc(iniciais(e.a.n))}</b>`}</span>
          <span class="n">${esc(e.a.n)} <small>Nv ${num(e.a.nv)}</small>${e.a.sh ? '<span class="sel sh" title="Shiny">✦</span>' : ''}${z ? `<span class="sel z" title="Z-move de ${esc(NOME_TIPO[z] ?? z)} nesta partida" style="--c:${COR_TIPO[z] ?? '#fff'}">Z ${esc(NOME_TIPO[z] ?? z)}</span>` : ''}</span>
          <span class="st"></span>
          <span class="barra"><b></b></span>
        </div>`;
      }).join('');
      const elo = eloDoLado(g);
      const eloHtml = elo
        ? `<span class="elo" title="${esc(elo.dica ?? '')}">${esc(elo.elo ?? '')}${elo.posicao ? ` · #${num(elo.posicao)}` : ''}${elo.pontos != null ? ` · ${num(elo.pontos)} pts` : ''}</span>`
        : '';
      return `<div class="lado"><h3><i style="background:${COR_LADO[g]}"></i><span class="quem">${esc(nomeLado(g))}</span>${eloHtml}</h3>${linhas}</div>`;
    }).join('');
    ladosMontados = est;
  }
  function pintarLados() {
    if (ladosMontados !== est) montarLados();
    for (const el of $('lados').querySelectorAll('.pk')) {
      const e = est.get(Number(el.dataset.s));
      if (!e) continue;
      const k = Math.max(0, Math.min(1, e.hp / (e.hpMax || 1)));
      el.classList.toggle('fora', !!e.morto);
      const st = `${e.morto ? 'derrotado' : `${num(e.hp)} HP`} · ${num(e.dano)} dano${e.abates ? ` · ${e.abates} ☠️` : ''}`;
      const sEl = el.querySelector('.st');
      if (sEl.textContent !== st) sEl.textContent = st;
      el.querySelector('.barra b').style.width = `${(k * 100).toFixed(1)}%`;
    }
  }

  let qtdRegistro = -1;
  let filtroAnterior = '';
  function pintarRegistro() {
    const filtro = $('filtroLog').value;
    if (registro.length === qtdRegistro && filtro === filtroAnterior) return;
    qtdRegistro = registro.length;
    filtroAnterior = filtro;
    const passa = (r) => {
      if (filtro === 'abates') return r.tipo === 'abate';
      if (filtro === 'grandes') return r.tipo === 'abate' || r.grande;
      if (filtro === 'habilidades') return r.tipo === 'habilidade';
      if (filtro === 'meu') return r.g === (meuG ?? 0);
      if (filtro === 'oponente') return r.g === 1 - (meuG ?? 0);
      return true;
    };
    const lista = registro.filter(passa);
    const host = $('log');
    host.innerHTML = lista.length
      ? lista.map((r) => `<div data-t="${r.t}" class="${r.tipo}${r.grande ? ' grande' : ''}" style="border-left-color:${COR_LADO[r.g] ?? 'transparent'}"><span class="t">${pkhFmtTempo(r.t)}</span>${esc(r.txt)}</div>`).join('')
      : '<span class="mudo">Nada ainda.</span>';
    host.parentElement.scrollTop = host.parentElement.scrollHeight;
  }
  $('filtroLog').addEventListener('change', () => pintarRegistro());
  $('log').addEventListener('click', (e) => {
    const d = e.target.closest('[data-t]');
    if (!d) return;
    tempo = Math.max(0, Number(d.dataset.t) - 1500);
    tocando = true;
  });

  // ---------------------------------------------------------------- controles
  let tempo = 0;
  let tocando = false;
  let usarSprites = true;
  let mostrarCoordenadas = true;
  try {
    usarSprites = localStorage.getItem('pkhPlayerSprites') !== '0';
    mostrarCoordenadas = localStorage.getItem('pkhPlayerCoords') !== '0';
  } catch { /* ok */ }
  $('optSprites').checked = usarSprites;
  $('optCoords').checked = mostrarCoordenadas;
  $('optSprites').addEventListener('change', (e) => {
    usarSprites = e.target.checked;
    try { localStorage.setItem('pkhPlayerSprites', usarSprites ? '1' : '0'); } catch { /* ok */ }
  });
  $('optCoords').addEventListener('change', (e) => {
    mostrarCoordenadas = e.target.checked;
    try { localStorage.setItem('pkhPlayerCoords', mostrarCoordenadas ? '1' : '0'); } catch { /* ok */ }
  });
  let vel = 1;
  try { vel = Number(localStorage.getItem('pkhPlayerVel')) || 1; } catch { /* ok */ }

  $('vels').innerHTML = VELOCIDADES.map((v) => `<button data-v="${v}" class="${v === vel ? 'on' : ''}">${v}×</button>`).join('');
  $('vels').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    vel = Number(b.dataset.v);
    try { localStorage.setItem('pkhPlayerVel', String(vel)); } catch { /* ok */ }
    for (const x of $('vels').children) x.classList.toggle('on', x === b);
  });
  $('linha').max = String(duracao);
  // enquanto você arrasta, a barra é sua; ao soltar, volta a seguir o replay
  let arrastandoLinha = false;
  $('linha').addEventListener('pointerdown', () => { arrastandoLinha = true; });
  const soltarLinha = () => { arrastandoLinha = false; };
  window.addEventListener('pointerup', soltarLinha);
  window.addEventListener('pointercancel', soltarLinha);
  $('linha').addEventListener('change', () => { arrastandoLinha = false; $('linha').blur(); });
  $('linha').addEventListener('input', (e) => { tempo = Number(e.target.value); });
  $('play').addEventListener('click', () => {
    if (!tocando && tempo >= duracao) tempo = 0;
    tocando = !tocando;
  });
  $('inicio').addEventListener('click', () => { tempo = 0; });
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
    else if (e.code === 'ArrowRight') { tempo = Math.min(duracao, tempo + 5000); }
    else if (e.code === 'ArrowLeft') { tempo = Math.max(0, tempo - 5000); }
  });

  // ---------------------------------------------------------------- resumo da partida (embaixo do player)
  function pintarResumo() {
    const a = analise;
    const ir = (t, txt) => (t == null ? esc(txt) : `<span class="ir" data-ir="${t}"><span class="t">${pkhFmtTempo(t)}</span>${esc(txt)}</span>`);
    const nomeG = (g) => esc(nomeLado(g));

    // 1) momentos decisivos: abates em ordem
    const abates = a.eventos.filter((e) => e.tipo === 'abate');
    const momentos = abates.length
      ? abates.map((e) => `<div style="border-left:2px solid ${COR_LADO[e.g] ?? '#555'};padding-left:6px">${ir(e.t, `${e.atacante} derrotou ${e.vitima}`)}</div>`).join('')
      : '<span class="mudo">Nenhum abate.</span>';

    // 2) desempenho por Pokémon em abas: dano causado / dano aguentado / participação
    const blocoPorTime = (fnValor, fnTexto, fnDica, ordenar) => a.lados.map((l) => {
      const lista = [...l.pokemons].sort(ordenar);
      const max = Math.max(1e-9, ...lista.map(fnValor));
      const linhas = lista.map((p) => {
        const v = fnValor(p);
        return `<div class="linha" title="${esc(fnDica(p))}">
          <span class="nm">${esc(p.nome)} <span class="mudo">Nv ${num(p.nivel)}</span>${p.habilidade ? ` <span title="${esc(PKH_PASSIVAS[p.habilidade]?.nome ?? p.habilidade)}">${PKH_PASSIVAS[p.habilidade]?.icone ?? '✦'}</span>` : ''}</span>
          <span class="br"><b style="width:${((v / max) * 100).toFixed(1)}%;background:${COR_LADO[l.g]}"></b></span>
          <span class="vl">${fnTexto(p, l)}</span></div>`;
      }).join('');
      return `<div class="sub">${nomeG(l.g)}</div>${linhas}`;
    }).join('');
    const dica = (p) => `${p.nome} Nv ${p.nivel}: causou ${num(p.danoCausado)} (${num(p.danoGolpes)} em golpes, ${num(p.danoHabilidade)} de habilidade), recebeu ${num(p.danoRecebido)} em ${p.golpesRecebidos} golpe(s), curou ${num(p.curaRecebida)}, ${p.abates} abate(s), ${pkhFmtTempo(p.tempoVivo)} em campo`;
    const abaCausado = blocoPorTime(
      (p) => p.danoCausado,
      (p, l) => `${Math.round((p.danoCausado / (l.danoTotal || 1)) * 100)}%${p.abates ? ` · ${p.abates}☠` : ''}`,
      dica, (x, y) => y.danoCausado - x.danoCausado,
    );
    const abaAguentou = blocoPorTime(
      (p) => p.danoRecebido + p.curaRecebida,
      (p) => `${num(p.danoRecebido)}${p.curaRecebida ? ` · +${num(p.curaRecebida)}` : ''}${p.desvios ? ` · ${p.desvios}🕳️` : ''}`,
      dica, (x, y) => (y.danoRecebido + y.curaRecebida) - (x.danoRecebido + x.curaRecebida),
    );
    const abaParticipacao = blocoPorTime(
      (p) => p.participacao,
      (p) => `${Math.round(p.participacao * 100)}% · ${p.ataques} golpes`,
      dica, (x, y) => y.participacao - x.participacao || y.ataques - x.ataques,
    );
    const abas = `
      <div class="abas" role="tablist">
        <button class="on" data-aba="causado">Quem fez o dano</button>
        <button data-aba="aguentou">Quem aguentou o dano</button>
        <button data-aba="participacao">Participação</button>
      </div>
      <div class="barras" data-painel="causado">${abaCausado}</div>
      <div class="barras hidden" data-painel="aguentou"><div class="nota">Dano recebido (sem contar o que passou do HP) · +cura recebida · 🕳️ esquivas</div>${abaAguentou}</div>
      <div class="barras hidden" data-painel="participacao"><div class="nota">Tempo em campo (% da partida) e golpes dados</div>${abaParticipacao}</div>`;

    // habilidades (passivas)
    const comHab = [...a.lados[0].pokemons, ...a.lados[1].pokemons].filter((p) => p.habilidade || p.status.size || p.falhas || p.golpesConfusos || p.desvios);
    const habilidades = comHab.length ? `<ul>${comHab.map((p) => {
      const partes = [];
      if (p.habilidade) {
        const info = PKH_PASSIVAS[p.habilidade] ?? { nome: p.habilidade, icone: '✦', desc: '' };
        let txt = `<b>${info.icone} ${esc(info.nome)}</b> <span class="mudo">(${esc(info.desc)})</span>: disparou ${p.ativacoes}×`;
        if (p.danoHabilidade) txt += `, ${num(p.danoHabilidade)} de dano`;
        if (p.curaFeita) txt += `, curou ${num(p.curaFeita)}`;
        partes.push(txt);
      }
      if (p.status.size) partes.push(`sofreu ${[...p.status.entries()].map(([id, n]) => `${PKH_PASSIVAS[id]?.icone ?? ''} ${esc(PKH_PASSIVAS[id]?.nome ?? id)} ×${n}`).join(', ')}`);
      if (p.danoHabilidadeRecebido) partes.push(`levou ${num(p.danoHabilidadeRecebido)} de dano de habilidades`);
      if (p.falhas) partes.push(`falhou ${p.falhas} golpe(s)`);
      if (p.golpesConfusos) partes.push(`atacou confuso ${p.golpesConfusos}×${p.danoEmAliados ? ` (${num(p.danoEmAliados)} nos aliados)` : ''}`);
      if (p.desvios) partes.push(`esquivou ${p.desvios}×`);
      return `<li><span style="color:${COR_LADO[p.g]}">●</span> <b>${esc(p.nome)}</b>: ${partes.join('; ')}</li>`;
    }).join('')}</ul>` : '<span class="mudo">Nenhuma habilidade apareceu nesta partida.</span>';

    // 3) efetividade dos golpes, por time
    const efet = a.lados.map((l) => {
      const s = l.pokemons.reduce((acc, p) => {
        acc.total += p.ataques; acc.super += p.superEfetivos; acc.pouco += p.resistidos; acc.imune += p.imunes;
        return acc;
      }, { total: 0, super: 0, pouco: 0, imune: 0 });
      const neutro = Math.max(0, s.total - s.super - s.pouco - s.imune);
      const pct = (v) => (s.total ? (v / s.total) * 100 : 0);
      return `<div class="sub">${nomeG(l.g)} · ${s.total} ataques</div>
        <div class="efet"><i style="width:${pct(s.super)}%;background:#5ad16b"></i><i style="width:${pct(neutro)}%;background:#8f80b3"></i><i style="width:${pct(s.pouco)}%;background:#f2c14e"></i><i style="width:${pct(s.imune)}%;background:#ff6b5a"></i></div>
        <div class="legenda"><span><b style="background:#5ad16b"></b>super ${Math.round(pct(s.super))}%</span><span><b style="background:#8f80b3"></b>neutro ${Math.round(pct(neutro))}%</span><span><b style="background:#f2c14e"></b>pouco efetivo ${Math.round(pct(s.pouco))}%</span>${s.imune ? `<span><b style="background:#ff6b5a"></b>sem efeito ${Math.round(pct(s.imune))}%</span>` : ''}</div>`;
    }).join('');

    // 4) maiores golpes
    const grandes = a.maioresGolpes.slice(0, 6).map((x) => {
      const sobra = x.dano > x.util ? ` (alvo tinha ${num(x.util)} de HP)` : '';
      return `<li>${ir(x.t, `${x.de.nome} → ${x.para.nome}: ${x.golpe}, ${num(x.dano)}${sobra}${x.ef > 1 ? `, super efetivo ${x.ef}×` : x.ef < 1 ? `, ${x.ef}×` : ''}`)}</li>`;
    }).join('');

    // 5) observações
    const obs = pkhObservacoes(a).map((o) => `<li>${ir(o.t, o.txt)}</li>`).join('');

    $('resumo').innerHTML = `
      <h2>Resumo da partida</h2>
      <div class="card">${abas}</div>
      <div class="card"><h3>Observações</h3>${obs ? `<ul>${obs}</ul>` : '<span class="mudo">Nada a destacar.</span>'}</div>
      <div class="card momentos"><h3>Abates, em ordem</h3>${momentos}</div>
      <div class="card"><h3>Efetividade dos golpes</h3>${efet}</div>
      <div class="card"><h3>Habilidades (passivas)</h3>${habilidades}</div>
      <div class="card"><h3>Maiores golpes</h3><ul>${grandes || '<li class="mudo">—</li>'}</ul></div>`;
  }
  $('resumo').addEventListener('click', (e) => {
    const aba = e.target.closest('button[data-aba]');
    if (aba) {
      const card = aba.closest('.card');
      for (const b of card.querySelectorAll('button[data-aba]')) b.classList.toggle('on', b === aba);
      for (const d of card.querySelectorAll('[data-painel]')) d.classList.toggle('hidden', d.dataset.painel !== aba.dataset.aba);
      return;
    }
    const alvo = e.target.closest('[data-ir]');
    if (!alvo) return;
    tempo = Math.max(0, Number(alvo.dataset.ir) - 1500);
    tocando = true;
    document.querySelector('.palco').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  pintarResumo();

  // ---------------------------------------------------------------- laço
  reiniciar();
  ajustarTela();
  window.addEventListener('resize', ajustarTela);

  let ultimo = performance.now();
  let ultimoPainel = 0;
  function quadro(agora) {
    const dt = Math.min(100, agora - ultimo);
    ultimo = agora;
    if (tocando) {
      tempo += dt * vel;
      if (tempo >= duracao) { tempo = duracao; tocando = false; }
    }
    irPara(tempo);
    desenhar(tempo);
    $('play').textContent = tocando ? '⏸' : '▶';
    if (!arrastandoLinha) $('linha').value = String(Math.round(tempo));
    $('tempo').textContent = `${pkhFmtTempo(tempo)} / ${pkhFmtTempo(duracao)}`;
    if (agora - ultimoPainel > 150) {
      ultimoPainel = agora;
      pintarLados();
      pintarRegistro();
    }
    requestAnimationFrame(quadro);
  }
  requestAnimationFrame(quadro);
  tocando = true;

  // dentro do jogo (iframe): Esc fecha a janela de replays
  if (window.top !== window) {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open], .menu')) window.parent.postMessage({ pkh: 'replays', tipo: 'fechar' }, '*');
    }, true);
  }
})();
