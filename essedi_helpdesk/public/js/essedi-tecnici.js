/*
 * Aiuti per i tecnici nelle pagine dell'Helpdesk, senza modificare il codice di Helpdesk.
 *
 *  - Pagina del ticket (/helpdesk/tickets/0012): in cima alla conversazione compare una
 *    fascia colorata con il contratto dell'azienda del ticket, letto dalla scheda
 *    dell'azienda (campi copiati da Contratti & Scadenze):
 *      verde      contratto attivo, con livello, tempi e scadenza;
 *      arancione  contratto attivo che scade entro 30 giorni, o contratto da attivare;
 *      rosso      contratto scaduto o nessun contratto: intervento a preventivo;
 *      grigio     ticket senza azienda.
 *  - Elenco dei ticket (/helpdesk/tickets): nell'intestazione compare la casella
 *    "Cerca seriale o IMEI". Confronta numero di serie e IMEI dei ticket ignorando
 *    maiuscole, spazi e trattini, e mostra i ticket trovati.
 *
 * Usa solo i metodi standard di lettura di Frappe (frappe.client.get_value e get_list),
 * con i permessi del tecnico. La fascia e i risultati si costruiscono con elementi e
 * testo semplice, mai con HTML preso dal server.
 */
(function () {
  "use strict";

  var TICKET_TECNICO = /^\/helpdesk\/tickets\/(\d+)\/?$/;
  var ELENCO_TECNICO = /^\/helpdesk\/tickets\/?$/;
  var ID_FASCIA = "essedi-fascia-contratto";
  var ID_RICERCA = "essedi-cerca-seriale";
  var GIORNI_AVVISO = 30;
  var DURATA_CACHE = 60000; // un minuto: la copia da Contratti & Scadenze è oraria

  var CAMPI_AZIENDA = ["stato_contratto", "livello_contratto", "scadenza_contratto",
    "presa_in_carico", "intervento_onsite", "agente_vendita", "pdf_contratto"];

  function leggi(url) {
    return fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return d ? d.message : null; });
  }

  function valore(doctype, nome, campi) {
    return leggi("/api/method/frappe.client.get_value?doctype=" + encodeURIComponent(doctype) +
      "&filters=" + encodeURIComponent(nome) + "&fieldname=" + encodeURIComponent(JSON.stringify(campi)));
  }

  function data(iso) {
    if (!iso) return "";
    var p = String(iso).slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : String(iso);
  }

  function giorniA(iso) {
    if (!iso) return null;
    var oggi = new Date(); oggi.setHours(0, 0, 0, 0);
    var p = String(iso).slice(0, 10).split("-");
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return Math.round((d - oggi) / 86400000);
  }

  /* ---------- Fascia del contratto ---------- */

  var contratti = {}; // numero ticket -> { quando, dati } (dati undefined = richiesta in corso)

  function leggiContratto(numero) {
    var c = contratti[numero];
    if (c && (c.dati === undefined || Date.now() - c.quando < DURATA_CACHE)) return;
    contratti[numero] = { quando: Date.now(), dati: undefined };
    valore("HD Ticket", numero, ["customer"])
      .then(function (t) {
        var azienda = t && t.customer;
        if (!azienda) return { azienda: "" };
        return valore("HD Customer", azienda, CAMPI_AZIENDA).then(function (a) {
          a = a || {};
          a.azienda = azienda;
          return a;
        });
      })
      .then(function (dati) { contratti[numero] = { quando: Date.now(), dati: dati || null }; programma(); })
      .catch(function () { contratti[numero] = { quando: Date.now(), dati: null }; });
  }

  function descrivi(d) {
    var stato = d.stato_contratto || "";
    var commerciale = d.agente_vendita ? "Commerciale: " + d.agente_vendita + "." : "";
    if (!d.azienda) {
      return { colore: "grigio", titolo: "Azienda non indicata",
        righe: ["Collega il ticket a un'azienda per vedere il contratto."] };
    }
    if (stato === "Attivo") {
      var tempi = [];
      if (d.presa_in_carico) tempi.push("presa in carico " + d.presa_in_carico);
      if (d.intervento_onsite) tempi.push("intervento on site " + d.intervento_onsite);
      var righe = [tempi.length ? "Tempi: " + tempi.join(", ") + "." : "Tempi: quelli standard Essedi."];
      var giorni = giorniA(d.scadenza_contratto);
      if (giorni !== null && giorni <= GIORNI_AVVISO) {
        righe.push("Scade il " + data(d.scadenza_contratto) + (giorni <= 0 ? " (oggi)." : ", tra " + giorni +
          (giorni === 1 ? " giorno." : " giorni.")) + (commerciale ? " " + commerciale : ""));
        return { colore: "arancione", titolo: "Contratto in scadenza" +
          (d.livello_contratto ? ": " + d.livello_contratto : ""), righe: righe };
      }
      if (d.scadenza_contratto) righe.push("Valido fino al " + data(d.scadenza_contratto) + ".");
      return { colore: "verde", titolo: "Contratto attivo" +
        (d.livello_contratto ? ": " + d.livello_contratto : ""), righe: righe };
    }
    if (stato === "Da attivare") {
      return { colore: "arancione", titolo: "Contratto da attivare",
        righe: ["Il contratto formale non è ancora attivo: nessun tempo garantito." +
          (commerciale ? " " + commerciale : "")] };
    }
    if (stato === "Scaduto") {
      return { colore: "rosso", titolo: "Contratto scaduto" +
        (d.scadenza_contratto ? " il " + data(d.scadenza_contratto) : ""),
        righe: ["Intervento a preventivo." + (commerciale ? " " + commerciale : "")] };
    }
    return { colore: "rosso", titolo: "Nessun contratto",
      righe: ["Intervento a preventivo." + (commerciale ? " " + commerciale : "")] };
  }

  function togliFascia() {
    var f = document.getElementById(ID_FASCIA);
    if (f) f.remove();
  }

  function mostraFascia(numero) {
    // Colonna della conversazione: il contenitore delle schede, subito sopra l'area di risposta
    var risposta = document.querySelector(".comm-area");
    var colonna = risposta && risposta.previousElementSibling;
    if (!colonna) return;
    leggiContratto(numero);
    var c = contratti[numero];
    if (!c || c.dati === undefined) return; // aspetta la risposta del server
    if (!c.dati) { togliFascia(); return; }

    var info = descrivi(c.dati);
    var chiave = numero + "|" + JSON.stringify(info) + "|" + (c.dati.pdf_contratto || "");
    var esistente = document.getElementById(ID_FASCIA);
    if (esistente && esistente.getAttribute("data-chiave") === chiave &&
        esistente.parentNode === colonna && colonna.firstChild === esistente) return;
    togliFascia();

    var fascia = document.createElement("div");
    fascia.id = ID_FASCIA;
    fascia.className = "essedi-fascia essedi-fascia-" + info.colore;
    fascia.setAttribute("role", "status");
    fascia.setAttribute("data-chiave", chiave);
    var testo = document.createElement("div");
    testo.className = "essedi-fascia-testo";
    var titolo = document.createElement("strong");
    titolo.textContent = info.titolo;
    testo.appendChild(titolo);
    info.righe.forEach(function (r) {
      var s = document.createElement("span");
      s.textContent = r;
      testo.appendChild(s);
    });
    fascia.appendChild(testo);
    if (c.dati.pdf_contratto && /^https:\/\//.test(c.dati.pdf_contratto)) {
      var a = document.createElement("a");
      a.href = c.dati.pdf_contratto;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Apri il contratto";
      fascia.appendChild(a);
    }
    colonna.insertBefore(fascia, colonna.firstChild);
  }

  /* ---------- Ricerca per seriale o IMEI ---------- */

  var elencoSeriali = null; // { quando, righe } (righe undefined = richiesta in corso)

  function pulisci(s) {
    return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function leggiSeriali() {
    if (elencoSeriali && (elencoSeriali.righe === undefined || Date.now() - elencoSeriali.quando < DURATA_CACHE)) return;
    elencoSeriali = { quando: Date.now(), righe: undefined };
    var url = "/api/method/frappe.client.get_list?doctype=HD%20Ticket" +
      "&fields=" + encodeURIComponent(JSON.stringify(["name", "subject", "numero_serie", "imei", "customer", "status"])) +
      "&or_filters=" + encodeURIComponent(JSON.stringify([["numero_serie", "is", "set"], ["imei", "is", "set"]])) +
      "&order_by=" + encodeURIComponent("creation desc") + "&limit_page_length=5000";
    leggi(url)
      .then(function (righe) { elencoSeriali = { quando: Date.now(), righe: righe || [] }; aggiornaRisultati(); })
      .catch(function () { elencoSeriali = { quando: Date.now(), righe: [] }; aggiornaRisultati(); });
  }

  var STATI = { Open: "aperto", Replied: "in attesa del cliente", Resolved: "risolto", Closed: "chiuso" };

  function apriTicket(numero) {
    // navigazione interna dell'app, senza ricaricare la pagina
    history.pushState(history.state, "", "/helpdesk/tickets/" + numero);
    window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }

  function aggiornaRisultati() {
    var box = document.getElementById(ID_RICERCA);
    if (!box) return;
    var input = box.querySelector("input");
    var lista = box.querySelector(".essedi-cerca-risultati");
    var cercato = pulisci(input.value);
    lista.textContent = "";
    if (cercato.length < 3) { lista.hidden = true; return; }
    lista.hidden = false;
    leggiSeriali();
    if (!elencoSeriali || elencoSeriali.righe === undefined) {
      lista.appendChild(voce("Ricerca in corso…", null));
      return;
    }
    var trovati = elencoSeriali.righe.filter(function (t) {
      return pulisci(t.numero_serie).indexOf(cercato) !== -1 || pulisci(t.imei).indexOf(cercato) !== -1;
    });
    if (!trovati.length) { lista.appendChild(voce("Nessun ticket con questo seriale o IMEI.", null)); return; }
    trovati.slice(0, 10).forEach(function (t) {
      var dettagli = [t.numero_serie || t.imei, t.customer, STATI[t.status] || t.status].filter(Boolean).join(" · ");
      lista.appendChild(voce("#" + t.name + " " + (t.subject || ""), dettagli, t.name));
    });
    if (trovati.length > 10) lista.appendChild(voce("Altri " + (trovati.length - 10) + ": scrivi più caratteri.", null));
  }

  function voce(testo, dettagli, numero) {
    var el = document.createElement(numero ? "button" : "div");
    el.className = "essedi-cerca-voce" + (numero ? "" : " essedi-cerca-nota");
    if (numero) {
      el.type = "button";
      el.addEventListener("mousedown", function (e) { e.preventDefault(); apriTicket(numero); });
    }
    var t = document.createElement("span");
    t.textContent = testo;
    el.appendChild(t);
    if (dettagli) {
      var d = document.createElement("small");
      d.textContent = dettagli;
      el.appendChild(d);
    }
    return el;
  }

  function mostraRicerca() {
    if (document.getElementById(ID_RICERCA)) return;
    // Intestazione dell'elenco: gruppo dei pulsanti a destra
    var destra = document.querySelector("header .shrink-0");
    if (!destra) return;
    var box = document.createElement("div");
    box.id = ID_RICERCA;
    box.className = "essedi-cerca";
    var input = document.createElement("input");
    input.type = "search";
    input.placeholder = "Cerca seriale o IMEI";
    input.setAttribute("aria-label", "Cerca ticket per numero di serie o IMEI");
    input.autocomplete = "off";
    var lista = document.createElement("div");
    lista.className = "essedi-cerca-risultati";
    lista.hidden = true;
    input.addEventListener("input", aggiornaRisultati);
    input.addEventListener("focus", aggiornaRisultati);
    input.addEventListener("blur", function () { lista.hidden = true; });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { input.value = ""; lista.hidden = true; }
      if (e.key === "Enter") {
        var primo = lista.querySelector("button.essedi-cerca-voce");
        if (primo) primo.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      }
    });
    box.appendChild(input);
    box.appendChild(lista);
    destra.insertBefore(box, destra.firstChild);
  }

  function togliRicerca() {
    var r = document.getElementById(ID_RICERCA);
    if (r) r.remove();
  }

  /* ---------- Ciclo ---------- */

  function controlla() {
    var percorso = location.pathname;
    var ticket = percorso.match(TICKET_TECNICO);
    if (ticket) mostraFascia(ticket[1]);
    else togliFascia();
    if (ELENCO_TECNICO.test(percorso)) mostraRicerca();
    else togliRicerca();
  }

  var programmato = false;
  function programma() {
    if (programmato) return;
    programmato = true;
    requestAnimationFrame(function () {
      programmato = false;
      try { controlla(); } catch (e) { /* mai bloccare la pagina */ }
    });
  }

  function avvia() {
    programma();
    new MutationObserver(programma).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("popstate", programma);
  }

  if (document.body) avvia();
  else document.addEventListener("DOMContentLoaded", avvia);
})();
