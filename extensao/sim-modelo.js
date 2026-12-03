/* exported PkhSim */
// Simulador de confronto PvP (previsão, não o motor do jogo).
//
// Como funciona:
// 1. Calibra com os seus replays. Para cada golpe acertado, o jogo mostra o
//    dano, o poder do golpe, a efetividade e o STAB. Tirando poder, tipo e
//    STAB, o que sobra é "ataque do atacante ÷ defesa do alvo". Com milhares
//    de golpes dá para separar um número de ATAQUE e um de DEFESA para cada
//    Pokémon (espécie + nível). O HP vem direto do replay.
// 2. Ritmo e golpes de cada espécie também vêm dos replays (quantos ataques
//    por segundo, quais tipos e poderes ela usa). Espécie que nunca apareceu
//    usa os golpes do catálogo do jogo, com o cooldown e o desconto do Speed.
// 3. Pokémon com stats conhecidos (da sua coleção ou de uma ficha colada) e
//    que não aparecem nos replays: ataque e defesa saem dos stats, na mesma
//    escala dos calibrados.
// 4. A partida é simulada várias vezes no tabuleiro: cada Pokémon anda até o
//    inimigo mais perto, ataca quando está no alcance, o dano varia 85–100%.
const PkhSim = (() => {
  'use strict';

  // ---------- tipos (mesma tabela do jogo, com a regra da diagonal)
  const TABELA = {
    NORMAL: { ROCK: 0.5, GHOST: 0, STEEL: 0.5 },
    FIRE: { WATER: 0.5, GRASS: 2, ICE: 2, BUG: 2, ROCK: 0.5, DRAGON: 0.5, STEEL: 2 },
    WATER: { FIRE: 2, GRASS: 0.5, GROUND: 2, ROCK: 2, DRAGON: 0.5 },
    ELECTRIC: { WATER: 2, GRASS: 0.5, GROUND: 0, FLYING: 2, DRAGON: 0.5 },
    GRASS: { FIRE: 0.5, WATER: 2, POISON: 0.5, GROUND: 2, FLYING: 0.5, BUG: 0.5, ROCK: 2, DRAGON: 0.5, STEEL: 0.5 },
    ICE: { FIRE: 0.5, WATER: 0.5, GRASS: 2, GROUND: 2, FLYING: 2, DRAGON: 2, STEEL: 0.5 },
    FIGHTING: { NORMAL: 2, ICE: 2, POISON: 0.5, FLYING: 0.5, PSYCHIC: 0.5, BUG: 0.5, ROCK: 2, GHOST: 0, DARK: 2, STEEL: 2, FAIRY: 0.5 },
    POISON: { GRASS: 2, GROUND: 0.5, ROCK: 0.5, GHOST: 0.5, STEEL: 0, FAIRY: 2 },
    GROUND: { FIRE: 2, ELECTRIC: 2, GRASS: 0.5, POISON: 2, FLYING: 0, BUG: 0.5, ROCK: 2, STEEL: 2 },
    FLYING: { ELECTRIC: 0.5, GRASS: 2, FIGHTING: 2, BUG: 2, ROCK: 0.5, STEEL: 0.5 },
    PSYCHIC: { FIGHTING: 2, POISON: 2, DARK: 0, STEEL: 0.5 },
    BUG: { FIRE: 0.5, GRASS: 2, FIGHTING: 0.5, POISON: 0.5, FLYING: 0.5, PSYCHIC: 2, GHOST: 0.5, DARK: 2, STEEL: 0.5, FAIRY: 0.5 },
    ROCK: { FIRE: 2, ICE: 2, FIGHTING: 0.5, GROUND: 0.5, FLYING: 2, BUG: 2, STEEL: 0.5 },
    GHOST: { NORMAL: 0, PSYCHIC: 2, DARK: 0.5 },
    DRAGON: { STEEL: 0.5, FAIRY: 0 },
    DARK: { FIGHTING: 0.5, PSYCHIC: 2, GHOST: 2, FAIRY: 0.5 },
    STEEL: { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, ICE: 2, ROCK: 2, FAIRY: 2 },
    FAIRY: { FIRE: 0.5, FIGHTING: 2, POISON: 0.5, DRAGON: 2, DARK: 2, STEEL: 0.5 },
  };
  const DIAGONAL = { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, GRASS: 0.5, ICE: 0.5, POISON: 0.5, PSYCHIC: 0.5, DARK: 0.5, STEEL: 0.5, GHOST: 2, DRAGON: 2 };
  function efetividade(atq, tipos) {
    let v = 1;
    for (const d of [...new Set(tipos ?? [])]) v *= atq === d ? (DIAGONAL[atq] ?? 1) : (TABELA[atq]?.[d] ?? 1);
    return v;
  }
  const STAB = 1.5;

  // ---------- tabuleiro (mesmas casas do jogo; o lado 1 é o lado 0 girado)
  const FILEIRAS = [[13, 12, 17], [14, 11, 18], [15, 11, 18], [16, 13, 16], [17, 13, 16]];
  const CASAS = [];
  for (const [cy, de, ate] of FILEIRAS) for (let cx = de; cx <= ate; cx++) CASAS.push({ x: cx, y: cy });
  const posDaCasa = (cs, lado) => {
    const c = CASAS[cs] ?? CASAS[0];
    return lado === 0 ? { x: c.x, y: c.y } : { x: 29 - c.x, y: 25 - c.y };
  };

  const chaveUnidade = (n, nv) => `${n}|${nv}`;
  const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  // ======================================================================
  // Calibração com os replays (lista de pkhHits). "excluir" deixa uma
  // partida de fora (para medir o acerto sem colar a resposta).
  // ======================================================================
  function calibrar(partidas, { excluir = null } = {}) {
    const obs = [];
    const unidades = new Map(); // chave -> { n, nv, mhp, alc, ms, atq, vivo, golpes Map(tipo|pw -> n), lados }
    for (const p of partidas) {
      if (!p?.units || p.id === excluir) continue;
      const porSlot = new Map(p.units.map((u) => [u.s, u]));
      const primeiro = new Map();
      const ultimoT = new Map();
      for (let i = 0; i + 6 < p.hits.length; i += 7) {
        const [de, para, gi, ef100, stab, dano, t] = p.hits.slice(i, i + 7);
        const a = porSlot.get(de);
        const d = porSlot.get(para);
        const g = p.golpes?.[gi];
        if (!a || !d || !g || !(g[2] > 0)) continue;
        const ka = chaveUnidade(a.n, a.nv);
        const kd = chaveUnidade(d.n, d.nv);
        obs.push([ka, kd, Math.log(dano / (g[2] * (ef100 / 100) * (stab ? STAB : 1)))]);
        if (!primeiro.has(de)) primeiro.set(de, t);
        const u = unidades.get(ka) ?? novaUnidade(a);
        // intervalo entre ataques (cadência): 750 ms, 1000 ms…
        const ult = ultimoT.get(de);
        if (ult != null && t > ult) { const dif = t - ult; if (dif <= 1500) u.intervalos.set(dif, (u.intervalos.get(dif) ?? 0) + 1); }
        if (ult !== t) ultimoT.set(de, t);
        const kg = `${g[1]}|${g[2]}`;
        u.golpes.set(kg, (u.golpes.get(kg) ?? 0) + 1);
        unidades.set(ka, u);
      }
      for (const u0 of p.units) {
        const k = chaveUnidade(u0.n, u0.nv);
        const u = unidades.get(k) ?? novaUnidade(u0);
        u.mhp.push(u0.mhp);
        // ritmo: ataques por segundo depois do primeiro ataque (tira o tempo de chegar)
        const ini = primeiro.get(u0.s);
        if (ini != null && u0.ataques > 1 && u0.vivoMs - ini > 2000) {
          u.atq += u0.ataques - 1;
          u.vivo += (u0.vivoMs - ini) / 1000;
        }
        if (ini != null) u.chegada.push(ini);
        unidades.set(k, u);
      }
    }
    function novaUnidade(u) {
      return { n: u.n, nv: u.nv, mhp: [], alc: u.alc ?? 1, ms: u.ms ?? 260, atq: 0, vivo: 0, golpes: new Map(), chegada: [], intervalos: new Map() };
    }

    // ataque (A) e defesa (D) por alternância, com um puxão para a média
    // (quem aparece pouco não fica com número exagerado)
    const A = new Map();
    const D = new Map();
    const media0 = media(obs.map((o) => o[2])) ?? 0;
    for (const [ka, kd] of obs) { A.set(ka, media0); D.set(kd, 0); }
    const PESO = 3;
    for (let it = 0; it < 25; it++) {
      const somaA = new Map();
      for (const [ka, kd, y] of obs) {
        const s = somaA.get(ka) ?? [0, 0];
        s[0] += y + (D.get(kd) ?? 0);
        s[1]++;
        somaA.set(ka, s);
      }
      for (const [k, [s, n]] of somaA) A.set(k, (s + PESO * media0) / (n + PESO));
      const somaD = new Map();
      for (const [ka, kd, y] of obs) {
        const s = somaD.get(kd) ?? [0, 0];
        s[0] += (A.get(ka) ?? media0) - y;
        s[1]++;
        somaD.set(kd, s);
      }
      for (const [k, [s, n]] of somaD) D.set(k, s / (n + PESO));
      const mD = media([...D.values()]) ?? 0;
      for (const k of D.keys()) D.set(k, D.get(k) - mD);
      for (const k of A.keys()) A.set(k, A.get(k) - mD);
    }

    // por espécie (para níveis que não apareceram): média ajustada pelo nível
    const porEspecie = new Map();
    for (const [k, u] of unidades) {
      const e = porEspecie.get(u.n) ?? { n: u.n, itens: [], golpes: new Map(), atq: 0, vivo: 0, alc: u.alc, ms: u.ms, mhpPorNv: [], intervalos: new Map() };
      e.itens.push({ nv: u.nv, A: A.get(k), D: D.get(k) });
      for (const [i, c] of u.intervalos) e.intervalos.set(i, (e.intervalos.get(i) ?? 0) + c);
      for (const [g, c] of u.golpes) e.golpes.set(g, (e.golpes.get(g) ?? 0) + c);
      e.atq += u.atq;
      e.vivo += u.vivo;
      for (const h of u.mhp) e.mhpPorNv.push(h / Math.max(1, u.nv));
      porEspecie.set(u.n, e);
    }
    const ritmoGeral = (() => {
      let a = 0;
      let v = 0;
      for (const u of unidades.values()) { a += u.atq; v += u.vivo; }
      return v ? a / v : 0.6;
    })();
    const chegadaGeral = media([...unidades.values()].flatMap((u) => u.chegada)) ?? 1500;
    for (const e of porEspecie.values()) {
      const top = [...e.intervalos].sort((a, b) => b[1] - a[1])[0];
      e.cadencia = top && top[1] >= 5 ? top[0] : null;
    }
    return { A, D, unidades, porEspecie, media0, ritmoGeral, chegadaGeral, nObs: obs.length };
  }

  // Cooldown do golpe pela regra do jogo (shared/cooldown-golpes.mjs):
  // poder 15→100 vai de 10 s a 30 s; 100→600 vai de 30 s a 60 s. Golpe mega
  // (600, um por mega) é 30 s; Z-move (1800 no PvP) é 60 s. O golpe básico
  // (poder 30) não espera, só o ritmo do Pokémon.
  function cooldownDoPoder(pw) {
    const p = Math.max(15, pw);
    const s = p <= 100 ? 10 + ((p - 15) * 20) / 85 : 30 + ((p - 100) * 30) / 500;
    return Math.round(s * 10) * 100;
  }

  // ======================================================================
  // Monta um Pokémon para a simulação.
  // fonte: { n, nv, cs, mhp?, alc?, tipos?, stats?, ivs?, tmElemental?, tmFisico?, speciesId? }
  // ======================================================================
  function montar(fonte, lado, cal, cat) {
    const k = chaveUnidade(fonte.n, fonte.nv);
    const u = cal.unidades.get(k);
    const esp = cal.porEspecie.get(fonte.n);
    const ce = catalogoDe(cat, fonte);
    const tipos = fonte.tipos?.length ? fonte.tipos : ce?.t ?? [];
    let A = cal.A.get(k);
    let D = cal.D.get(k);
    let origem = 'replays';
    // Pokémon com stats reais (coleção/ficha) que não lutou nesse nível:
    // usa os stats, na escala medida com os seus Pokémon que aparecem nos replays
    if ((A == null || D == null || fonte.forcarStats) && fonte.stats && cal._escalaReal) {
      const est = porStats(fonte, fonte.stats, cal._escalaReal);
      A = est.A;
      D = est.D;
      origem = 'stats';
    }
    if ((A == null || D == null) && esp?.itens.length) {
      // mesma espécie em outro nível: ajusta pelo nível (stats crescem ~ com o nível)
      const ref = esp.itens.reduce((a, b) => (Math.abs(b.nv - fonte.nv) < Math.abs(a.nv - fonte.nv) ? b : a));
      const f = Math.log(Math.max(1, fonte.nv) / Math.max(1, ref.nv));
      if (A == null && ref.A != null) A = ref.A + 2 * f; // nível entra no golpe e no stat
      if (D == null && ref.D != null) D = ref.D + f;
      origem = 'espécie';
    }
    if ((A == null || D == null) && (fonte.stats || ce?.b)) {
      const est = estimarPorStats(fonte, ce, cal, cat);
      if (A == null) A = est.A;
      if (D == null) D = est.D;
      origem = fonte.stats ? 'stats' : 'catálogo';
    }
    if (A == null) A = cal.media0;
    if (D == null) D = 0;
    // HP
    // HP de combate = HP do stat × 12 (regra do jogo)
    let hp = fonte.mhp ?? (fonte.stats?.hp ? fonte.stats.hp * 12 : null) ?? (u ? media(u.mhp) : null);
    if (hp == null && esp?.mhpPorNv.length) hp = (media(esp.mhpPorNv) ?? 30) * fonte.nv;
    if (hp == null && ce?.b) hp = estimarStats(ce, fonte.nv).hp * 12;
    hp = Math.max(1, hp ?? 1000);
    // golpes e ritmo
    let golpes = [];
    let ritmo = null;
    const fonteGolpes = u?.golpes?.size ? u.golpes : esp?.golpes;
    if (fonteGolpes?.size) {
      golpes = [...fonteGolpes].map(([g, c]) => { const [t, pw] = g.split('|'); return { t, pw: Number(pw), w: c }; });
    }
    if (u && u.vivo > 5) ritmo = u.atq / u.vivo;
    else if (esp && esp.vivo > 5) ritmo = esp.atq / esp.vivo;
    if (!golpes.length || ritmo == null) {
      const g = golpesDoCatalogo(ce, fonte);
      if (!golpes.length) golpes = g.golpes;
      if (ritmo == null) ritmo = g.ritmo != null ? Math.min(cal.ritmoGeral * 1.5, Math.max(cal.ritmoGeral * 0.5, g.ritmo)) : cal.ritmoGeral;
    }
    // golpes distintos (tipo + poder), cada um com o seu cooldown; todos
    // começam prontos (por isso as partidas abrem com uma rajada)
    const vistos = new Map();
    for (const g of golpes) {
      const k = `${g.t}|${g.pw}`;
      if (!vistos.has(k)) vistos.set(k, { t: g.t, pw: g.pw, cd: g.pw <= 30 ? 2000 : cooldownDoPoder(g.pw) });
    }
    if (fonte.tmElemental && ![...vistos.values()].some((g) => g.pw >= 1800)) vistos.set('Z', { t: fonte.tmElemental, pw: 1800, cd: 60000 });
    if (![...vistos.values()].some((g) => g.pw <= 30)) vistos.set('basico', { t: tipos[0] ?? 'NORMAL', pw: 30, cd: 2000 });
    // golpe de 600 de mega: cooldown de 30 s
    if (/\b(mega|primal)\b/i.test(fonte.n)) for (const g of vistos.values()) if (g.pw === 600 && g.t === tipos[0]) g.cd = 30000;
    golpes = [...vistos.values()];
    return {
      lado, n: fonte.n, nv: fonte.nv, cs: fonte.cs ?? 0, tipos, A, D, hpMax: hp, alc: fonte.alc ?? u?.alc ?? esp?.alc ?? 1,
      ms: u?.ms ?? esp?.ms ?? 260, ritmo: Math.max(0.05, ritmo), golpes, origem,
      // cadência: espécie vista nos replays usa a dela; senão, pelo Speed base (rápido = 750 ms)
      cadencia: esp?.cadencia ?? ((ce?.b?.[5] ?? 80) >= 90 ? 750 : 1000),
    };
  }

  function catalogoDe(cat, fonte) {
    if (!cat) return null;
    if (fonte.speciesId != null && cat.porId?.[fonte.speciesId]) return cat.porId[fonte.speciesId];
    const id = cat.porNome?.[String(fonte.n).toLowerCase()];
    return id != null ? cat.porId[id] : null;
  }
  // stats estimados pela regra do jogo (IV médio, qualidade 1, sem potência)
  function estimarStats(ce, nv) {
    const s = (b) => (b + 2 * 16) * (nv / 100);
    return { hp: s(ce.b[0]), atk: s(ce.b[1]), def: s(ce.b[2]), spAtk: s(ce.b[3]), spDef: s(ce.b[4]), speed: s(ce.b[5]) };
  }
  // ataque/defesa a partir dos stats, na escala da calibração: ajusta uma
  // constante comparando com Pokémon calibrados de que temos o catálogo
  function estimarPorStats(fonte, ce, cal, cat) {
    const st = fonte.stats ?? (ce?.b ? estimarStats(ce, fonte.nv) : { atk: 100, spAtk: 100, def: 100, spDef: 100 });
    const aBruto = Math.log(((2 * fonte.nv) / 5 + 2) * Math.max(st.atk, st.spAtk) / 50);
    const dBruto = Math.log((st.def + st.spDef) / 2);
    if (!cal._escala) {
      const da = [];
      const dd = [];
      for (const [k, u] of cal.unidades) {
        const c = catalogoDe(cat, u);
        if (!c?.b || !cal.A.has(k) || !cal.D.has(k)) continue;
        const e = estimarStats(c, u.nv);
        da.push(cal.A.get(k) - Math.log(((2 * u.nv) / 5 + 2) * Math.max(e.atk, e.spAtk) / 50));
        dd.push(cal.D.get(k) - Math.log((e.def + e.spDef) / 2));
      }
      cal._escala = { a: media(da) ?? cal.media0, d: media(dd) ?? 0 };
    }
    return { A: aBruto + cal._escala.a, D: dBruto + cal._escala.d };
  }
  function porStats(fonte, st, esc) {
    return {
      A: Math.log(((2 * fonte.nv) / 5 + 2) * Math.max(st.atk, st.spAtk) / 50) + esc.a,
      D: Math.log((st.def + st.spDef) / 2) + esc.d,
    };
  }
  // escala real: compara o ataque/defesa calibrados dos seus Pokémon com os
  // stats deles na coleção (mesmo Pokémon, mesmo nível)
  function definirEscalaReal(cal, pares) {
    const da = [];
    const dd = [];
    for (const { n, nv, stats } of pares) {
      const k = chaveUnidade(n, nv);
      if (!stats || !cal.A.has(k) || !cal.D.has(k)) continue;
      const e = porStats({ nv }, stats, { a: 0, d: 0 });
      da.push(cal.A.get(k) - e.A);
      dd.push(cal.D.get(k) - e.D);
    }
    cal._escalaReal = da.length >= 2 ? { a: media(da), d: media(dd), n: da.length } : null;
    return cal._escalaReal;
  }

  function golpesDoCatalogo(ce, fonte) {
    if (!ce?.a?.length) return { golpes: [], ritmo: null };
    const nv = fonte.nv ?? 1;
    let lista = ce.a.filter((g) => g[5] <= nv && g[1] > 0);
    if (!lista.length) lista = ce.a.filter((g) => g[1] > 0);
    // speed: desconto no cooldown (regra do jogo)
    const sb = ce.b[5] ?? 0;
    const pot = Math.min(7, sb <= 120 ? sb / 20 : 6 + (sb - 120) / 40);
    const desc = pot * ((fonte.ivs?.speed ?? 16) / 32) / 100;
    let porSeg = 0;
    const golpes = lista.map((g) => {
      const cd = Math.max(400, g[4] * (1 - desc)) / 1000;
      porSeg += 1 / cd;
      return { t: g[2], pw: g[1], w: 1 / cd };
    });
    if (fonte.tmElemental) {
      porSeg += 1 / 60;
      golpes.push({ t: fonte.tmElemental, pw: 1800, w: 1 / 60 });
    }
    return { golpes, ritmo: porSeg };
  }

  // ======================================================================
  // Uma partida simulada
  // ======================================================================
  // ruído do modelo: a estimativa de ataque/defesa e o ritmo têm erro; sortear
  // um pouco a cada partida deixa a chance honesta (sem 0% e 100% falsos)
  const RUIDO = 0.14;
  function gauss(rnd) { return Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd()); }
  function rodada(meu, deles, rnd, { limite = 180000, registrar = false, ruido = RUIDO } = {}) {
    const todos = [...meu, ...deles].map((u) => ({
      ...u, hp: u.hpMax,
      A: u.A + (ruido ? gauss(rnd) * ruido : 0),
      D: u.D + (ruido ? gauss(rnd) * ruido : 0),
      ritmo: u.ritmo,
      lento: ruido ? Math.exp(gauss(rnd) * ruido * 0.5) : 1, pos: posDaCasa(u.cs, u.lado), prox: 0, dano: 0, recebido: 0, morreu: null, andar: 0,
      pronto: u.golpes.map(() => 0),
    }));
    const dt = 100;
    let t = 0;
    const vivos = (l) => todos.filter((u) => u.lado === l && u.hp > 0);
    const linha = [];
    let danoAte10 = 0;
    while (t < limite) {
      const v0 = vivos(0);
      const v1 = vivos(1);
      if (!v0.length || !v1.length) break;
      for (let i = 0; i < todos.length; i++) {
        const u = todos[i];
        if (u.hp <= 0) continue;
        const inimigos = u.lado === 0 ? v1 : v0;
        let alvo = null;
        let dist = Infinity;
        for (const e of inimigos) {
          if (e.hp <= 0) continue;
          const d = Math.max(Math.abs(e.pos.x - u.pos.x), Math.abs(e.pos.y - u.pos.y));
          if (d < dist || (d === dist && e.hp < alvo.hp)) { dist = d; alvo = e; }
        }
        if (!alvo) continue;
        if (dist > u.alc) {
          // anda uma casa por vez na direção do alvo
          u.andar += dt;
          if (u.andar >= u.ms) {
            u.andar = 0;
            u.pos = { x: u.pos.x + Math.sign(alvo.pos.x - u.pos.x), y: u.pos.y + Math.sign(alvo.pos.y - u.pos.y) };
          }
          continue;
        }
        if (t < u.prox) continue;
        // usa o golpe pronto que mais dói nesse alvo
        let g = null;
        let gi = -1;
        let melhor = -1;
        u.golpes.forEach((x, j) => {
          if (u.pronto[j] > t) return;
          const v = x.pw * efetividade(x.t, alvo.tipos) * (u.tipos.includes(x.t) ? STAB : 1);
          if (v > melhor) { melhor = v; g = x; gi = j; }
        });
        if (!g) { u.prox = t + 250; continue; }
        u.pronto[gi] = t + g.cd;
        const stab = u.tipos.includes(g.t) ? STAB : 1;
        const dano = Math.exp(u.A - alvo.D) * g.pw * efetividade(g.t, alvo.tipos) * stab * (0.85 + 0.15 * rnd());
        const util = Math.min(alvo.hp, dano);
        if (registrar) { linha.push([t, dano]); if (t <= 10000) danoAte10 += dano; }
        alvo.hp -= util;
        alvo.recebido += util;
        u.dano += util;
        if (alvo.hp <= 0) alvo.morreu = t;
        u.prox = t + u.cadencia * u.lento;
      }
      t += dt;
    }
    const hpPct = (l) => todos.filter((u) => u.lado === l).reduce((s, u) => s + Math.max(0, u.hp) / u.hpMax, 0);
    const v0 = vivos(0).length;
    const v1 = vivos(1).length;
    const venci = v1 === 0 && v0 > 0 ? 1 : v0 === 0 && v1 > 0 ? 0 : hpPct(0) >= hpPct(1) ? 1 : 0;
    return { venci, t, todos, linha, danoAte10 };
  }

  function rngSemente(seed) {
    let s = seed >>> 0 || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function simular(meusFontes, delesFontes, cal, cat, { vezes = 200, semente = 7 } = {}) {
    const meu = meusFontes.map((f) => montar(f, 0, cal, cat));
    const deles = delesFontes.map((f) => montar(f, 1, cal, cat));
    const rnd = rngSemente(semente);
    let vit = 0;
    const tempo = [];
    const porUnidade = [...meu, ...deles].map(() => ({ dano: 0, vivo: 0, recebido: 0 }));
    for (let i = 0; i < vezes; i++) {
      const r = rodada(meu, deles, rnd);
      vit += r.venci;
      tempo.push(r.t);
      r.todos.forEach((u, j) => {
        porUnidade[j].dano += u.dano;
        porUnidade[j].recebido += u.recebido;
        if (u.hp > 0) porUnidade[j].vivo++;
      });
    }
    const unidades = [...meu, ...deles].map((u, j) => ({
      ...u, danoMedio: porUnidade[j].dano / vezes, vivoPct: porUnidade[j].vivo / vezes, recebidoMedio: porUnidade[j].recebido / vezes,
    }));
    return { chance: vit / vezes, tempoMedio: media(tempo), unidades, meu: unidades.filter((u) => u.lado === 0), deles: unidades.filter((u) => u.lado === 1) };
  }

  // dano de um golpe "típico" de a em b e quantos acertos para derrubar
  // a contra b sozinhos: dano nos primeiros 10 s (rajada inicial) e em quanto tempo derruba
  function confronto(a, b) {
    const r = rodada([{ ...a, cs: 2, lado: 0 }], [{ ...b, cs: 2, lado: 1, hpMax: Infinity, A: -50 }], rngSemente(3), { limite: 90000, registrar: true, ruido: 0 });
    const dano = r.todos[1].recebido;
    const t10 = r.danoAte10 ?? 0;
    let seg = null;
    let soma = 0;
    for (const [t, d] of r.linha) { soma += d; if (soma >= b.hpMax) { seg = t / 1000; break; } }
    return { dano30: dano, dano10: t10, segundos: seg };
  }

  // time de um lado de uma partida salva, no formato de "fonte"
  function timeDaPartida(p, lado) {
    return p.units.filter((u) => u.g === lado).map((u) => ({ n: u.n, nv: u.nv, cs: u.cs, mhp: u.mhp, alc: u.alc, pid: u.pid }));
  }

  // acerto do simulador nas partidas já jogadas (cada uma prevista sem ela na calibração)
  function medirAcerto(partidas, cat, { maximo = 60, vezes = 60 } = {}) {
    const lista = partidas.filter((p) => p.meuG != null && (p.resultado === 'vitoria' || p.resultado === 'derrota')).slice(-maximo);
    let certo = 0;
    let brier = 0;
    const pares = [];
    for (const p of lista) {
      const cal = calibrar(partidas, { excluir: p.id });
      const r = simular(timeDaPartida(p, p.meuG), timeDaPartida(p, 1 - p.meuG), cal, cat, { vezes, semente: 11 });
      const real = p.resultado === 'vitoria' ? 1 : 0;
      if ((r.chance >= 0.5 ? 1 : 0) === real) certo++;
      brier += (r.chance - real) ** 2;
      pares.push([r.chance, real, p.id]);
    }
    return { partidas: lista.length, certo, acerto: lista.length ? certo / lista.length : null, brier: lista.length ? brier / lista.length : null, pares };
  }

  return { calibrar, montar, simular, confronto, timeDaPartida, medirAcerto, efetividade, posDaCasa, definirEscalaReal, chaveUnidade };
})();
if (typeof module !== 'undefined') module.exports = PkhSim;
