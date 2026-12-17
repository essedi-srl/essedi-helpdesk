/*
 * Aiuti per i clienti nelle pagine dei ticket, senza modificare il codice di Helpdesk.
 *
 *  - Modulo di apertura: mentre il cliente scrive l'oggetto, Helpdesk cerca articoli della
 *    base di conoscenza e, se non ne trova, mostra un grande riquadro "nessun articolo
 *    trovato" che sembra un errore. Qui il riquadro vuoto (e quello "ricerca in corso") si
 *    nasconde; quando ci sono articoli pertinenti resta visibile.
 *  - Dopo l'invio: in cima al ticket appena creato compare "Richiesta 0010 ricevuta".
 *  - Pagina del ticket del cliente: in cima compare la copertura del ticket (campo
 *    personalizzato "copertura", scritto dal server) con una frase su cosa succede dopo.
 *  - Modulo di apertura: al tentativo di invio si evidenziano tutti i campi obbligatori
 *    vuoti (Helpdesk ne segnala uno alla volta) e, nel modulo cliente, il menu Impatto
 *    non mostra la voce vuota iniziale.
 *  - Modulo di apertura del cliente: referente e sede si propongono già compilati con i
 *    dati dell'account (metodo essedi_helpdesk.api.dati_richiedente).
 *  - Base di conoscenza spenta in Impostazioni Helpdesk: i clienti non la vedono.
 *  - Modulo di apertura del cliente: se nella descrizione c'è solo il testo guida, Invia
 *    evidenzia la descrizione invece di partire (il server rifiuta comunque il ticket);
 *    in cima compare la copertura del cliente (preventivo o contratto) prima dell'invio.
 *  - Portale clienti: accanto alla graffetta dell'editor compare "Allega foto o file" e
 *    "Scarta" chiede conferma prima di cancellare un testo scritto; nel modulo di
 *    apertura annulla tutta la richiesta e torna all'elenco dei ticket.
 *  - Pagina del ticket del cliente: su un ticket chiuso (o già valutato) il campo di
 *    risposta sparisce e una riga spiega di aprire un nuovo ticket; accanto al nome dei
 *    tecnici compare "Assistenza Essedi" (metodo essedi_helpdesk.api.stato_ticket).
 *  - Descrizione del modulo di apertura: il testo scritto accanto alle domande guida (in
 *    grassetto o corsivo) resta normale.
 *  - Anteprima di un allegato: in alto compare "Scarica".
 *  - Pagina del ticket del cliente: quando il tecnico aspetta una sua risposta (stato
 *    Replied) in cima compare un avviso arancione (metodo essedi_helpdesk.api.stato_ticket).
 *  - Editor del portale: restano grassetto, corsivo, elenchi, link e allegati; titoli,
 *    citazioni, codice e video si nascondono.
 *  - Al primo caricamento la pagina resta nascosta finché testi italiani e aiuti non sono
 *    applicati (classe essedi-attesa messa da style.py, al massimo per 2,5 secondi).
 *
 * Il riquadro si costruisce con elementi e testo semplice, mai con HTML preso dal server.
 */
