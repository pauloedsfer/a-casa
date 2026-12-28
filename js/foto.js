/* ============================================================
   Foto — a fotografia do cômodo, tratada como um artefato achado
   na casa (não como papel de parede). Começa velada: o jogador
   clica para revelar. Cada cômodo tem até 3 variações, trocadas
   conforme o segredo é descoberto:

     0 · limpa  — o cômodo como era
     1 · tensa  — algo mudou de lugar
     2 · podre  — depois que o segredo veio à tona

   Se o arquivo de imagem não existir, o componente se degrada
   com elegância: mostra a legenda e não quebra nada.

   Uso:
     const f = Foto.montar({
       destino: "#foto",
       id: "sala",                    // procura img/sala-0.jpg, -1, -2
       legenda: "sala de estar · 1998",
       velado: "clique para ver o cômodo onde você está",
       revelado: () => Estado.visitou("sala")   // opcional: já vem aberta
     });
     f.estagio(2);   // troca a imagem quando o selo é achado
   ============================================================ */

window.Foto = {
  montar(opts) {
    const alvo = document.querySelector(opts.destino);
    if (!alvo) return { estagio() {}, revelar() {} };

    const base = (opts.pasta || "../img/") + opts.id;
    const ext = opts.ext || ".jpg";

    const fig = document.createElement("div");
    fig.className = "foto";
    fig.innerHTML =
      '<div class="quadro">' +
        `<img id="img-${opts.id}" alt="${opts.legenda || ""}" src="${base}-0${ext}">` +
        `<div class="veu">${opts.velado || "clique para ver o cômodo onde você está"}</div>` +
      '</div>' +
      `<div class="legenda-foto">${opts.legenda || ""}</div>`;
    alvo.appendChild(fig);

    const quadro = fig.querySelector(".quadro");
    const img = fig.querySelector("img");
    let estagioAtual = 0;
    let revelada = false;

    // sem arquivo? some com a imagem, mantém a moldura e a legenda.
    img.addEventListener("error", () => { img.style.opacity = "0"; });

    // a luz viva (js/luz.js). null = placa sem suporte → fica a <img> comum
    const luz = window.Luz ? Luz.montar(quadro, {
      medo: () => (window.Casa ? Casa.getMedo() : 0),
      aoFalhar: () => { dica.hidden = true; }
    }) : null;
    const dica = document.createElement("div");
    dica.className = "dica-luz";
    dica.textContent = "mova a lanterna";
    dica.hidden = true;
    quadro.appendChild(dica);

    const iluminar = (n) => { if (luz) luz.foto(`${opts.id}-${n}`, `${base}-${n}${ext}`).then(mostrarDica).catch(() => {}); };
    function mostrarDica() {
      if (!revelada || !luz) return;
      dica.hidden = false;
      quadro.addEventListener("pointermove", () => dica.classList.add("some"), { once: true });
    }

    function revelar() {
      if (revelada) return;
      revelada = true;
      fig.classList.add("revelada");
      fig.removeAttribute("role"); fig.removeAttribute("tabindex");
      if (luz) { luz.acender(); mostrarDica(); }
      if (opts.aoRevelar) opts.aoRevelar();
    }

    // velada, a foto é um botão — também para quem joga pelo teclado
    fig.setAttribute("role", "button"); fig.setAttribute("tabindex", "0");
    fig.addEventListener("click", (e) => { e.stopPropagation(); revelar(); });
    fig.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); revelar(); } });

    // já visitou antes? a foto já vem revelada.
    const jaAberta = !!(opts.revelado && opts.revelado());

    // o cômodo costuma pedir o estágio logo em seguida; esperar um tique
    // evita baixar a foto -0 de quem já vai ver a -2
    setTimeout(() => { fig.dataset.pronta = "1"; iluminar(estagioAtual); if (jaAberta) revelar(); }, 0);

    return {
      revelar,
      // troca a variação e a degradação visual
      estagio(n) {
        if (n === estagioAtual) return;
        estagioAtual = n;
        fig.classList.toggle("tensa", n === 1);
        fig.classList.toggle("podre", n >= 2);
        if (!fig.dataset.pronta) { img.src = `${base}-${n}${ext}`; return; }
        if (luz && luz.vivo) { iluminar(n); img.src = `${base}-${n}${ext}`; }   // dissolve na própria luz
        else {
          iluminar(n);
          img.style.opacity = "0";
          setTimeout(() => { img.src = `${base}-${n}${ext}`; img.style.opacity = "1"; }, 450);
        }
        revelar();
      },
      elemento: fig
    };
  }
};
