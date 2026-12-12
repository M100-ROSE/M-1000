// M-1000 — script mínimo da página inicial.
// Atualiza o ano exibido no rodapé; sem ele, o HTML traz um ano reserva.
(function () {
  "use strict";

  var elementoAno = document.getElementById("ano-atual");
  if (elementoAno) {
    elementoAno.textContent = String(new Date().getFullYear());
  }
})();
