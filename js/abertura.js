/* ============================================================
   Abertura — a porta em tela cheia. Bater duas vezes abre a casa
   e dispara o evento "casa:entrou". O primeiro toque também é o
   gesto que libera o áudio (por isso o som funciona daqui pra frente).
   ============================================================ */

(() => {
  "use strict";
  const overlay = document.getElementById("porta-overlay");
  if (!overlay) return;

  // quem volta de um cômodo já está DENTRO: não precisa bater de novo, mas a
  // porta aparece e se abre sozinha. (Antes ela era removida aqui, e como o
  // HTML já a tinha desenhado, o que se via era só uma piscada.)
  let dentro = false;
  try { dentro = sessionStorage.getItem("acasa_dentro") === "1"; } catch {}

  const folha = document.getElementById("porta-folha");
  const luz = document.getElementById("porta-luz");
  const legenda = document.getElementById("porta-legenda");
  const madeira = window.Luz ? Luz.porta(folha) : null;   // sem WebGL fica a porta em CSS
  let batidas = 0;
  let abrindo = false;

  function knock() {
    Casa.audio.iniciar();                 // gesto do usuário libera o áudio
    Casa.audio.batida(150, 0.07, 0.35);
    setTimeout(() => Casa.audio.batida(112, 0.08, 0.30), 110);
  }

  overlay.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); overlay.click(); } });
  overlay.focus({ preventScroll: true });

  overlay.addEventListener("click", (e) => {
    e.stopPropagation();                  // não vaza pro jogo por trás
    if (abrindo) return;
    batidas++;
    knock();
    folha.classList.remove("treme"); void folha.offsetWidth; folha.classList.add("treme");
    if (madeira) madeira.fresta(batidas * 0.9);
    luz.style.opacity = String(Math.min(0.15 + batidas * 0.18, 0.7));
    if (batidas === 1) legenda.textContent = "mais uma.";
    else abrir();
  });

  if (dentro) {
    legenda.textContent = "";
    if (madeira) madeira.fresta(1.2);
    // dois quadros para a madeira existir na tela antes de girar
    setTimeout(abrir, 420);
  }
  // botão "voltar" do navegador pode restaurar a página congelada no meio do giro
  window.addEventListener("pageshow", (e) => { if (e.persisted) overlay.remove(); });

  function abrir() {
    if (abrindo) return;
    abrindo = true;
    legenda.textContent = "";
    folha.classList.remove("treme");
    luz.style.opacity = "1";
    if (Casa.audio.iniciado || !dentro) Casa.audio.batida(58, 1.4, 0.42);        // baque grave: a porta cede
    overlay.classList.add("abrindo");        // fase 1: a porta gira (1.15s)
    setTimeout(() => overlay.classList.add("saindo"), 750);   // fase 2: o fade já entra enquanto ela gira
    setTimeout(() => {                        // fase 3: some e entra na casa
      if (madeira) madeira.fim();
      overlay.remove();
      try { sessionStorage.setItem("acasa_dentro", "1"); } catch {}
      window.dispatchEvent(new Event("casa:entrou"));
    }, 1450);
  }
})();
