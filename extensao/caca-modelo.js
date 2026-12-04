// Onde caçar: estima abates/h, XP/h e ouro/h de um Pokémon em cada hunt.
// Roda no painel do jogo (mundo da página) e nos testes (Node).
//
// Regras do jogo (shared/ do pokeidle.io):
//  - XP por abate = xpDoNivel(nível da hunt), igual para qualquer espécie
//    (recompensa-hunt.mjs / sell-value.mjs). Ouro = ouroPorKillDoNivel + loot.
//  - Dano = ((2·nível/5 + 2)·poder·A/D)/50 + 2, × STAB 1,5 × efetividade
//    amplificada na hunt (2 → 2,5; 0,5 → 0,33) × sorte 0,85–1.
//  - HP do selvagem = máx(24, hp·12) × multHpSelvagem (5), IV 1–32.
//  - Intervalo entre golpes 0,9 s e Investida (poder 30, 2 s), menos 10 ms por
//    ponto de IV de Speed (piso 0,4 s); as recargas dos golpes têm o desconto do
//    Speed (cooldown-golpes.mjs).
//  - TM AoE: todo golpe acerta quem estiver no 11×11 em volta do herói; o
//    Z-move (poder 2.800 na hunt, 60 s) acerta o 3×3 do alvo.
//  - Bicicleta: o passo na hunt fica 2× (comum) a 3,5× (lendária) mais rápido.
//
// O que não está no cliente é o desenho do mapa (onde nascem os selvagens).
// O ritmo de cada mapa (casas andadas por onda, alvos por golpe com AoE, pausa
// entre ondas) começa num valor padrão e é aprendido nas hunts em que você caça.
(function (raiz) {
  'use strict';

  const R = {
    sorte: 0.925,
    stab: 1.5,
    gapMs: 900,
    investidaPw: 30,
    investidaCdMs: 2000,
    pisoMs: 400,
    msPorIvSpd: 10,
    hpMult: 12,
    hpMin: 24,
    zPw: 2800,
    zCdMs: 60000,
    maxMobs: 16,
    passoPeMs: 600, // passo do herói a pé (casa a casa), se ainda não foi medido
  };
  // Valores iniciais do ritmo do mapa, antes de medir (ajustados pelas medições)
  const PADRAO = {
    casasPorAlvo: 3.2, // sem AoE: casas andadas até o próximo selvagem
    casasPorGrupo: 4.5, // com AoE: casas andadas até o próximo bando
    alvosPorGolpe: 4, // com AoE: selvagens no 11×11 a cada golpe (no máx. o bando)
    pausaOndaS: 1.3, // espera média pela próxima onda
    casasPivo: 1, // selvagem a mais do Prey nasce no bando que já existe: só a virada
  };

  const XP_ANCORA = 0.6 * 150 ** 2;
  const xpDoNivel = (n) => (n <= 150 ? Math.floor((6 * n * n) / 10) + 8 : Math.round(XP_ANCORA * (n / 150) ** 1.25));
  const EXP_OURO = Math.log(6000 / 36) / Math.log(5000);
  const TETO_OURO = Math.round(36 * 25000 ** EXP_OURO);
  const ouroKill = (n) => Math.min(TETO_OURO, Math.max(1, Math.round(36 * Math.max(1, n) ** EXP_OURO)));
  const alvoRenda = (n) => Math.round((n <= 25000 ? ouroKill(n) : TETO_OURO * (n / 25000) ** 0.3) * 1.15);
  const ouroDoAbate = (n) => ouroKill(n) + Math.max(0, alvoRenda(n) - ouroKill(n));

  const ampliar = (v, f = 1.5) => (v === 0 || v === 1 ? v : v > 1 ? 1 + (v - 1) * f : v / f);

  function efetividade(tabela, diag, atq, d1, d2) {
    const um = (def) => {
      if (!def) return 1;
      const linha = tabela[atq] ?? {};
      if (linha[def] != null) return linha[def];
      if (atq === def && diag[atq] != null) return diag[atq];
      return 1;
    };
    return um(d1) * (d2 && d2 !== d1 ? um(d2) : 1);
  }

  const danoBase = (nivel, pw, a, d) => ((((2 * nivel) / 5 + 2) * pw * Math.max(1, a)) / Math.max(1, d)) / 50 + 2;

  const statSelvagem = (base, nivel, iv = 16) => ((Number(base) || 0) + 2 * iv) * nivel / 100;

  // Os golpes do Pokémon prontos para a luta contra uma espécie
  function golpesContra(pk, alvo, ctx) {
    const ef = (tipo) => ampliar(efetividade(ctx.tabela, ctx.diag, tipo, alvo.tipos[0], alvo.tipos[1]), ctx.ampliacao);
    const defDe = (cat) => (cat === 'PHYSICAL' ? alvo.def : alvo.spDef);
    const ataDe = (cat) => (cat === 'PHYSICAL' ? pk.stats.atk : pk.stats.spAtk);
    const mult = (ctx.calib ?? 1) * (alvo.multPrey ?? 1) * (alvo.multExtra ?? 1);
    const lista = [];
    for (const g of pk.golpes) {
      const e = ef(g.tipo);
      if (!e) continue;
      const stab = pk.tipos.includes(g.tipo) ? R.stab : 1;
      lista.push({ nome: g.nome, d: danoBase(pk.nivel, g.pw, ataDe(g.cat), defDe(g.cat)) * stab * e * R.sorte * mult, cd: g.cdMs / 1000, area: 'aoe' });
    }
    if (pk.z) {
      const cat = pk.z.fisico ? 'PHYSICAL' : 'SPECIAL';
      const e = ef(pk.z.tipo);
      if (e) lista.push({ nome: 'Z-Move', d: danoBase(pk.nivel, R.zPw, ataDe(cat), defDe(cat)) * R.stab * e * R.sorte * mult, cd: pk.z.cdMs / 1000, area: 'z' });
    }
    // Investida: no 1º tipo, ou no 2º se o alvo for imune ao 1º
    let tInv = pk.tipos[0];
    if (pk.tipos[1] && !ef(tInv)) tInv = pk.tipos[1];
    const inv = { nome: 'Investida', d: danoBase(pk.nivel, R.investidaPw, pk.stats.atk, alvo.def) * R.stab * ef(tInv) * R.sorte * mult, cd: pk.investidaCdMs / 1000, area: 'aoe' };
    lista.sort((a, b) => b.d - a.d);
    return { golpes: lista, inv };
  }

  // Simula a caçada de várias ondas: o herói anda até um bando (ou um selvagem,
  // sem AoE), bate até derrubar todos e segue. As recargas correm enquanto anda.
  // Os selvagens a mais do Prey (spawn) nascem nos bandos que já existem: com
  // AoE caem nos mesmos golpes; sem AoE custam só a virada para o vizinho.
  function simularOndas(pk, especies, ritmo, ctx, ondas = 6) {
    const N = especies.n;
    const aoe = !!pk.aoe;
    const k = aoe ? Math.max(1, Math.min(N, ritmo.alvosPorGolpe)) : 1;
    const passoS = pk.passoMs / 1000;
    const andarGrupo = (aoe ? ritmo.casasPorGrupo : ritmo.casasPorAlvo) * passoS;
    const andarPivo = ritmo.casasPivo * passoS;
    const gap = pk.gapMs / 1000;
    let semente = 7;
    const rnd = () => ((semente = (semente * 16807) % 2147483647) - 1) / 2147483646;
    const sortearEsp = () => {
      let x = rnd() * especies.pesoTotal;
      for (const e of especies.lista) { if (x < e.peso) return e; x -= e.peso; }
      return especies.lista[0];
    };
    const novoMob = (esp) => ({ esp, hp: esp.hpDe(1 + Math.floor(rnd() * 32)), golpes: 0 });
    // a composição de uma onda: grupos com a caminhada até cada um
    function onda() {
      const grupos = [];
      for (let i = 0; i < N; i += k) {
        const mobs = [];
        for (let j = i; j < Math.min(N, i + k); j++) mobs.push(novoMob(sortearEsp()));
        grupos.push({ andar: andarGrupo, mobs });
      }
      let g = 0;
      for (const e of especies.extras) {
        for (let q = 0; q < e.qtd; q++) {
          const m = novoMob(e.esp);
          if (aoe) grupos[g++ % grupos.length].mobs.push(m);
          else grupos.push({ andar: andarPivo, mobs: [m] });
        }
      }
      return grupos;
    }
    const prontos = new Map();
    let t = 0;
    let golpesDados = 0;
    let abates = 0;
    let umGolpe = 0;
    let total = 0;
    for (let o = 0; o < ondas; o++) {
      for (const grupo of onda()) {
        t += grupo.andar;
        const mobs = grupo.mobs;
        total += mobs.length;
        let vivos = mobs.length;
        let guarda = 0;
        while (vivos > 0 && guarda++ < 5000) {
          const alvo = mobs.find((m) => m.hp > 0);
          const gs = alvo.esp.combate;
          let usar = null;
          for (const gg of gs.golpes) if ((prontos.get(gg.nome) ?? 0) <= t) { usar = gg; break; }
          if (!usar && (prontos.get('Investida') ?? 0) <= t) usar = gs.inv;
          if (!usar) {
            let prox = prontos.get('Investida') ?? 0;
            for (const gg of gs.golpes) prox = Math.min(prox, prontos.get(gg.nome) ?? 0);
            t = Math.max(t, prox);
            continue;
          }
          prontos.set(usar.nome, t + usar.cd);
          golpesDados++;
          // AoE: o bando todo; Z-move: o 3×3 do alvo (cerca de metade do bando)
          const atinge = !aoe ? [alvo] : usar.area === 'z' ? mobs.filter((m) => m.hp > 0).slice(0, Math.max(1, Math.ceil(vivos / 2))) : mobs.filter((m) => m.hp > 0);
          for (const m of atinge) {
            const d = m.esp === alvo.esp ? usar.d : (m.esp.combate.golpes.find((x) => x.nome === usar.nome) ?? m.esp.combate.inv).d;
            m.hp -= d;
            m.golpes++;
            if (m.hp <= 0) { vivos--; abates++; if (m.golpes === 1) umGolpe++; }
          }
          t += gap;
        }
      }
      t += ritmo.pausaOndaS;
    }
    return { s: t / ondas, abatesPorOnda: abates / ondas, mobsPorOnda: total / ondas, golpesPorAbate: golpesDados / Math.max(1, abates), umGolpe: abates ? umGolpe / abates : 0 };
  }

  // Estima uma hunt. `pk` já com golpes, stats, AoE, Z e passo; `mapa` = ritmo aprendido
  function estimarHunt(hunt, pk, ctx, mapa) {
    const ritmo = { ...PADRAO, ...(ctx.padrao ?? {}), ...(mapa ?? {}) };
    const lista = [];
    let pesoTotal = 0;
    for (const e of hunt.especies ?? []) {
      const info = ctx.especie(e.pokeId);
      if (!info) return null;
      const nivel = hunt.nivel;
      const prey = ctx.prey?.(e.pokeId) ?? null; // { dano: mult, spawn: extras }
      const alvo = {
        tipos: info.tipos,
        def: statSelvagem(info.base.def, nivel),
        spDef: statSelvagem(info.base.spDef, nivel),
        multPrey: prey?.dano ?? 1,
        multExtra: ctx.multDano?.(info, pk) ?? 1, // dia sazonal e Bestiário
      };
      const hpReal = ctx.hpVisto?.(e.pokeId, nivel); // HP médio visto no campo
      const hpDe = (iv) => {
        const calc = Math.max(R.hpMin, Math.round(statSelvagem(info.base.hp, nivel, iv) * R.hpMult)) * (ctx.multHp ?? 5);
        if (!hpReal) return calc;
        const medio = Math.max(R.hpMin, Math.round(statSelvagem(info.base.hp, nivel, 16.5) * R.hpMult)) * (ctx.multHp ?? 5);
        return calc * (hpReal / medio);
      };
      const peso = Number(e.pontos) || 1;
      pesoTotal += peso;
      lista.push({ pokeId: e.pokeId, nome: info.nome, peso, hpDe, combate: golpesContra(pk, alvo, ctx), tipos: info.tipos, prey });
    }
    if (!lista.length) return null;
    const n = Math.min(R.maxMobs, Math.max(1, Math.round(pesoTotal)));
    // Prey de spawn: até 5 a mais por espécie em cada onda
    const extras = [];
    for (const esp of lista) {
      const q = Math.min(5, Math.max(0, Math.round(esp.prey?.spawn ?? 0)));
      if (q > 0) extras.push({ esp, qtd: q });
    }
    const sim = simularOndas(pk, { n, lista, pesoTotal, extras }, ritmo, ctx);
    if (!Number.isFinite(sim.s) || sim.abatesPorOnda < sim.mobsPorOnda * 0.99) return { inviavel: true };
    const kph = (sim.mobsPorOnda / sim.s) * 3600;
    const xp = xpDoNivel(hunt.nivel);
    const ouro = ouroDoAbate(hunt.nivel);
    const melhor = lista.slice().sort((a, b) => b.peso - a.peso)[0];
    return {
      kph,
      xpH: kph * xp,
      ouroH: kph * ouro,
      xpAbate: xp,
      ouroAbate: ouro,
      golpesPorAbate: sim.golpesPorAbate,
      umGolpe: sim.umGolpe,
      mobsOnda: sim.mobsPorOnda,
      prey: lista.some((e) => e.prey) ? { dano: Math.max(...lista.map((e) => e.prey?.dano ?? 1)), spawn: extras.reduce((t, e) => t + e.qtd, 0) } : null,
      melhorGolpe: melhor.combate.golpes[0]?.nome ?? 'Investida',
      ef: melhor.combate.golpes[0] ? null : null,
      especie: melhor.nome,
      tipos: melhor.tipos,
    };
  }

  raiz.PkhCaca = { R, PADRAO, xpDoNivel, ouroDoAbate, ampliar, efetividade, danoBase, statSelvagem, golpesContra, simularOndas, estimarHunt };
  if (typeof module === 'object' && module.exports) module.exports = raiz.PkhCaca;
})(typeof globalThis !== 'undefined' ? globalThis : this);