(function () {
  "use strict";

  var lang = (document.documentElement.getAttribute("lang") || "it").toLowerCase();
  if (lang.indexOf("it") !== 0) return;

  var MODULO_NUOVO = /\/helpdesk\/(my-tickets|tickets)\/new\/?$/;
  var TICKET_CLIENTE = /\/helpdesk\/my-tickets\/(\d+)\/?$/;
  // Testi dei riquadri vuoti degli articoli suggeriti, in inglese e già tradotti
  var RIQUADRI_VUOTI = ["No answers found", "Nessun articolo trovato",
    "Searching...", "Ricerca in corso..."];
  var ID_RIQUADRO = "essedi-riquadro-ticket";

  // Impostazioni scritte dal server nella pagina (style.py). Senza, il portale resta com'è.
  var CONFIG = window.essediHelpdesk || {};
  var KB_CLIENTI = CONFIG.kbClienti !== false;
  var PORTALE_CLIENTE = /^\/helpdesk\/(my-tickets|kb-public)(\/|$)/;
  var KB_CLIENTE = /^\/helpdesk\/kb-public(\/|$)/;
  var VOCE_KB = ["Base di conoscenza", "Knowledge Base"];
  var TITOLO_SUGGERIMENTI = ["These articles may already cover what you are looking for",
    "Questi articoli potrebbero già rispondere alla sua domanda"];

  var percorsoPrecedente = location.pathname;
  var proposte = null;     // campi precompilabili dal server (null = non ancora chiesti)
  var compilati = {};      // campi già proposti in questa apertura del modulo
  var appenaCreato = null; // numero del ticket inviato da questa pagina
  var coperture = {};      // numero del ticket -> testo della copertura ("" se assente)
  var stati = {};          // numero del ticket -> {chiuso, tecnici} (undefined = in corso)

  // Frase su cosa succede dopo, in base al testo della copertura scritto dal server
  function cosaSuccede(copertura) {
    if (/preventivo/i.test(copertura)) {
      return "Prima di intervenire vi invieremo un preventivo da approvare. La richiesta è " +
        "gestita negli orari di assistenza, senza tempi di risposta garantiti.";
    }
    if (/^contratto/i.test(copertura)) {
      return "La richiesta è gestita secondo il vostro contratto di assistenza.";
    }
    return "";
  }

  function nascondiRiquadriVuoti() {
    var testi = document.querySelectorAll("p");
    for (var i = 0; i < testi.length; i++) {
      var riquadro = testi[i].closest(".border");
      if (!riquadro) continue;
      var vuoto = RIQUADRI_VUOTI.indexOf(testi[i].textContent.trim()) !== -1;
      if (vuoto && riquadro.style.display !== "none") {
        riquadro.style.display = "none";
        riquadro.setAttribute("data-essedi-nascosto", "1");
      }
    }
    // Se Helpdesk riusa un riquadro nascosto per mostrare degli articoli, torna visibile
    var nascosti = document.querySelectorAll("[data-essedi-nascosto]");
    for (var j = 0; j < nascosti.length; j++) {
      var p = nascosti[j].querySelector("p");
      if (!p || RIQUADRI_VUOTI.indexOf(p.textContent.trim()) === -1) {
        nascosti[j].style.display = "";
        nascosti[j].removeAttribute("data-essedi-nascosto");
      }
    }
  }

  // Campi obbligatori del modulo di apertura. Helpdesk, al tentativo di invio, segnala con
  // un avviso in basso solo il primo campo mancante e non lo evidenzia. Qui si evidenziano
  // tutti insieme e si porta in vista il primo. Riconosce i campi dall'asterisco rosso
  // dell'etichetta (componente FieldLabel di Helpdesk).
  var SEGNAPOSTO = ["", "Selezioni un'opzione", "Select an option", "Scelga la categoria"];

  function campiObbligatori() {
    var campi = [];
    var contenitori = document.querySelectorAll(".space-y-1\\.5");
    for (var i = 0; i < contenitori.length; i++) {
      var c = contenitori[i];
      var etichetta = c.firstElementChild;
      if (!etichetta || !etichetta.querySelector(".text-ink-red-6")) continue;
      var trigger = c.querySelector("[data-slot=trigger]");
      var input = c.querySelector("input:not([type=checkbox]), textarea");
      if (trigger || input) campi.push({ box: c, el: trigger || input, input: input, trigger: trigger });
    }
    return campi;
  }

  function campoVuoto(f) {
    var testo = (f.input ? f.input.value : "") + (f.trigger ? f.trigger.textContent : "");
    return SEGNAPOSTO.indexOf(testo.trim()) !== -1;
  }

  function segnaCampo(f, mancante) {
    var avviso = f.box.querySelector(".essedi-avviso-campo");
    if (mancante) {
      f.el.classList.add("essedi-campo-mancante");
      if (!avviso) {
        avviso = document.createElement("div");
        avviso.className = "essedi-avviso-campo";
        avviso.textContent = "Campo obbligatorio";
        f.box.appendChild(avviso);
      }
    } else {
      f.el.classList.remove("essedi-campo-mancante");
      if (avviso) avviso.remove();
    }
  }

  function controllaCampi(tuttiQuanti) {
    var campi = campiObbligatori(), primo = null;
    for (var i = 0; i < campi.length; i++) {
      var vuoto = campoVuoto(campi[i]);
      // dopo il primo tentativo di invio si aggiornano solo i campi già segnalati
      if (tuttiQuanti || campi[i].el.classList.contains("essedi-campo-mancante")) {
        segnaCampo(campi[i], vuoto);
        if (vuoto && !primo) primo = campi[i];
      }
    }
    return primo;
  }

  document.addEventListener("click", function (e) {
    if (!MODULO_NUOVO.test(location.pathname)) return;
    var b = e.target.closest && e.target.closest("button");
    if (!b || b.textContent.trim() !== "Invia") return;
    var primo = controllaCampi(true);
    var descrizione = controllaDescrizione(true);
    if (descrizione) {
      // solo testo guida: il server rifiuterebbe il ticket, qui lo si dice sul campo
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    var daMostrare = primo ? primo.el : descrizione;
    if (daMostrare) daMostrare.scrollIntoView({ block: "center", behavior: "smooth" });
  }, true);

  // Descrizione del modulo cliente: parte con il testo guida del modello del ticket
  // (righe in proposte.__guida). Se tolte quelle righe restano meno di 10 caratteri, il
  // server rifiuta il ticket (Server Script "descrizione obbligatoria dal portale").
  var AVVISO_DESCRIZIONE = "Descriva il problema sotto le domande guida: cosa succede, " +
    "da quando e cosa avete già provato.";

  function testoScritto(editor) {
    var guida = (proposte && proposte.__guida) || [];
    var righe = [];
    var blocchi = editor.querySelectorAll("p, li, h1, h2, h3");
    if (!blocchi.length) blocchi = [editor];
    for (var i = 0; i < blocchi.length; i++) {
      var t = blocchi[i].textContent.replace(/\s+/g, " ").trim();
      for (var g = 0; g < guida.length; g++) t = t.split(guida[g]).join(" ");
      righe.push(t);
    }
    return righe.join(" ").replace(/\s+/g, " ").trim();
  }

  function contenitoreEditor(editor) {
    return editor.closest(".rounded-4") || editor.parentElement;
  }

  // Restituisce il riquadro dell'editor se la descrizione è da completare (e la segnala)
  function controllaDescrizione(tentativo) {
    if (location.pathname.indexOf("/my-tickets/") === -1) return null;
    if (!proposte || !proposte.__guida) return null; // senza guida decide il server
    var editor = document.querySelector(".ProseMirror");
    if (!editor) return null;
    var box = contenitoreEditor(editor);
    var segnalato = box.classList.contains("essedi-campo-mancante");
    if (!tentativo && !segnalato) return null;
    var vuota = testoScritto(editor).length < 10;
    var avviso = box.nextElementSibling;
    if (avviso && !avviso.classList.contains("essedi-avviso-descrizione")) avviso = null;
    if (vuota) {
      box.classList.add("essedi-campo-mancante");
      if (!avviso) {
        avviso = document.createElement("div");
        avviso.className = "essedi-avviso-campo essedi-avviso-descrizione";
        avviso.textContent = AVVISO_DESCRIZIONE;
        box.insertAdjacentElement("afterend", avviso);
      }
      return box;
    }
    box.classList.remove("essedi-campo-mancante");
    if (avviso) avviso.remove();
    return null;
  }

  // Copertura del cliente in cima al modulo, prima dell'invio (proposte.__copertura)
  var ID_COPERTURA_MODULO = "essedi-copertura-modulo";

  function mostraCoperturaModulo() {
    var copertura = proposte && proposte.__copertura;
    var esistente = document.getElementById(ID_COPERTURA_MODULO);
    if (!copertura) {
      if (esistente) esistente.remove();
      return;
    }
    var oggetto = document.querySelector("input[placeholder='Breve descrizione del problema']") ||
      document.querySelector(".ProseMirror");
    var colonna = oggetto && oggetto.closest(".max-w-4xl");
    if (!colonna) return;
    if (esistente && esistente.parentNode === colonna) return;
    if (esistente) esistente.remove();
    var box = document.createElement("div");
    box.id = ID_COPERTURA_MODULO;
    box.className = "essedi-copertura-modulo";
    box.setAttribute("role", "note");
    box.appendChild(riga(copertura, "Copertura:"));
    var dopo = cosaSuccede(copertura);
    if (dopo) box.appendChild(riga(dopo, null));
    if (/preventivo/i.test(copertura)) box.classList.add("essedi-copertura-preventivo");
    colonna.insertBefore(box, colonna.firstChild);
  }

  // Graffetta dell'editor (solo icona): accanto si aggiunge "Allega foto o file", che apre
  // la stessa scelta del file. Utile soprattutto da telefono.
  function etichettaAllegati() {
    var icone = document.querySelectorAll(".lucide-paperclip");
    for (var i = 0; i < icone.length; i++) {
      var pulsante = icone[i].closest("button");
      var radice = pulsante && pulsante.parentElement;
      if (!radice || radice.getAttribute("data-essedi-allega")) continue;
      radice.setAttribute("data-essedi-allega", "1");
      var link = document.createElement("button");
      link.type = "button";
      link.className = "essedi-allega";
      link.textContent = "Allega foto o file";
      link.addEventListener("click", (function (p) {
        return function () { p.click(); };
      })(pulsante));
      radice.insertAdjacentElement("afterend", link);
    }
  }

  // Torna all'elenco dei ticket del cliente con il router di Helpdesk (senza ricaricare);
  // se il router non si trova, carica la pagina.
  function tornaAiTicket() {
    var app = document.querySelector("#app");
    var vue = app && app.__vue_app__;
    var router = vue && vue.config.globalProperties.$router;
    if (router) router.push("/my-tickets");
    else location.assign("/helpdesk/my-tickets");
  }

  // "Scarta" svuota l'editor senza chiedere. Nel portale clienti:
  //  - nel modulo di apertura annulla tutta la richiesta e torna all'elenco dei ticket
  //    (Helpdesk non salva la bozza: uscendo dalla pagina oggetto e campi si perdono),
  //    chiedendo conferma se il cliente ha scritto oggetto o descrizione;
  //  - nella pagina di un ticket chiede conferma prima di cancellare la risposta scritta.
  document.addEventListener("click", function (e) {
    if (!PORTALE_CLIENTE.test(location.pathname)) return;
    var b = e.target.closest && e.target.closest("button");
    if (!b || b.textContent.trim() !== "Scarta") return;
    // editor dello stesso riquadro: il primo antenato del pulsante che contiene un editor
    var editor = null;
    for (var su = b.parentElement; su && !editor; su = su.parentElement) {
      editor = su.querySelector(".ProseMirror");
    }
    var scritto = editor ? testoScritto(editor) : "";
    if (MODULO_NUOVO.test(location.pathname)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      var oggetto = document.querySelector("input[placeholder='Breve descrizione del problema']");
      if ((scritto || (oggetto && oggetto.value.trim())) &&
          !window.confirm("Vuole annullare questa richiesta? Quello che ha scritto andrà perso.")) {
        return;
      }
      tornaAiTicket();
      return;
    }
    if (!scritto) return;
    if (!window.confirm("Vuole cancellare il testo che ha scritto?")) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // Il menu Impatto del modulo cliente parte con una voce vuota, che non serve
  function nascondiVociVuote() {
    var voci = document.querySelectorAll("[role=listbox] [role=option]");
    for (var i = 0; i < voci.length; i++) {
      if (!voci[i].textContent.trim()) voci[i].style.display = "none";
    }
  }

  // Base di conoscenza spenta (Impostazioni Helpdesk): nel portale clienti spariscono la
  // voce di menu e gli articoli suggeriti; le pagine pubbliche degli articoli rimandano ai
  // ticket. La voce di menu è un pulsante della barra laterale con il testo dentro (anche
  // a menu compresso, dove il testo è solo nascosto).
  function testoProprio(el) {
    return el.children.length ? "" : el.textContent.trim();
  }

  function nascondiBaseConoscenza(percorso) {
    if (KB_CLIENTE.test(percorso)) {
      location.replace("/helpdesk/my-tickets");
      return;
    }
    if (!PORTALE_CLIENTE.test(percorso)) return;
    var voci = document.querySelectorAll("button, .cursor-pointer");
    for (var i = 0; i < voci.length; i++) {
      if (VOCE_KB.indexOf(voci[i].textContent.trim()) === -1) continue;
      // si nasconde anche il contenitore della voce, se contiene solo lei
      var voce = voci[i], su = voce.parentElement;
      if (su && su.textContent.trim() === voce.textContent.trim()) voce = su;
      voce.style.display = "none";
    }
    var testi = document.querySelectorAll("p, span, div, h2, h3");
    for (var j = 0; j < testi.length; j++) {
      if (TITOLO_SUGGERIMENTI.indexOf(testoProprio(testi[j])) === -1) continue;
      var riquadro = testi[j].closest(".border");
      if (riquadro) riquadro.style.display = "none";
    }
  }

  // Modulo di apertura del cliente: propone già compilati i campi che si ricavano
  // dall'account collegato (referente e telefono dal contatto, sede dell'ultimo ticket).
  // Il server dice quali campi e con che etichetta; si compila solo un campo vuoto, una
  // volta per apertura del modulo, e sotto compare una nota per correggerlo.
  function leggiProposte() {
    if (proposte !== null) return;
    proposte = {};
    fetch("/api/method/essedi_helpdesk.api.dati_richiedente", {
      credentials: "same-origin", headers: { Accept: "application/json" }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        proposte = (d && d.message) || {};
        programma();
      })
      .catch(function () { /* niente proposte: il modulo resta vuoto */ });
  }

  function impostaValore(input, valore) {
    var proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(input, valore);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function precompila() {
    leggiProposte();
    var contenitori = document.querySelectorAll(".space-y-1\\.5");
    for (var i = 0; i < contenitori.length; i++) {
      var etichetta = contenitori[i].firstElementChild;
      if (!etichetta) continue;
      var nome = etichetta.textContent.replace("*", "").trim();
      var input = contenitori[i].querySelector("input:not([type=checkbox]), textarea");
      if (!input) continue;
      for (var campo in proposte) {
        var p = proposte[campo];
        if (campo.indexOf("__") === 0 || compilati[campo] || !p) continue; // __guida, __copertura
        var segnaposto = input.getAttribute("placeholder") || "";
        if ((p.segnaposti || []).indexOf(segnaposto) === -1 && p.etichetta !== nome) continue;
        compilati[campo] = true;
        if (input.value) continue; // il cliente ha già scritto qualcosa
        impostaValore(input, p.valore);
        var nota = document.createElement("div");
        nota.className = "essedi-nota-campo";
        nota.textContent = p.manca_telefono
          ? "Proposto dai dati del suo account: aggiunga un numero di telefono."
          : "Proposto dai dati del suo account: lo corregga se serve.";
        contenitori[i].appendChild(nota);
      }
    }
  }

  function leggiCopertura(numero) {
    if (Object.prototype.hasOwnProperty.call(coperture, numero)) return;
    coperture[numero] = undefined; // richiesta in corso
    var url = "/api/method/frappe.client.get_value?doctype=HD%20Ticket&fieldname=copertura" +
      "&filters=" + encodeURIComponent(numero);
    fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        coperture[numero] = (d && d.message && d.message.copertura) || "";
        programma();
      })
      .catch(function () { coperture[numero] = ""; });
  }

  function riga(testo, grassetto) {
    var el = document.createElement("div");
    if (grassetto) {
      var b = document.createElement("strong");
      b.textContent = grassetto;
      el.appendChild(b);
      el.appendChild(document.createTextNode(" "));
    }
    el.appendChild(document.createTextNode(testo));
    return el;
  }

  function togliRiquadro() {
    var vecchio = document.getElementById(ID_RIQUADRO);
    if (vecchio) vecchio.remove();
  }

  function mostraRiquadro(numero) {
    // Colonna principale della pagina del ticket (conversazione)
    var colonna = document.querySelector("section.flex-1");
    if (!colonna) return;
    leggiCopertura(numero);
    var copertura = coperture[numero];
    var creato = appenaCreato === numero;
    if (copertura === undefined && !creato) return; // aspetta la risposta del server

    var chiave = numero + "|" + creato + "|" + (copertura || "");
    var esistente = document.getElementById(ID_RIQUADRO);
    if (esistente && esistente.getAttribute("data-chiave") === chiave &&
        esistente.parentNode === colonna) return;
    togliRiquadro();
    if (!creato && !copertura) return;

    var box = document.createElement("div");
    box.id = ID_RIQUADRO;
    box.setAttribute("role", "status");
    box.setAttribute("data-chiave", chiave);
    box.style.cssText = "margin:24px 24px 0;padding:12px 16px;border-radius:8px;" +
      "border:1px solid var(--outline-gray-2,#e2e2e2);background:var(--surface-gray-1,#f8f8f8);" +
      "color:var(--ink-gray-8,#383838);font-size:14px;line-height:1.5;display:flex;" +
      "flex-direction:column;gap:4px;";
    if (creato) {
      box.style.borderLeft = "3px solid #22c55e";
      box.appendChild(riga("Richiesta " + numero + " ricevuta.", null));
      box.firstChild.style.fontWeight = "600";
      box.appendChild(riga("La trova sempre nell'elenco Ticket: le risponderemo in questa pagina.", null));
    }
    if (copertura) {
      box.appendChild(riga(copertura, "Copertura:"));
      var dopo = cosaSuccede(copertura);
      if (dopo) box.appendChild(riga(dopo, null));
    }
    colonna.insertBefore(box, colonna.firstChild);
  }

  // Messaggi presenti nella conversazione (ognuno ha il mittente con l'attributo email)
  function contaMessaggi() {
    return document.querySelectorAll("section.flex-1 [email]").length;
  }

  // Stato del ticket per il cliente: chiuso o no, e chi tra i mittenti è un tecnico.
  // Si ricorda quanti messaggi c'erano al momento della lettura (visti): se ne compaiono
  // altri, per esempio la prima risposta di Essedi a pagina aperta, lo stato si rilegge
  // (vedi aggiornaStato). Dopo un errore si riprova da soli dopo 10 secondi.
  var RIPROVA_STATO = 10000;
  var RILETTURA_MINIMA = 3000;
  function leggiStato(numero) {
    if (Object.prototype.hasOwnProperty.call(stati, numero)) return;
    stati[numero] = undefined; // richiesta in corso
    var visti = contaMessaggi();
    function errore() {
      stati[numero] = { chiuso: false, tecnici: [], visti: visti, quando: Date.now(), errore: true };
      setTimeout(function () {
        if (stati[numero] && stati[numero].errore) { delete stati[numero]; programma(); }
      }, RIPROVA_STATO);
    }
    fetch("/api/method/essedi_helpdesk.api.stato_ticket?ticket=" + encodeURIComponent(numero), {
      credentials: "same-origin", headers: { Accept: "application/json" }
    })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) {
        if (!d || !d.message) throw new Error("risposta vuota");
        var s = d.message;
        s.visti = visti;
        s.quando = Date.now();
        stati[numero] = s;
        pianificaStato();
        programma();
      })
      .catch(errore);
  }

  // Lo stato si rilegge quando compaiono messaggi nuovi (al massimo ogni 3 secondi) e
  // comunque ogni 15 secondi mentre il ticket è aperto e visibile: il tecnico può cambiare
  // lo stato senza scrivere (per esempio In attesa del cliente → Aperto) e l'avviso
  // arancione deve seguirlo senza ricaricare la pagina. Ogni lettura riuscita programma
  // la successiva 15 secondi dopo (pianificaStato); uscendo dal ticket il timer si ferma
  // (fermaStato). Con la scheda del browser nascosta non si legge: si riprende al ritorno.
  // Riaprendo un ticket entro 15 secondi i dati in memoria valgono ancora e non parte
  // nessuna lettura: il timer si riprogramma per il tempo che manca (tieniVivoStato).
  var RILETTURA_PERIODICA = 15000;
  var timerStato = null;
  function fermaStato() { clearTimeout(timerStato); timerStato = null; }
  function pianificaStato(ritardo) {
    fermaStato();
    if (!TICKET_CLIENTE.test(location.pathname)) return;
    timerStato = setTimeout(function () {
      timerStato = null;
      if (!document.hidden) programma();
    }, (ritardo === undefined ? RILETTURA_PERIODICA : Math.max(ritardo, 0)) + 50);
  }
  function tieniVivoStato(numero) {
    var s = stati[numero];
    if (timerStato || !s || s.errore) return; // timer già attivo, lettura in corso o errore
    pianificaStato(RILETTURA_PERIODICA - (Date.now() - s.quando));
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) programma(); });

  function aggiornaStato(numero) {
    var s = stati[numero];
    if (!s || s.errore) return;
    var nuovi = contaMessaggi() > s.visti;
    var vecchio = !document.hidden && Date.now() - s.quando >= RILETTURA_PERIODICA;
    if (!nuovi && !vecchio) return;
    var attesa = RILETTURA_MINIMA - (Date.now() - s.quando);
    if (attesa > 0) {
      if (!s.attesa) { s.attesa = true; setTimeout(programma, attesa + 50); }
      return;
    }
    delete stati[numero];
    leggiStato(numero);
  }

  // Dopo "Chiudi" o un messaggio rifiutato lo stato va riletto
  function rileggiStato() {
    var m = location.pathname.match(TICKET_CLIENTE);
    if (!m) return;
    setTimeout(function () { delete stati[m[1]]; programma(); }, 1500);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button");
    if (b && /^(Chiudi|Conferma|Close|Confirm)$/.test(b.textContent.trim())) rileggiStato();
  }, true);

  var ID_CHIUSO = "essedi-ticket-chiuso";
  var SUFFISSO_TECNICO = " – Assistenza Essedi";

  // Ticket chiuso o già valutato: Helpdesk rifiuta i messaggi del cliente, ma se la pagina
  // era aperta da prima il campo di risposta resta. Si nasconde e al suo posto una riga
  // spiega cosa fare.
  function mostraChiuso(numero, stato) {
    var colonna = document.querySelector("section.flex-1");
    var esistente = document.getElementById(ID_CHIUSO);
    if (!colonna || !stato.chiuso) {
      if (esistente) esistente.remove();
      return;
    }
    // il blocco della risposta: l'editor aperto o il pulsante "Scrivi un messaggio"
    var blocchi = colonna.children;
    for (var i = 0; i < blocchi.length; i++) {
      var b = blocchi[i];
      if (b.id === ID_CHIUSO) continue;
      if (b.querySelector(".ProseMirror") || /Scrivi un messaggio/.test(b.textContent)) b.style.display = "none";
    }
    if (esistente && esistente.getAttribute("data-numero") === numero &&
        esistente.parentNode === colonna) return;
    if (esistente) esistente.remove();
    var box = document.createElement("div");
    box.id = ID_CHIUSO;
    box.setAttribute("data-numero", numero);
    box.className = "essedi-ticket-chiuso";
    box.appendChild(document.createTextNode("Questo ticket è chiuso e non accetta altri messaggi. " +
      "Se il problema si è ripresentato, apra un nuovo ticket citando il numero " + numero + ". "));
    var link = document.createElement("a");
    link.href = "/helpdesk/my-tickets/new";
    link.textContent = "Nuovo ticket";
    box.appendChild(link);
    colonna.appendChild(box);
  }

  // Il tecnico ha risposto e aspetta il cliente (stato "In attesa di sua risposta"): nel
  // portale lo stato è solo una scritta grigia in alto. Qui compare un avviso arancione in
  // cima al ticket, sotto la copertura, che sparisce quando il ticket non è più in attesa.
  var ID_ATTESA = "essedi-tocca-al-cliente";

  function mostraAttesa(numero, stato) {
    var colonna = document.querySelector("section.flex-1");
    var esistente = document.getElementById(ID_ATTESA);
    if (!colonna || !stato || !stato.in_attesa) {
      if (esistente) esistente.remove();
      return;
    }
    var riquadro = document.getElementById(ID_RIQUADRO);
    var dopo = riquadro && riquadro.parentNode === colonna ? riquadro : null;
    if (esistente && esistente.getAttribute("data-numero") === numero && esistente.parentNode === colonna &&
        (dopo ? esistente.previousElementSibling === dopo : colonna.firstChild === esistente)) return;
    if (esistente) esistente.remove();
    var box = document.createElement("div");
    box.id = ID_ATTESA;
    box.className = "essedi-tocca-al-cliente";
    box.setAttribute("role", "status");
    box.setAttribute("data-numero", numero);
    var titolo = document.createElement("strong");
    titolo.textContent = "Attendiamo una sua risposta.";
    box.appendChild(titolo);
    box.appendChild(document.createTextNode(" Legga l'ultimo messaggio dell'assistenza e risponda " +
      "con «Scrivi un messaggio» in fondo alla pagina."));
    if (dopo) dopo.insertAdjacentElement("afterend", box);
    else colonna.insertBefore(box, colonna.firstChild);
  }

  // Editor del portale: per scrivere al tecnico bastano grassetto, corsivo, elenchi, link e
  // allegati. Titoli, citazioni, codice e video si nascondono (i nomi sono quelli mostrati
  // dal pulsante, in italiano e in inglese). Il pulsante resta nella pagina, solo nascosto.
  var STRUMENTI_NASCOSTI = ["Paragrafo", "Titolo 1", "Titolo 2", "Titolo 3", "Titolo 4", "Titolo 5", "Titolo 6",
    "Video", "Citazione", "Codice", "Blocco di codice", "Rimuovi formattazione", "Tabella",
    "Paragraph", "Heading 1", "Heading 2", "Heading 3", "Heading 4", "Heading 5", "Heading 6",
    "Blockquote", "Code", "Code Block", "Clear formatting", "Remove formatting", "Table"];

  // Nella barra c'è anche la scritta "Titolo" davanti ai pulsanti dei titoli: si nasconde
  // insieme a loro. La barra si trova risalendo dal pulsante Grassetto.
  var SCRITTE_TITOLI = ["Titolo", "Titoli", "Heading", "Headings"];
  var GRASSETTO = "button[aria-label='Grassetto'], button[aria-label='Bold']";

  function strumentiEditor() {
    var grassetti = document.querySelectorAll(GRASSETTO);
    for (var g = 0; g < grassetti.length; g++) {
      var barra = grassetti[g].parentElement;
      for (var i = 0; i < 2 && barra && barra.parentElement; i++) barra = barra.parentElement;
      if (!barra) continue;
      var pulsanti = barra.querySelectorAll("button[aria-label]");
      for (var j = 0; j < pulsanti.length; j++) {
        if (pulsanti[j].style.display !== "none" &&
            STRUMENTI_NASCOSTI.indexOf(pulsanti[j].getAttribute("aria-label")) !== -1) pulsanti[j].style.display = "none";
      }
      var scritte = barra.querySelectorAll("span");
      for (var k = 0; k < scritte.length; k++) {
        if (!scritte[k].children.length && scritte[k].style.display !== "none" &&
            SCRITTE_TITOLI.indexOf(scritte[k].textContent.trim()) !== -1) scritte[k].style.display = "none";
      }
    }
  }

  // Il testo di ogni messaggio è in un riquadro (iframe) con il fondo bianco: sulla scheda
  // colorata delle risposte di Essedi resterebbe un rettangolo bianco. Si rende trasparente,
  // anche quando Helpdesk ricarica il riquadro.
  function sfondoTrasparente(riquadro) {
    try {
      var d = riquadro.contentDocument;
      if (d && d.body) {
        d.documentElement.style.background = "transparent";
        d.body.style.background = "transparent";
      }
    } catch (e) { /* riquadro non leggibile: resta bianco */ }
    if (!riquadro.essediSfondo) {
      riquadro.essediSfondo = true;
      riquadro.addEventListener("load", function () { sfondoTrasparente(riquadro); });
    }
  }

  // Nella conversazione il cliente vede solo il nome del tecnico ("Toby"): si aggiunge
  // "Assistenza Essedi" e la scheda del messaggio prende data-essedi="tecnico" (colore e
  // barra a sinistra in essedi.css), così le risposte di Essedi si distinguono a colpo d'occhio.
  function nomiTecnici(stato) {
    var tecnici = (stato.tecnici || []).map(function (t) { return t.toLowerCase(); });
    if (!tecnici.length) return;
    var mittenti = document.querySelectorAll("section.flex-1 [email]");
    for (var i = 0; i < mittenti.length; i++) {
      var tecnico = tecnici.indexOf((mittenti[i].getAttribute("email") || "").toLowerCase()) !== -1;
      var scheda = mittenti[i].closest("div.rounded-5");
      if (scheda && scheda.getAttribute("data-essedi") !== (tecnico ? "tecnico" : "cliente")) {
        scheda.setAttribute("data-essedi", tecnico ? "tecnico" : "cliente");
      }
      if (!tecnico) continue;
      var testoMail = scheda && scheda.querySelector("iframe");
      if (testoMail) sfondoTrasparente(testoMail);
      var nome = mittenti[i].querySelector("span.truncate") || mittenti[i].querySelector("span");
      if (!nome || !nome.textContent.trim()) continue;
      if (nome.textContent.indexOf(SUFFISSO_TECNICO) === -1) nome.textContent = nome.textContent.trim() + SUFFISSO_TECNICO;
    }
  }

  // Descrizione del modulo di apertura: le domande guida sono in grassetto (l'ultima riga in
  // corsivo) e l'editor continua lo stesso stile su quello che il cliente scrive accanto o
  // nella riga sotto. Prima di un tasto si toglie lo stile se il cursore è lì.
  document.addEventListener("keydown", function (e) {
    if (!MODULO_NUOVO.test(location.pathname) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length !== 1 && e.key !== "Enter") return;
    var pm = e.target.closest && e.target.closest(".ProseMirror");
    var ed = pm && pm.editor;
    if (!ed || !ed.state || !(ed.isActive("bold") || ed.isActive("italic"))) return;
    var guida = (proposte && proposte.__guida) || [];
    var $from = ed.state.selection.$from;
    var qui = $from.parent.textContent.trim();
    var prima = "";
    if (!qui && $from.depth > 0) {
      var indice = $from.index($from.depth - 1);
      var sopra = indice > 0 ? $from.node($from.depth - 1).child(indice - 1) : null;
      prima = sopra ? sopra.textContent.trim() : "";
    }
    var accanto = guida.indexOf(qui) !== -1 && $from.parentOffset === $from.parent.content.size;
    if (accanto || (!qui && guida.indexOf(prima) !== -1)) {
      ed.chain().unsetMark("bold").unsetMark("italic").run();
    }
  }, true);

  // File di testo: l'anteprima ne mostra il contenuto, che la pagina ha appena letto dal
  // server; l'indirizzo si ritrova tra le richieste fatte dalla pagina, dal nome del file.
  function fileLetto(nome) {
    if (!nome || !window.performance || !performance.getEntriesByType) return "";
    var richieste = performance.getEntriesByType("resource");
    for (var i = richieste.length - 1; i >= 0; i--) {
      var url = richieste[i].name;
      if (url.indexOf("/files/") === -1) continue;
      var percorso;
      try { percorso = decodeURIComponent(new URL(url).pathname); } catch (e) { continue; }
      if (percorso.slice(-(nome.length + 1)) === "/" + nome) return new URL(url).pathname;
    }
    return "";
  }

  // Anteprima di un allegato: Helpdesk mostra l'immagine o il file con il solo pulsante di
  // chiusura. Si aggiunge "Scarica" con lo stesso indirizzo.
  function pulsanteScarica() {
    var finestre = document.querySelectorAll("[role=dialog]");
    for (var i = 0; i < finestre.length; i++) {
      var d = finestre[i];
      if (d.querySelector(".essedi-scarica")) continue;
      var media = d.querySelector("img[src*='/files/'], iframe[src*='/files/'], embed[src*='/files/'], " +
        "object[data*='/files/'], video[src*='/files/'], video source[src*='/files/']");
      var chiudi = d.querySelector("button[aria-label='Chiudi'], button[aria-label='Close']");
      var titolo = d.querySelector("h3");
      var nome = titolo ? titolo.textContent.trim() : "";
      var indirizzo = media ? (media.getAttribute("src") || media.getAttribute("data")) : fileLetto(nome);
      if (!indirizzo || !chiudi) continue;
      var a = document.createElement("a");
      a.className = "essedi-scarica";
      a.href = indirizzo;
      a.setAttribute("download", nome);
      a.textContent = "Scarica";
      chiudi.insertAdjacentElement("beforebegin", a);
    }
  }

  // Fine del primo caricamento: la pagina torna visibile (vedi style.py)
  function mostraPagina() {
    var html = document.documentElement;
    if (!html.classList.contains("essedi-attesa")) return;
    var app = document.querySelector("#app");
    if (!app || !app.textContent.trim()) return;
    setTimeout(function () { html.classList.remove("essedi-attesa"); }, 0);
  }

  function controlla() {
    var percorso = location.pathname;
    if (percorso !== percorsoPrecedente) {
      var m = percorso.match(TICKET_CLIENTE);
      if (m && MODULO_NUOVO.test(percorsoPrecedente)) appenaCreato = m[1];
      else if (!m || m[1] !== appenaCreato) appenaCreato = null;
      percorsoPrecedente = percorso;
      compilati = {}; // una nuova apertura del modulo riceve di nuovo le proposte
    }
    if (!KB_CLIENTI) nascondiBaseConoscenza(percorso);
    if (MODULO_NUOVO.test(percorso)) {
      nascondiRiquadriVuoti();
      controllaCampi(false);
      if (percorso.indexOf("/my-tickets/") !== -1) {
        nascondiVociVuote();
        precompila();
        controllaDescrizione(false);
        mostraCoperturaModulo();
      }
    }
    if (PORTALE_CLIENTE.test(percorso)) { etichettaAllegati(); strumentiEditor(); }
    var ticket = percorso.match(TICKET_CLIENTE);
    if (ticket) {
      mostraRiquadro(ticket[1]);
      leggiStato(ticket[1]);
      aggiornaStato(ticket[1]);
      tieniVivoStato(ticket[1]);
      var stato = stati[ticket[1]];
      if (stato) {
        mostraChiuso(ticket[1], stato);
        mostraAttesa(ticket[1], stato);
        nomiTecnici(stato);
      }
    } else {
      fermaStato();
      togliRiquadro();
      var chiuso = document.getElementById(ID_CHIUSO);
      if (chiuso) chiuso.remove();
      mostraAttesa(null, null);
    }
    pulsanteScarica();
  }

  var programmato = false;
  function programma() {
    if (programmato) return;
    programmato = true;
    requestAnimationFrame(function () {
      programmato = false;
      try { controlla(); } catch (e) { /* mai bloccare la pagina */ }
      mostraPagina();
    });
  }

  function avvia() {
    programma();
    new MutationObserver(programma).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("popstate", programma);
    // i campi di testo cambiano valore senza cambiare la pagina
    document.addEventListener("input", programma, true);
  }

  if (document.body) avvia();
  else document.addEventListener("DOMContentLoaded", avvia);
})();
