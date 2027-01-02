// Bedienfeld: Bereiche, am Handy die Leiste von unten, Plus/Minus bei Zahlen und kurze Meldungen.
// Was die Strecke betrifft, steht in app.js.
(function (root) {
  const $ = (id) => document.getElementById(id);
  const phone = matchMedia("(max-width: 760px)");
  const panel = $("panel"), body = document.body, grip = $("grip");
  const tabs = [...$("tabs").children], pane = (tab) => $(tab.getAttribute("aria-controls"));

  // ---- Bereiche ----
  // Am Handy gibt es drei Stellungen: peek (nur die Kurzfassung), half und full.
  function sheet(state) {
    body.dataset.sheet = state;
    grip.setAttribute("aria-expanded", String(state !== "peek"));
    mark();
  }
  let active = tabs[0];
  function mark() {
    const shown = !phone.matches || body.dataset.sheet !== "peek";
    for (const tab of tabs) {
      tab.setAttribute("aria-selected", String(tab === active));
      tab.classList.toggle("on", tab === active && shown);
      tab.tabIndex = tab === active ? 0 : -1;
      pane(tab).hidden = tab !== active;
    }
    $("panes").inert = !shown; // zugeklappt nicht mit der Tabulatortaste erreichbar
  }
  function open(id) {
    const same = active.id === id;
    active = $(id);
    if (!same) $("panes").scrollTop = 0;
    if (phone.matches && body.dataset.sheet === "peek") sheet("half");
    else mark();
  }
  for (const tab of tabs) {
    tab.onclick = () => (phone.matches && tab === active && body.dataset.sheet !== "peek" ? sheet("peek") : open(tab.id));
    tab.onkeydown = (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      open(next.id);
      next.focus();
    };
  }

  // ---- Ziehen am Griff ----
  const head = $("sheet-head");
  let drag = null, dragged = false;
  head.onpointerdown = (e) => {
    dragged = false;
    if (phone.matches) drag = { y: e.clientY, h: panel.offsetHeight, last: e.clientY, at: e.timeStamp, v: 0 };
  };
  addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!dragged && Math.abs(e.clientY - drag.y) < 6) return;
    dragged = true;
    drag.v = (drag.last - e.clientY) / Math.max(1, e.timeStamp - drag.at); // Punkte je ms, nach oben positiv
    drag.last = e.clientY;
    drag.at = e.timeStamp;
    panel.classList.add("dragging");
    panel.style.height = `${Math.max(120, Math.min(innerHeight - 40, drag.h + drag.y - e.clientY))}px`;
  });
  const drop = () => {
    if (!drag) return;
    const { v } = drag, share = panel.offsetHeight / innerHeight;
    drag = null;
    if (!dragged) return;
    panel.classList.remove("dragging");
    panel.style.height = "";
    const order = ["peek", "half", "full"];
    const near = share < 0.35 ? 0 : share < 0.72 ? 1 : 2;
    const from = order.indexOf(body.dataset.sheet);
    sheet(order[Math.abs(v) > 0.4 ? Math.max(0, Math.min(2, from + Math.sign(v))) : near]);
  };
  addEventListener("pointerup", drop);
  addEventListener("pointercancel", drop);
  grip.onclick = () => {
    if (dragged) return void (dragged = false); // war ein Ziehen
    if (body.dataset.sheet === "peek") open("tab-route");
    else sheet("peek");
  };

  // ---- Plus und Minus bei Zahlen ----
  for (const input of document.querySelectorAll("input[data-step]")) {
    const box = document.createElement("span"), title = input.closest("label").querySelector("span").firstChild.textContent.trim();
    box.className = "stepper";
    input.setAttribute("aria-label", title);
    input.replaceWith(box);
    const button = (sign, text, word) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.setAttribute("aria-label", `${title} ${word}`);
      b.onclick = (e) => {
        e.preventDefault(); // die Beschriftung würde sonst das Feld öffnen
        const v = (input.valueAsNumber || 0) + sign * Number(input.dataset.step);
        input.value = Math.round(Math.max(Number(input.min), Math.min(Number(input.max), v)) * 10) / 10;
        for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
      };
      return b;
    };
    box.append(button(-1, "−", "verringern"), input, button(1, "+", "erhöhen"));
  }

  // ---- Meldung mit Rückgängig ----
  let timer = 0;
  function toast(text, undo) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Rückgängig";
    button.onclick = () => {
      $("toast").hidden = true;
      undo();
    };
    $("toast").replaceChildren(text, button);
    $("toast").hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => ($("toast").hidden = true), 8000);
  }
  $("error-close").onclick = () => ($("error").hidden = true);

  // Das Höhenprofil liegt am PC unter der Karte, am Handy im Bereich Strecke.
  const place = () => {
    (phone.matches ? $("profile-slot") : document.querySelector("main")).append($("profile-box"));
    mark();
  };
  phone.addEventListener("change", place);
  place();

  root.Panel = {
    phone, open, sheet, toast,
    get active() { return active.id; },
    // So viel der Karte verdeckt das Bedienfeld unten.
    get covered() { return phone.matches ? panel.offsetHeight : 0; },
  };
})(this);
