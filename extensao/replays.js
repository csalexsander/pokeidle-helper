/* global PKH_CATEGORIAS, pkhResumoMarkdown, pkhTextoParaIA, pkhFmtTempo */
(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nomeCat = (c) => PKH_CATEGORIAS[c]?.nome ?? c;

  let indice = [];

  for (const [k, v] of Object.entries(PKH_CATEGORIAS)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = v.nome;
    $('fCategoria').appendChild(o);
  }

  function toast(txt) {
    const t = $('toast');
    t.textContent = txt;
    t.classList.add('on');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('on'), 1600);
  }

  async function carregar() {
    ({ pkhIndice: indice = [] } = await chrome.storage.local.get('pkhIndice'));
    opcoesDosFiltros();
    pintar();
  }

  const registro = async (id) => (await chrome.storage.local.get(`pkhRp:${id}`))[`pkhRp:${id}`];

  function baixar(nome, conteudo, tipo) {
    const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const nomeArquivo = (m, ext) => {
    const d = new Date(m.criadoEm ?? m.salvoEm);
    const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    const op = String(m.oponente ?? 'partida').replace(/[^\w-]+/g, '_').slice(0, 30);
    return `pokeidle_${m.categoria}_${data}_vs_${op}.${ext}`;
  };

  // ---- filtros de jogador e de Pokémon
  const MAX_PK = 5;
  const pkSelecionados = [];
  const nomeDoPokemon = (txt) => String(txt).replace(/\s+Nv\s+[\d.,]+$/i, '').trim();
  const chave = (s) => String(s ?? '').trim().toLowerCase();

  function opcoesDosFiltros() {
    const jogadores = new Set();
    const pokemons = new Set();
    for (const m of indice) {
      for (const l of m.lados ?? []) {
        for (const n of l.nicks ?? []) if (n && n !== m.meuNick) jogadores.add(n);
        for (const p of l.pokemons ?? []) pokemons.add(nomeDoPokemon(p));
      }
    }
    const atual = $('fJogador').value;
    $('fJogador').innerHTML = '<option value="">Qualquer jogador</option>'
      + [...jogadores].sort((x, y) => x.localeCompare(y)).map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    $('fJogador').value = jogadores.has(atual) ? atual : '';
    $('pkLista').innerHTML = [...pokemons].sort((x, y) => x.localeCompare(y)).map((n) => `<option value="${esc(n)}">`).join('');
  }

  function pintarChips() {
    $('pkChips').innerHTML = pkSelecionados.map((n, i) => `<span class="chip">${esc(n)}<button data-i="${i}" title="Remover">×</button></span>`).join('');
    $('pkEntrada').disabled = pkSelecionados.length >= MAX_PK;
    $('pkEntrada').placeholder = pkSelecionados.length >= MAX_PK ? 'Máximo de 5 Pokémon' : 'Adicionar Pokémon (até 5)…';
  }

  function adicionarPokemon() {
    const v = $('pkEntrada').value.trim();
    if (!v || pkSelecionados.length >= MAX_PK) return;
    // usa o nome como aparece nos replays, se existir
    const conhecido = [...$('pkLista').options].map((o) => o.value).find((n) => chave(n) === chave(v)) ?? v;
    if (!pkSelecionados.some((n) => chave(n) === chave(conhecido))) pkSelecionados.push(conhecido);
    $('pkEntrada').value = '';
    pintarChips();
    pintar();
  }
  $('pkEntrada').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); adicionarPokemon(); } });
  $('pkEntrada').addEventListener('change', adicionarPokemon); // escolher na lista sugerida
  $('pkChips').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    pkSelecionados.splice(Number(b.dataset.i), 1);
    pintarChips();
    pintar();
  });
  $('limparFiltros').addEventListener('click', () => {
    for (const id of ['fCategoria', 'fResultado', 'fJogador', 'fBusca', 'pkLado']) $(id).value = '';
    $('pkFechado').checked = false;
    pkSelecionados.length = 0;
    pintarChips();
    pintar();
  });

  // lados da partida que podem contar para o filtro de Pokémon
  function ladosPermitidos(m) {
    const quais = $('pkLado').value;
    return (m.lados ?? []).filter((_, g) => {
      if (!quais || m.meuG == null) return true;
      return quais === 'meu' ? g === m.meuG : g !== m.meuG;
    });
  }

  function passaPokemon(m) {
    if (!pkSelecionados.length) return true;
    const alvos = pkSelecionados.map(chave);
    const fechado = $('pkFechado').checked;
    return ladosPermitidos(m).some((l) => {
      const time = new Set((l.pokemons ?? []).map((p) => chave(nomeDoPokemon(p))));
      // time fechado: o mesmo time tem TODOS os selecionados; senão, basta um
      return fechado ? alvos.every((n) => time.has(n)) : alvos.some((n) => time.has(n));
    });
  }

  function filtrados() {
    const cat = $('fCategoria').value;
    const res = $('fResultado').value;
    const jogador = $('fJogador').value;
    const busca = $('fBusca').value.trim().toLowerCase();
    return indice.filter((m) => (!cat || m.categoria === cat)
      && (!res || m.resultado === res)
      && (!jogador || (m.lados ?? []).some((l) => (l.nicks ?? []).includes(jogador)))
      && passaPokemon(m)
      && (!busca || JSON.stringify([m.oponente, m.lados]).toLowerCase().includes(busca)));
  }

  function pintar() {
    const lista = filtrados();
    const host = $('lista');
    const algumFiltro = lista.length !== indice.length;
    $('contagem').textContent = algumFiltro ? `${lista.length} de ${indice.length}` : `${indice.length} no total`;
    if (!indice.length) {
      host.innerHTML = '<div class="vazio">Nenhum replay salvo ainda.<br>Com a gravação ligada no painel de configuração, as partidas de PvP são salvas automaticamente quando terminam.</div>';
      return;
    }
    if (!lista.length) {
      host.innerHTML = '<div class="vazio">Nenhum replay com esses filtros.</div>';
      return;
    }
    host.innerHTML = lista.map((m) => {
      const d = new Date(m.criadoEm ?? m.salvoEm);
      const res = m.resultado === 'vitoria' ? '<span class="res vitoria">Vitória</span>'
        : m.resultado === 'derrota' ? '<span class="res derrota">Derrota</span>'
          : '<span class="res mudo">Partida</span>';
      const delta = typeof m.delta === 'number' ? ` <span class="${m.delta >= 0 ? 'vitoria' : 'derrota'}">${m.delta >= 0 ? '+' : ''}${m.delta} pts</span>` : '';
      const lados = (m.lados ?? []).map((l, g) => {
        const quem = esc(l.nicks.join(', ') || (g === 0 ? 'Lado A' : 'Lado B'));
        const sel = new Set(pkSelecionados.map(chave));
        const pks = l.pokemons.map((p) => (sel.has(chave(nomeDoPokemon(p))) ? `<span class="marcado">${esc(p)}</span>` : esc(p))).join(', ');
        return `<b>${quem}${m.meuG === g ? ' (você)' : ''}:</b> ${pks}`;
      }).join('<br>');
      return `<div class="rp" data-id="${esc(m.id)}">
        <div class="cab">${res}${delta}
          <span class="cat">${esc(nomeCat(m.categoria))}</span>
          <span>contra <b>${esc(m.oponente ?? '?')}</b></span>
          <span class="mudo">${d.toLocaleString('pt-BR')} · ${pkhFmtTempo(m.duracaoMs)}</span></div>
        <div class="times">${lados}</div>
        <div class="botoes">
          <button data-acao="assistir">▶ Assistir</button>
          <button class="sec" data-acao="ia">Copiar para IA</button>
          <button class="sec" data-acao="ver">Ver resumo</button>
          <button class="sec" data-acao="md" title="Resumo em Markdown">.md</button>
          <button class="sec" data-acao="json" title="Replay completo, quadro a quadro">.json</button>
          <button class="perigo" data-acao="apagar" title="Apagar">✕</button>
        </div>
      </div>`;
    }).join('');
  }

  $('lista').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-acao]');
    if (!btn) return;
    const id = btn.closest('.rp').dataset.id;
    const m = indice.find((x) => x.id === id);
    const reg = await registro(id);
    if (!m || !reg) return toast('Replay não encontrado');
    const cat = nomeCat(reg.categoria);
    switch (btn.dataset.acao) {
      case 'assistir':
        chrome.tabs.create({ url: chrome.runtime.getURL(`player.html?id=${encodeURIComponent(id)}`) });
        break;
      case 'ia':
        await navigator.clipboard.writeText(pkhTextoParaIA(reg, cat));
        toast('Copiado! Agora é só colar na IA');
        break;
      case 'ver':
        $('dlgTitulo').textContent = `${cat} contra ${m.oponente ?? '?'}`;
        $('dlgTexto').textContent = pkhResumoMarkdown(reg, cat);
        $('dlg').dataset.id = id;
        $('dlg').showModal();
        break;
      case 'md':
        baixar(nomeArquivo(m, 'md'), pkhResumoMarkdown(reg, cat), 'text/markdown');
        break;
      case 'json':
        baixar(nomeArquivo(m, 'json'), JSON.stringify(reg, null, 2), 'application/json');
        break;
      case 'apagar':
        if (!confirm('Apagar este replay?')) return;
        indice = indice.filter((x) => x.id !== id);
        await chrome.storage.local.remove(`pkhRp:${id}`);
        await chrome.storage.local.set({ pkhIndice: indice });
        pintar();
        break;
      default:
        break;
    }
  });

  $('dlgFechar').addEventListener('click', () => $('dlg').close());
  $('dlgCopiar').addEventListener('click', async () => {
    const reg = await registro($('dlg').dataset.id);
    if (!reg) return;
    await navigator.clipboard.writeText(pkhTextoParaIA(reg, nomeCat(reg.categoria)));
    toast('Copiado! Agora é só colar na IA');
  });

  $('exportarTudo').addEventListener('click', async () => {
    if (!indice.length) return toast('Nada para exportar');
    const todos = await chrome.storage.local.get(indice.map((m) => `pkhRp:${m.id}`));
    const lista = indice.map((m) => todos[`pkhRp:${m.id}`]).filter(Boolean);
    baixar(`pokeidle_replays_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(lista), 'application/json');
  });

  $('apagarTudo').addEventListener('click', async () => {
    if (!indice.length) return;
    if (!confirm(`Apagar os ${indice.length} replays salvos? Não dá para desfazer.`)) return;
    await chrome.storage.local.remove([...indice.map((m) => `pkhRp:${m.id}`), 'pkhIndice']);
    indice = [];
    pintar();
  });

  for (const id of ['fCategoria', 'fResultado', 'fJogador', 'fBusca', 'pkLado', 'pkFechado']) $(id).addEventListener('input', pintar);
  chrome.storage.onChanged.addListener((mud, area) => { if (area === 'local' && mud.pkhIndice) carregar(); });

  carregar();
})();
