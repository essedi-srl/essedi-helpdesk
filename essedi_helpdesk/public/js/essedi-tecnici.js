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
 *    Sotto la fascia, il riquadro "Richiesta" ripete in una riga apparato, seriale o IMEI,
 *    impatto (in rosso se l'impianto è fermo), referente e sede. Nella cronologia le righe
 *    dei cambi di campo sono più piccole e quelle senza cambiamento (Aperto → Aperto) spariscono.
 *  - Elenco dei ticket (/helpdesk/tickets): nell'intestazione compare la casella
 *    "Cerca seriale o IMEI". Confronta numero di serie e IMEI dei ticket ignorando
 *    maiuscole, spazi e trattini, e mostra i ticket trovati.
 *  - Base di conoscenza spenta in Impostazioni Helpdesk («Mostra la base di conoscenza»):
 *    spariscono anche per i tecnici la voce del menu a sinistra, le voci «Base di
 *    conoscenza» e «Nuovo articolo» della ricerca Ctrl+K (saltati anche con le frecce, e
 *    Invio non li esegue); le pagine degli articoli (/helpdesk/knowledge-base,
 *    /helpdesk/articles/…) rimandano ai ticket. Il contenuto dei ticket non si tocca.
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
  var CONFIG = window.essediHelpdesk || {};
  var KB_ACCESA = CONFIG.kbClienti !== false;
  var KB_TECNICO = /^\/helpdesk\/(kb|knowledge-base|articles)(\/|$)/;
  var VOCE_KB = ["Base di conoscenza", "Knowledge Base"];
  var OPZIONI_KB = ["Base di conoscenza", "Knowledge Base", "Nuovo articolo", "New article", "New Article"];

  var CAMPI_AZIENDA = ["stato_contratto", "livello_contratto", "scadenza_contratto",
    "presa_in_carico", "intervento_onsite", "agente_vendita", "pdf_contratto"];

  // Lettura dal server: una risposta non riuscita è un errore, mai "nessun dato"
  function leggi(url) {
    return fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!d || !Object.prototype.hasOwnProperty.call(d, "message")) throw new Error("risposta vuota");
        return d.message;
      });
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

  // numero ticket -> { quando, dati, errore } (dati undefined = richiesta in corso)
  var contratti = {};
  var RIPROVA_ERRORE = 10000; // dopo un errore di lettura si riprova dopo 10 secondi

  function ha(o, campo) {
    return !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, campo);
  }

  // stati scritti dalla copia di Contratti & Scadenze; qualsiasi altro valore non è affidabile
  var STATI_NOTI = ["Attivo", "Da attivare", "Scaduto", "Nessun contratto"];

  function leggiContratto(numero) {
    var c = contratti[numero];
    if (c && (c.dati === undefined || Date.now() - c.quando < (c.errore ? RIPROVA_ERRORE : DURATA_CACHE))) return;
    contratti[numero] = { quando: Date.now(), dati: undefined };
    valore("HD Ticket", numero, ["customer"])
      .then(function (t) {
        // get_value può rispondere 200 con {} se non trova righe: senza il campo è una lettura fallita
        if (!ha(t, "customer")) throw new Error("ticket non letto");
        var azienda = t.customer;
        if (!azienda) return { azienda: "" }; // ticket letto, davvero senza azienda
        return valore("HD Customer", azienda, CAMPI_AZIENDA).then(function (a) {
          if (!ha(a, "stato_contratto")) throw new Error("azienda non letta");
          a.azienda = azienda;
          return a;
        });
      })
      .then(function (dati) { contratti[numero] = { quando: Date.now(), dati: dati }; programma(); })
      .catch(function () {
        // lettura fallita: mai "Nessun contratto", che porterebbe a proporre un preventivo
        contratti[numero] = { quando: Date.now(), dati: { errore: true }, errore: true };
        programma();
        setTimeout(programma, RIPROVA_ERRORE + 100);
      });
  }

  function descrivi(d) {
    var stato = d.stato_contratto || "";
    var commerciale = d.agente_vendita ? "Commerciale: " + d.agente_vendita + "." : "";
    if (d.errore) {
      return { colore: "grigio", titolo: "Copertura non disponibile",
        righe: ["Non riesco a leggere il contratto in questo momento: riprovo tra pochi secondi. " +
          "Prima di parlare di preventivo, controlla la scheda dell'azienda."] };
    }
    if (!d.azienda) {
      return { colore: "grigio", titolo: "Azienda non indicata",
        righe: ["Collega il ticket a un'azienda per vedere il contratto."] };
    }
    if (STATI_NOTI.indexOf(stato) === -1) {
      return { colore: "grigio", titolo: "Copertura non disponibile",
        righe: ["Lo stato del contratto nella scheda dell'azienda è vuoto o non riconosciuto" +
          (stato ? " («" + stato + "»)" : "") + ": controlla la scheda prima di parlare di preventivo."] };
    }
    if (stato === "Attivo") {
      var tempi = [];
      if (d.presa_in_carico) tempi.push("presa in carico " + d.presa_in_carico);
      if (d.intervento_onsite) tempi.push("intervento on site " + d.intervento_onsite);
      var righe = [tempi.length ? "Tempi: " + tempi.join(", ") + "." : "Tempi: quelli standard Essedi."];
      var giorni = giorniA(d.scadenza_contratto);
      if (giorni !== null && giorni < 0) {
        // ancora "Attivo" sulla scheda ma già scaduto: la copia oraria non l'ha ancora aggiornato
        return { colore: "rosso", titolo: "Contratto scaduto il " + data(d.scadenza_contratto),
          righe: ["Intervento a preventivo, salvo rinnovo: verificalo con il commerciale." +
            (commerciale ? " " + commerciale : "")] };
      }
      if (giorni !== null && giorni <= GIORNI_AVVISO) {
        righe.push(giorni === 0 ? "Scade oggi, " + data(d.scadenza_contratto) + "." :
          "Scade il " + data(d.scadenza_contratto) + ", tra " + giorni + (giorni === 1 ? " giorno." : " giorni."));
        if (commerciale) righe.push(commerciale);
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
    // qui resta solo lo stato esplicito "Nessun contratto"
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

  /* ---------- Riquadro "Richiesta" sotto la fascia ---------- */

  // I dati del guasto (apparato, seriale, impatto, referente, sede) sono in fondo al pannello
  // a destra, con etichette e valori tagliati. Qui si ripetono in una riga sotto la fascia
  // del contratto. Si rileggono ogni 15 secondi finché il ticket è aperto a video: ogni
  // lettura riuscita programma la successiva (pianificaRichiesta), uscendo dal ticket il
  // timer si ferma (fermaRichiesta), con la scheda del browser nascosta non si legge e si
  // riprende al ritorno. Così una correzione fatta da un altro tecnico compare anche a
  // pagina ferma. Riaprendo un ticket entro 15 secondi i dati in memoria valgono ancora e
  // non parte nessuna lettura: il timer si riprogramma per il tempo che manca. Un campo
  // vuoto non compare; senza nessun dato il riquadro non c'è.
  var ID_RICHIESTA = "essedi-richiesta";
  var DURATA_RICHIESTA = 15000;
  var timerRichiesta = null;
  function fermaRichiesta() { clearTimeout(timerRichiesta); timerRichiesta = null; }
  function pianificaRichiesta(ritardo) {
    fermaRichiesta();
    if (!TICKET_TECNICO.test(location.pathname)) return;
    timerRichiesta = setTimeout(function () {
      timerRichiesta = null;
      if (!document.hidden) programma();
    }, (ritardo === undefined ? DURATA_RICHIESTA : Math.max(ritardo, 0)) + 50);
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) programma(); });
  var CAMPI_RICHIESTA = ["apparato", "numero_serie", "imei", "impatto", "referente_sede", "sede_intervento"];
  var richieste = {}; // numero ticket -> { quando, dati, errore } (dati undefined = in corso)

  function leggiRichiesta(numero) {
    var r = richieste[numero];
    if (r && (r.dati === undefined || Date.now() - r.quando < (r.errore ? RIPROVA_ERRORE : DURATA_RICHIESTA))) return;
    richieste[numero] = { quando: Date.now(), dati: undefined, prima: r && r.dati };
    valore("HD Ticket", numero, CAMPI_RICHIESTA)
      .then(function (t) {
        if (!ha(t, "apparato") && !ha(t, "impatto")) throw new Error("ticket non letto");
        richieste[numero] = { quando: Date.now(), dati: t };
        pianificaRichiesta();
        programma();
      })
      .catch(function () {
        // errore: si tiene quello che si era letto prima, si riprova dopo 10 secondi
        richieste[numero] = { quando: Date.now(), dati: r && r.dati ? r.dati : null, errore: true };
        setTimeout(programma, RIPROVA_ERRORE + 100);
      });
  }

  function vociRichiesta(t) {
    var voci = [];
    if (t.apparato) voci.push({ etichetta: "Apparato", testo: t.apparato });
    if (t.numero_serie) voci.push({ etichetta: "Seriale", testo: t.numero_serie });
    if (t.imei) voci.push({ etichetta: "IMEI", testo: t.imei });
    if (t.impatto) {
      voci.push({ etichetta: "Impatto", testo: t.impatto,
        classe: t.impatto === "Impianto fermo" ? "essedi-impatto-fermo" :
          (t.impatto === "Funziona in parte" ? "essedi-impatto-parziale" : "") });
    }
    if (t.referente_sede) voci.push({ etichetta: "Referente", testo: t.referente_sede });
    if (t.sede_intervento) voci.push({ etichetta: "Sede", testo: t.sede_intervento });
    return voci;
  }

  function togliRichiesta() {
    var r = document.getElementById(ID_RICHIESTA);
    if (r) r.remove();
  }

  function mostraRichiesta(numero) {
    var risposta = document.querySelector(".comm-area");
    var colonna = risposta && risposta.previousElementSibling;
    if (!colonna) return;
    leggiRichiesta(numero);
    var r = richieste[numero];
    // riapertura entro 15 secondi: dati ancora validi, nessuna lettura partita
    if (!timerRichiesta && r && r.dati && !r.errore) pianificaRichiesta(DURATA_RICHIESTA - (Date.now() - r.quando));
    var dati = r && (r.dati === undefined ? r.prima : r.dati);
    if (!dati) return; // prima lettura in corso o non riuscita
    var voci = vociRichiesta(dati);
    if (!voci.length) { togliRichiesta(); return; }

    var chiave = numero + "|" + JSON.stringify(voci);
    var fascia = document.getElementById(ID_FASCIA);
    var esistente = document.getElementById(ID_RICHIESTA);
    var alPosto = esistente && esistente.parentNode === colonna &&
      (fascia && fascia.parentNode === colonna ? esistente.previousElementSibling === fascia : colonna.firstChild === esistente);
    if (alPosto && esistente.getAttribute("data-chiave") === chiave) return;
    togliRichiesta();

    var box = document.createElement("div");
    box.id = ID_RICHIESTA;
    box.className = "essedi-richiesta";
    box.setAttribute("data-chiave", chiave);
    box.setAttribute("aria-label", "Dati della richiesta");
    voci.forEach(function (v) {
      var el = document.createElement("span");
      el.className = "essedi-richiesta-voce" + (v.classe ? " " + v.classe : "");
      var e = document.createElement("small");
      e.textContent = v.etichetta;
      var t = document.createElement("span");
      t.textContent = v.testo;
      t.title = v.testo;
      el.appendChild(e);
      el.appendChild(t);
      box.appendChild(el);
    });
    if (fascia && fascia.parentNode === colonna) fascia.insertAdjacentElement("afterend", box);
    else colonna.insertBefore(box, colonna.firstChild);
  }

  /* ---------- Cronologia: righe di servizio più leggere ---------- */

  // Tra un messaggio e l'altro Helpdesk elenca ogni cambio di campo. Le righe che non dicono
  // niente («Stato: Aperto → Aperto», quando lo stato è passato per un attimo ad altro ed è
  // tornato com'era) si nascondono; le altre restano, più piccole (essedi.css).
  function puliziaCronologia() {
    var righe = document.querySelectorAll(".activity[id^='version:']");
    for (var i = 0; i < righe.length; i++) {
      var riga = righe[i];
      var valori = riga.querySelectorAll("span.font-semibold[data-slot='trigger']");
      var inutile = valori.length === 2 && valori[0].textContent.trim() !== "" &&
        valori[0].textContent.trim() === valori[1].textContent.trim();
      var stato = inutile ? "inutile" : "servizio";
      if (riga.getAttribute("data-essedi-riga") !== stato) riga.setAttribute("data-essedi-riga", stato);
    }
  }

  /* ---------- Ricerca per seriale o IMEI ---------- */

  // { quando, righe, errore } (righe undefined = richiesta in corso; errore = non tenuto in memoria)
  var elencoSeriali = null;
  var BLOCCO = 2000; // ticket letti per richiesta: si continua finché l'archivio non è finito

  function pulisci(s) {
    return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function urlSeriali(inizio) {
    return "/api/method/frappe.client.get_list?doctype=HD%20Ticket" +
      "&fields=" + encodeURIComponent(JSON.stringify(["name", "subject", "numero_serie", "imei", "customer", "status"])) +
      "&or_filters=" + encodeURIComponent(JSON.stringify([["numero_serie", "is", "set"], ["imei", "is", "set"]])) +
      "&order_by=" + encodeURIComponent("creation desc") +
      "&limit_start=" + inizio + "&limit_page_length=" + BLOCCO;
  }

  // Legge tutto l'archivio visibile al tecnico, a blocchi
  function leggiTutto(inizio, raccolte) {
    return leggi(urlSeriali(inizio)).then(function (righe) {
      if (!Array.isArray(righe)) throw new Error("elenco non letto");
      raccolte = raccolte.concat(righe);
      return righe.length < BLOCCO ? raccolte : leggiTutto(inizio + BLOCCO, raccolte);
    });
  }

  function leggiSeriali(forza) {
    var e = elencoSeriali;
    if (e && (e.righe === undefined || (e.errore ? !forza : Date.now() - e.quando < DURATA_CACHE))) return;
    elencoSeriali = { quando: Date.now(), righe: undefined };
    leggiTutto(0, [])
      .then(function (righe) { elencoSeriali = { quando: Date.now(), righe: righe }; aggiornaRisultati(); })
      .catch(function () {
        // errore: nessun elenco vuoto in memoria, al prossimo tentativo si rilegge subito
        elencoSeriali = { quando: Date.now(), righe: [], errore: true };
        aggiornaRisultati();
      });
  }

  var STATI = { Open: "aperto", Replied: "in attesa del cliente", Resolved: "risolto", Closed: "chiuso" };

  function apriTicket(numero) {
    // navigazione interna dell'app, senza ricaricare la pagina
    history.pushState(history.state, "", "/helpdesk/tickets/" + numero);
    window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }

  // daUtente: true solo per azioni del tecnico (scrive, entra nel campo, "Riprova"),
  // così dopo un errore si rilegge al tentativo successivo ma mai in un ciclo automatico
  function aggiornaRisultati(daUtente) {
    var box = document.getElementById(ID_RICERCA);
    if (!box) return;
    var input = box.querySelector("input");
    var lista = box.querySelector(".essedi-cerca-risultati");
    var cercato = pulisci(input.value);
    // risposta arrivata dopo che il tecnico è uscito dalla ricerca: i dati restano in memoria,
    // l'elenco resta chiuso finché non rientra nel campo
    if (daUtente !== true && !box.contains(document.activeElement)) { lista.hidden = true; return; }
    lista.textContent = "";
    if (cercato.length < 3) { lista.hidden = true; return; }
    lista.hidden = false;
    if (daUtente === true || !elencoSeriali) leggiSeriali(daUtente === true);
    if (!elencoSeriali || elencoSeriali.righe === undefined) {
      lista.appendChild(voce("Ricerca in corso…", null));
      return;
    }
    if (elencoSeriali.errore) {
      lista.appendChild(voce("Ricerca non disponibile in questo momento.", null));
      lista.appendChild(voce("Riprova", null, function () { aggiornaRisultati(true); input.focus(); }));
      return;
    }
    var trovati = elencoSeriali.righe.filter(function (t) {
      return pulisci(t.numero_serie).indexOf(cercato) !== -1 || pulisci(t.imei).indexOf(cercato) !== -1;
    });
    if (!trovati.length) { lista.appendChild(voce("Nessun ticket con questo seriale o IMEI.", null)); return; }
    trovati.slice(0, 10).forEach(function (t) {
      var dettagli = [t.numero_serie || t.imei, t.customer, STATI[t.status] || t.status].filter(Boolean).join(" · ");
      lista.appendChild(voce("#" + t.name + " " + (t.subject || ""), dettagli, function () { apriTicket(t.name); }));
    });
    if (trovati.length > 10) lista.appendChild(voce("Altri " + (trovati.length - 10) + ": scrivi più caratteri.", null));
  }

  // azione presente = pulsante raggiungibile con Tab e frecce, attivabile con Invio, Spazio o clic
  function voce(testo, dettagli, azione) {
    var el = document.createElement(azione ? "button" : "div");
    el.className = "essedi-cerca-voce" + (azione ? "" : " essedi-cerca-nota");
    if (azione) {
      el.type = "button";
      // il clic del mouse non deve togliere il focus prima di aprire il ticket
      el.addEventListener("mousedown", function (e) { e.preventDefault(); });
      el.addEventListener("click", azione);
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

  function sposta(lista, input, passo) {
    var voci = Array.prototype.slice.call(lista.querySelectorAll("button.essedi-cerca-voce"));
    if (!voci.length) return;
    var i = voci.indexOf(document.activeElement);
    if (i === -1) { (passo > 0 ? voci[0] : voci[voci.length - 1]).focus(); return; }
    var j = i + passo;
    if (j < 0) { input.focus(); return; }
    voci[Math.min(j, voci.length - 1)].focus();
  }

  function mostraRicerca() {
    if (document.getElementById(ID_RICERCA)) return;
    // Intestazione dell'elenco: gruppo dei pulsanti a destra (figlio diretto dell'intestazione;
    // "header .shrink-0" prenderebbe anche il pulsante della vista, che ha la stessa classe)
    var destra = document.querySelector("header > div.shrink-0");
    if (!destra) return;
    var box = document.createElement("div");
    box.id = ID_RICERCA;
    box.className = "essedi-cerca";
    var input = document.createElement("input");
    input.type = "search";
    input.placeholder = "Cerca seriale o IMEI";
    input.setAttribute("aria-label", "Cerca ticket per numero di serie o IMEI. Frecce o Tab per scegliere un risultato");
    input.autocomplete = "off";
    var lista = document.createElement("div");
    lista.className = "essedi-cerca-risultati";
    lista.setAttribute("aria-live", "polite");
    lista.hidden = true;
    input.addEventListener("input", function () { aggiornaRisultati(true); });
    input.addEventListener("focus", function () { aggiornaRisultati(true); });
    // l'elenco si chiude solo quando il focus esce dal riquadro della ricerca
    box.addEventListener("focusout", function (e) {
      if (!e.relatedTarget || !box.contains(e.relatedTarget)) lista.hidden = true;
    });
    box.addEventListener("keydown", function (e) {
      e.stopPropagation(); // i tasti della ricerca non devono attivare scorciatoie della pagina
      if (e.key === "Escape") { input.value = ""; lista.hidden = true; input.focus(); return; }
      if (e.key === "ArrowDown") { e.preventDefault(); if (lista.hidden) aggiornaRisultati(true); sposta(lista, input, 1); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); sposta(lista, input, -1); return; }
      if (e.key === "Enter" && e.target === input) {
        // Invio nel campo apre il primo risultato; sui risultati vale il pulsante scelto
        var primo = lista.querySelector("button.essedi-cerca-voce");
        if (primo) { e.preventDefault(); primo.click(); }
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

  /* ---------- Conversazione: cliente, tecnico, nota interna ---------- */

  // Helpdesk disegna tutti i messaggi con la stessa scheda bianca. Qui ogni scheda prende
  // l'attributo data-essedi ("tecnico", "cliente" o "nota") e il nome del mittente
  // l'etichetta data-essedi-ruolo; colori ed etichette sono in essedi.css.
  // Il ruolo si decide solo da dati sicuri, mai dal nome visualizzato:
  //  - ogni mail è in una riga con id "email:<codice della Communication>"; il mittente
  //    (email) si legge dalla stessa fonte della conversazione ed è un tecnico se è tra
  //    gli HD Agent, ex tecnici compresi;
  //  - le note interne sono nelle righe con id "comment:<codice>".
  // Se un dato manca (lista non letta, mail nuova non ancora riletta, riga senza id) la
  // scheda resta neutra, bianca come in Helpdesk. Dopo un errore di lettura si riprova
  // da soli dopo 10 secondi; una mail che compare dopo la lettura fa rileggere i mittenti
  // (subito, o allo scadere dei 5 secondi se l'ultima lettura è troppo recente).
  var RIPROVA_MITTENTI = 5000; // rilettura dei mittenti al massimo ogni 5 secondi

  // { stato: "in corso" | "pronto" | "errore", quando, dati }
  var elencoTecnici = { stato: null };
  var mittenti = {}; // numero ticket -> { stato, quando, dati: { codice: email } }

  function serve(voce, durata) {
    if (!voce.stato) return true;
    if (voce.stato === "in corso") return false;
    if (voce.stato === "errore") return Date.now() - voce.quando >= RIPROVA_ERRORE;
    return durata !== undefined && Date.now() - voce.quando >= durata;
  }

  function leggiTecnici() {
    if (!serve(elencoTecnici, DURATA_CACHE * 10)) return;
    elencoTecnici = { stato: "in corso", quando: Date.now(), dati: elencoTecnici.dati };
    leggi("/api/method/frappe.client.get_list?doctype=" + encodeURIComponent("HD Agent") +
      "&fields=" + encodeURIComponent(JSON.stringify(["name"])) + "&limit_page_length=0")
      .then(function (righe) {
        var email = {};
        (righe || []).forEach(function (r) { if (r.name) email[String(r.name).toLowerCase()] = true; });
        elencoTecnici = { stato: "pronto", quando: Date.now(), dati: email };
        programma();
      })
      .catch(function () {
        elencoTecnici = { stato: "errore", quando: Date.now(), dati: elencoTecnici.dati };
        setTimeout(programma, RIPROVA_ERRORE + 200);
      });
  }

  // Mittenti delle mail del ticket: { codice della Communication: email }. Si usa la stessa
  // lettura della conversazione di Helpdesk, che controlla il permesso sul ticket: un
  // tecnico non ha il permesso di leggere le Communication direttamente (get_list ne
  // restituisce zero). Le mail arrivano a pagine: si leggono tutte.
  function mailDelTicket(numero) {
    var base = "/api/method/frappe.desk.form.activity.";
    var ticket = "doctype=" + encodeURIComponent("HD Ticket") + "&name=" + encodeURIComponent(numero);
    var dati = {};
    function aggiungi(risposta, letti) {
      ((risposta && risposta.activities) || []).forEach(function (a) {
        if (a.type === "email" && a.data && a.data.name) dati[a.data.name] = String(a.data.sender || "").toLowerCase();
      });
      var n = Object.keys(dati).length;
      if (!risposta || !risposta.has_more_emails || n <= letti) return dati;
      return leggi(base + "get_more_email_activities?" + ticket + "&start=" + n)
        .then(function (altre) { return aggiungi(altre, n); });
    }
    return leggi(base + "get_activity_timeline?" + ticket +
      "&visible_types=" + encodeURIComponent(JSON.stringify(["email"])))
      .then(function (risposta) { return aggiungi(risposta, 0); });
  }

  function leggiMittenti(numero, forza) {
    var voce = mittenti[numero] || { stato: null };
    if (forza && voce.stato === "pronto") {
      // Mail ancora da classificare: si rilegge, ma al massimo ogni RIPROVA_MITTENTI.
      // Se l'attesa non è finita, si ricontrolla allo scadere, anche a pagina ferma.
      var attesa = RIPROVA_MITTENTI - (Date.now() - voce.quando);
      if (attesa > 0) {
        if (!voce.ricontrollo) {
          voce.ricontrollo = setTimeout(function () { voce.ricontrollo = null; programma(); }, attesa + 50);
        }
        return;
      }
    } else if (!serve(voce)) return;
    mittenti[numero] = { stato: "in corso", quando: Date.now(), dati: voce.dati };
    mailDelTicket(numero)
      .then(function (dati) {
        mittenti[numero] = { stato: "pronto", quando: Date.now(), dati: dati };
        programma();
      })
      .catch(function () {
        mittenti[numero] = { stato: "errore", quando: Date.now(), dati: voce.dati };
        setTimeout(programma, RIPROVA_ERRORE + 200);
      });
  }

  // Indirizzo puro da un mittente come "Mario Rossi <mario@esempio.it>"
  function indirizzo(mittente) {
    var m = /<([^>]+)>/.exec(mittente || "");
    return (m ? m[1] : mittente || "").trim().toLowerCase();
  }

  var ETICHETTE = { tecnico: "Essedi", cliente: "Cliente", nota: "Nota interna" };

  function ruolo(scheda, numero) {
    var riga = scheda.closest("[id^='email:'], [id^='comment:']");
    if (!riga) return null;
    if (riga.id.indexOf("comment:") === 0) return "nota";
    var codice = riga.id.slice("email:".length);
    var voce = mittenti[numero];
    if (!voce || !voce.dati || !Object.prototype.hasOwnProperty.call(voce.dati, codice)) {
      leggiMittenti(numero, true); // mail arrivata dopo l'ultima lettura
      return null;
    }
    var email = indirizzo(voce.dati[codice]);
    if (!email || !elencoTecnici.dati) return null;
    return elencoTecnici.dati[email] ? "tecnico" : "cliente";
  }

  function segnaConversazione(numero) {
    leggiTecnici();
    leggiMittenti(numero);
    var schede = document.querySelectorAll(".timeline-card");
    for (var i = 0; i < schede.length; i++) {
      var scheda = schede[i];
      var nome = scheda.querySelector("span.truncate.font-medium") || scheda.querySelector("span.font-medium");
      var tipo = ruolo(scheda, numero);
      if (!tipo) {
        scheda.removeAttribute("data-essedi");
        if (nome) nome.removeAttribute("data-essedi-ruolo");
        continue;
      }
      if (scheda.getAttribute("data-essedi") !== tipo) scheda.setAttribute("data-essedi", tipo);
      if (nome && nome.getAttribute("data-essedi-ruolo") !== ETICHETTE[tipo]) nome.setAttribute("data-essedi-ruolo", ETICHETTE[tipo]);
    }
  }

  /* ---------- Vista chat della conversazione ---------- */

  // Accanto alle schede Attività / Email / Commenti il tecnico sceglie tra la vista
  // «Classica» di Helpdesk e la vista «Chat»: messaggi del cliente a sinistra, risposte
  // Essedi e note interne a destra, cambi di stato come righe piccole al centro, separatori
  // per giorno e ora esatta al posto di «3 giorni fa». La scelta resta salvata nel browser
  // del tecnico (chiave essedi-vista-conversazione). Lo stile è in essedi.css, sotto la
  // classe essedi-chat dell'elemento html; qui si mettono solo attributi sugli elementi di
  // Helpdesk (mai nodi dentro la cronologia), così Helpdesk continua a gestirla da solo.
  // Giorno e ora vengono dalla stessa lettura della conversazione usata da Helpdesk.
  var ID_VISTA = "essedi-vista";
  var CHIAVE_VISTA = "essedi-vista-conversazione";
  var MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio",
    "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  var GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
  // gli stessi tipi che legge Helpdesk per la cronologia del ticket (TicketTimeline.vue)
  var TIPI_CRONOLOGIA = ["email", "comment", "log",
    { version: ["status", "priority", "agent_group", "ticket_type", "sla"] }];
  var orari = {}; // numero ticket -> { stato, quando, dati: { "email:codice": "2026-12-18 09:40:00" } }

  function vistaChat() {
    try { return localStorage.getItem(CHIAVE_VISTA) === "chat"; } catch (e) { return false; }
  }

  function scegliVista(chat) {
    try { localStorage.setItem(CHIAVE_VISTA, chat ? "chat" : "classica"); } catch (e) { /* resta per questa pagina */ }
    document.documentElement.classList.toggle("essedi-chat", chat);
    programma();
  }

  function mostraInterruttoreVista() {
    // la riga delle schede della conversazione: quella il cui pannello contiene la cronologia
    // (anche il pannello a destra può avere delle schede)
    var liste = document.querySelectorAll('[role="tablist"]'), riga = null;
    for (var j = 0; j < liste.length && !riga; j++) {
      // si sale dalle schede finché il contenitore successivo non contiene la cronologia:
      // l'elemento a cui ci si ferma è la riga delle schede
      var r = liste[j];
      while (r.parentElement && r.parentElement !== document.body &&
        !r.parentElement.querySelector(".activity-timeline")) r = r.parentElement;
      if (r.parentElement && r.parentElement !== document.body) riga = r;
    }
    if (!riga) return;
    var chat = document.documentElement.classList.contains("essedi-chat");
    var box = document.getElementById(ID_VISTA);
    if (!box || box.parentElement !== riga) {
      if (box) box.remove();
      box = document.createElement("div");
      box.id = ID_VISTA;
      box.className = "essedi-vista";
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", "Vista della conversazione");
      [["classica", "Classica"], ["chat", "Chat"]].forEach(function (v) {
        var b = document.createElement("button");
        b.type = "button";
        b.setAttribute("data-vista", v[0]);
        b.textContent = v[1];
        b.addEventListener("click", function () { scegliVista(v[0] === "chat"); });
        box.appendChild(b);
      });
      riga.appendChild(box);
    }
    var bottoni = box.querySelectorAll("button");
    for (var i = 0; i < bottoni.length; i++) {
      var premuto = (bottoni[i].getAttribute("data-vista") === "chat") === chat ? "true" : "false";
      if (bottoni[i].getAttribute("aria-pressed") !== premuto) bottoni[i].setAttribute("aria-pressed", premuto);
    }
  }

  function togliInterruttoreVista() {
    var b = document.getElementById(ID_VISTA);
    if (b) b.remove();
    document.documentElement.classList.remove("essedi-chat");
  }

  function leggiOrari(numero, forza) {
    var voce = orari[numero] || { stato: null };
    if (forza && voce.stato === "pronto") {
      // rilettura al massimo ogni RIPROVA_MITTENTI: se è troppo presto, si rilegge allo scadere
      var attesa = RIPROVA_MITTENTI - (Date.now() - voce.quando);
      if (attesa > 0) {
        if (!voce.ricontrollo) {
          voce.ricontrollo = setTimeout(function () { voce.ricontrollo = null; leggiOrari(numero, true); }, attesa + 50);
        }
        return;
      }
    }
    if (voce.stato === "in corso") return;
    if (voce.stato === "errore" && Date.now() - voce.quando < RIPROVA_ERRORE) return;
    if (!forza && !serve(voce)) return;
    orari[numero] = { stato: "in corso", quando: Date.now(), dati: voce.dati, cercati: voce.cercati };
    leggi("/api/method/frappe.desk.form.activity.get_activity_timeline?doctype=" +
      encodeURIComponent("HD Ticket") + "&name=" + encodeURIComponent(numero) +
      "&visible_types=" + encodeURIComponent(JSON.stringify(TIPI_CRONOLOGIA)))
      .then(function (risposta) {
        // ogni elemento ha "key", lo stesso valore dell'id della riga nella pagina
        var dati = {};
        ((risposta && risposta.activities) || []).forEach(function (a) {
          if (a && a.key && a.timestamp) dati[a.key] = String(a.timestamp);
        });
        orari[numero] = { stato: "pronto", quando: Date.now(), dati: dati, cercati: voce.cercati || {} };
        programma();
      })
      .catch(function () {
        orari[numero] = { stato: "errore", quando: Date.now(), dati: voce.dati };
        setTimeout(programma, RIPROVA_ERRORE + 200);
      });
  }

  // "2026-12-18 09:40:12" -> { giorno: "2026-12-18", ora: "09:40" }
  function parti(ts) {
    var m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(ts || "");
    return m ? { giorno: m[1] + "-" + m[2] + "-" + m[3], ora: m[4] + ":" + m[5], a: +m[1], me: +m[2], g: +m[3] } : null;
  }

  function nomeGiorno(p) {
    var oggi = new Date();
    var d = new Date(p.a, p.me - 1, p.g);
    var diff = Math.round((new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate()) - d) / 86400000);
    if (diff === 0) return "Oggi";
    if (diff === 1) return "Ieri";
    var testo = GIORNI[d.getDay()] + " " + p.g + " " + MESI[p.me - 1];
    if (p.a !== oggi.getFullYear()) testo += " " + p.a;
    return testo.charAt(0).toUpperCase() + testo.slice(1);
  }

  function imposta(el, attributo, valore) {
    if (valore === null) { if (el.hasAttribute(attributo)) el.removeAttribute(attributo); }
    else if (el.getAttribute(attributo) !== valore) el.setAttribute(attributo, valore);
  }

  function segnaGiorniEOre(numero) {
    var voce = orari[numero];
    var righe = document.querySelectorAll(".activity-timeline .activity");
    var prima = null, manca = false;
    for (var i = 0; i < righe.length; i++) {
      var riga = righe[i];
      if (riga.style.display === "none" || riga.getAttribute("data-essedi-riga") === "inutile") continue;
      var ts = null;
      ts = voce && voce.dati ? voce.dati[riga.id] : null;
      // riga nuova: si rilegge una volta; se dopo la rilettura manca ancora (per esempio una
      // mail più vecchia caricata dopo), la riga resta senza giorno e senza ora
      if (!ts && riga.id && voce && voce.stato === "pronto") {
        voce.cercati = voce.cercati || {};
        if (!voce.cercati[riga.id]) { voce.cercati[riga.id] = true; manca = true; }
      }
      var p = parti(ts);
      imposta(riga, "data-essedi-giorno", p && p.giorno !== prima ? nomeGiorno(p) : null);
      if (p) prima = p.giorno;
      var orario = riga.querySelector(".timeline-card span.whitespace-nowrap");
      if (orario) imposta(orario, "data-essedi-ora", p ? p.ora : null);
    }
    if (manca) leggiOrari(numero, true);
  }

  function pulisciGiorniEOre() {
    var segnati = document.querySelectorAll("[data-essedi-giorno], [data-essedi-ora]");
    for (var i = 0; i < segnati.length; i++) {
      segnati[i].removeAttribute("data-essedi-giorno");
      segnati[i].removeAttribute("data-essedi-ora");
    }
  }

  function vistaConversazione(numero) {
    var chat = vistaChat();
    document.documentElement.classList.toggle("essedi-chat", chat);
    mostraInterruttoreVista();
    if (chat) { leggiOrari(numero); segnaGiorniEOre(numero); }
    else pulisciGiorniEOre();
  }

  /* ---------- Colori a colpo d'occhio ---------- */

  // Come in Enterprise Suite, le informazioni che decidono cosa fare si riconoscono dal
  // colore: stato, «Tocca a», priorità e tempi SLA diventano etichette colorate, e le viste
  // del menu hanno l'icona colorata. Qui si mette solo l'attributo data-essedi-colore (o
  // data-essedi-icona) sugli elementi di Helpdesk; i colori sono in essedi.css. Si decide
  // dal testo mostrato: un valore che non è in elenco resta com'è.
  var COLORI_STATO = {
    "Aperto": "blu", "Open": "blu",
    "In attesa del cliente": "arancio", "Replied": "arancio",
    "In attesa del produttore": "viola", "In spedizione": "viola",
    "Risolto": "verde", "Resolved": "verde",
    "Chiuso": "grigio", "Closed": "grigio"
  };
  var COLORI_PRIORITA = { "Urgente": "rosso", "Alta": "arancio", "Media": "blu", "Bassa": "grigio" };
  var COLORI_TOCCA = { "noi": "rosso", "cliente": "grigio" };
  var COLORI_VISTE = {
    "Tocca a noi": "rosso", "SLA scaduti o in scadenza": "arancio", "Da assegnare": "blu",
    "Produttore / spedizione": "viola", "Senza contratto attivo": "grigio", "I miei ticket aperti": "verde"
  };
  var COLONNE_COLORATE = { "Stato": COLORI_STATO, "Tocca a": COLORI_TOCCA, "Priorità": COLORI_PRIORITA };

  function coloreSla(testo) {
    if (/^In ritardo/i.test(testo)) return "rosso";
    if (/^Scade tra/i.test(testo)) return /^Scade tra \d+m\b|^Scade tra [01]h\b/i.test(testo) ? "arancio" : "verde";
    return null;
  }

  function coloraVoce(el, colore) {
    if (el) imposta(el, "data-essedi-colore", colore || null);
  }

  // Elenco dei ticket: le colonne si riconoscono dall'intestazione, quindi funziona anche
  // se il tecnico sposta o nasconde le colonne.
  function coloraElenco() {
    var griglie = document.querySelectorAll("div.grid");
    var testa = null;
    for (var i = 0; i < griglie.length && !testa; i++) {
      if (griglie[i].closest("a")) continue;
      var t = griglie[i].textContent;
      if (t.indexOf("Oggetto") !== -1 && t.indexOf("Stato") !== -1) testa = griglie[i];
    }
    if (!testa) return;
    var colonne = {};
    for (var c = 0; c < testa.children.length; c++) {
      var nome = testa.children[c].textContent.trim();
      if (COLONNE_COLORATE[nome] || nome === "Prima risposta" || nome === "Risoluzione") colonne[c] = nome;
    }
    var righe = document.querySelectorAll('a[href^="/helpdesk/tickets/"] div.grid');
    for (var r = 0; r < righe.length; r++) {
      var celle = righe[r].children, tocca = null;
      for (var k in colonne) {
        var cella = celle[k];
        if (!cella) continue;
        var voce = cella.querySelector('[data-slot="trigger"]');
        var testo = voce ? voce.textContent.trim() : "";
        if (colonne[k] === "Prima risposta" || colonne[k] === "Risoluzione") continue; // già colorati da Helpdesk
        var colore = COLONNE_COLORATE[colonne[k]][testo] || null;
        coloraVoce(voce, colore);
        if (colonne[k] === "Tocca a") tocca = testo;
      }
      var link = righe[r].closest("a");
      if (link) imposta(link, "data-essedi-tocca", tocca === "noi" ? "noi" : null);
    }
  }

  // Menu a sinistra: icona colorata per le viste pubbliche
  function coloraViste() {
    var bottoni = document.querySelectorAll("nav button");
    for (var i = 0; i < bottoni.length; i++) {
      var colore = COLORI_VISTE[bottoni[i].textContent.trim()] || null;
      imposta(bottoni[i], "data-essedi-icona", colore);
    }
  }

  // Pagina del ticket: stato in alto a destra, priorità e tempi SLA nel pannello a destra
  function coloraTicket() {
    var bottoni = document.querySelectorAll("button[aria-label]");
    for (var i = 0; i < bottoni.length; i++) {
      var colore = COLORI_STATO[bottoni[i].getAttribute("aria-label")];
      if (colore && bottoni[i].closest("header, [role='banner'], .border-b")) coloraVoce(bottoni[i], colore);
    }
    var etichette = document.querySelectorAll("div.shrink-0.truncate");
    for (var j = 0; j < etichette.length; j++) {
      var nome = etichette[j].textContent.trim();
      var valore = etichette[j].nextElementSibling;
      if (!valore) continue;
      if (nome === "Priorità") {
        // È un campo modificabile: il valore è nella casella di testo
        var campo = valore.querySelector('[data-slot="trigger"]');
        var casella = campo && campo.querySelector("input");
        if (campo) imposta(campo, "data-essedi-campo", casella ? COLORI_PRIORITA[casella.value.trim()] || null : null);
      } else if (nome === "Prima risposta" || nome === "Risoluzione") {
        var sla = valore.querySelector("span.truncate");
        coloraVoce(sla, sla ? coloreSla(sla.textContent.trim()) : null);
      }
    }
  }

  /* ---------- Immagini dentro i messaggi ---------- */

  // Una foto nel messaggio (per esempio una schermata) si confondeva con la pagina: ora ha
  // una cornice e non esce dalla scheda. Il testo delle mail è in un riquadro separato
  // (iframe dello stesso sito), quindi la regola si aggiunge anche lì dentro.
  var ID_STILE_IMG = "essedi-stile-immagini";
  // !important: il riquadro della mail ha già le sue regole per le immagini
  var STILE_IMG = "img{max-width:100%!important;height:auto!important;border:1px solid #d9dde5!important;border-radius:8px!important;" +
    "padding:2px!important;background:#fff!important;box-sizing:border-box!important}";

  function cornicePerImmagini() {
    var riquadri = document.querySelectorAll(".activity-timeline iframe");
    for (var i = 0; i < riquadri.length; i++) {
      var doc = null;
      try { doc = riquadri[i].contentDocument; } catch (e) { doc = null; }
      if (!doc || !doc.head || doc.getElementById(ID_STILE_IMG)) continue;
      var s = doc.createElement("style");
      s.id = ID_STILE_IMG;
      s.textContent = STILE_IMG;
      doc.head.appendChild(s);
    }
  }

  /* ---------- Risposte pronte: si parte da "Tutti" ---------- */

  // La finestra delle risposte pronte mostra all'inizio solo quelle personali (filtro
  // salvato nel browser, chiave "saved-replies-filter"), e quelle comuni sembrano sparite.
  // Se il tecnico non ha ancora scelto un filtro, si parte da "Tutti"; la sua scelta poi resta.
  try {
    if (window.localStorage && localStorage.getItem("saved-replies-filter") === null) {
      localStorage.setItem("saved-replies-filter", "All");
    }
  } catch (e) { /* browser senza memoria locale: resta il filtro di Helpdesk */ }

  /* ---------- Base di conoscenza spenta ---------- */

  // Con l'interruttore spento si nascondono la voce del menu a sinistra dei tecnici (anche
  // a menu compresso, dove il testo è solo nascosto) e i comandi della ricerca Ctrl+K; le
  // pagine degli articoli rimandano ai ticket. Si guarda solo dentro la barra laterale e
  // l'elenco dei comandi: il contenuto dei ticket e gli altri elenchi non si toccano. Il
  // pannello «Aiuto» resta: è la guida di Helpdesk.
  function nascondiBaseConoscenza(percorso) {
    if (KB_TECNICO.test(percorso)) {
      location.replace("/helpdesk/tickets");
      return;
    }
    // voci della barra laterale: blocchi "group/sidebar-item" dentro il menu (nav)
    var voci = document.querySelectorAll('nav [class~="group/sidebar-item"]');
    for (var i = 0; i < voci.length; i++) {
      if (VOCE_KB.indexOf(voci[i].textContent.trim()) === -1) continue;
      if (voci[i].style.display !== "none") voci[i].style.display = "none";
    }
    var opzioni = opzioniComandi();
    for (var j = 0; j < opzioni.length; j++) {
      if (comandoNascosto(opzioni[j]) && opzioni[j].style.display !== "none") opzioni[j].style.display = "none";
    }
    saltaComandoNascosto();
  }

  // Ricerca Ctrl+K. Helpdesk scorre i comandi con un indice suo, che non sa nulla delle
  // righe nascoste: con le frecce si arriverebbe comunque al comando nascosto, e Invio lo
  // eseguirebbe. Invio su un comando nascosto si blocca prima che arrivi a Helpdesk; se la
  // riga evidenziata è nascosta (dopo una freccia o mentre si scrive) si manda un'altra
  // freccia nella stessa direzione, o nell'altra se l'elenco è finito.
  function opzioniComandi() {
    return document.querySelectorAll("#command-palette-list [role=option]");
  }

  function comandoNascosto(opzione) {
    return OPZIONI_KB.indexOf(opzione.textContent.trim()) !== -1;
  }

  function comandoAttivo() {
    return document.querySelector('#command-palette-list [role=option][aria-selected="true"]');
  }

  var ultimaDirezione = "ArrowDown";
  var FRECCIA_OPPOSTA = { ArrowDown: "ArrowUp", ArrowUp: "ArrowDown" };

  function premi(tasto) {
    var bersaglio = document.activeElement && document.activeElement !== document.body ?
      document.activeElement : document.getElementById("command-palette-list");
    if (!bersaglio) return;
    bersaglio.dispatchEvent(new KeyboardEvent("keydown", { key: tasto, bubbles: true, cancelable: true }));
  }

  // Un tasto alla volta: Helpdesk aggiorna la riga evidenziata al disegno successivo,
  // quindi si controlla di nuovo solo dopo. Se la riga non si è mossa l'elenco è finito
  // in quella direzione e si torna indietro.
  var salto = null;
  function saltaComandoNascosto() {
    if (salto) return;
    var attivo = comandoAttivo();
    if (!attivo || !comandoNascosto(attivo)) return;
    salto = { riga: attivo, direzione: ultimaDirezione, tentativi: 0 };
    passoSalto();
  }

  function passoSalto() {
    premi(salto.direzione);
    setTimeout(function () {
      var attivo = comandoAttivo();
      if (!attivo || !comandoNascosto(attivo) || ++salto.tentativi >= 8) { salto = null; return; }
      if (attivo === salto.riga) salto.direzione = FRECCIA_OPPOSTA[salto.direzione];
      salto.riga = attivo;
      passoSalto();
    }, 30);
  }

  document.addEventListener("keydown", function (e) {
    if (KB_ACCESA || !document.getElementById("command-palette-list")) return;
    var giu = e.key === "ArrowDown" || (e.ctrlKey && e.key === "n");
    var su = e.key === "ArrowUp" || (e.ctrlKey && e.key === "p");
    if (giu || su) {
      ultimaDirezione = giu ? "ArrowDown" : "ArrowUp";
      if (e.isTrusted) setTimeout(saltaComandoNascosto, 0);
      return;
    }
    if (e.key === "Home") ultimaDirezione = "ArrowDown";
    if (e.key === "End") ultimaDirezione = "ArrowUp";
    if (e.key === "Home" || e.key === "End") { setTimeout(saltaComandoNascosto, 0); return; }
    if (e.key === "Enter") {
      var attivo = comandoAttivo();
      if (attivo && comandoNascosto(attivo)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
  }, true);

  /* ---------- Ciclo ---------- */

  function controlla() {
    var percorso = location.pathname;
    if (!KB_ACCESA) {
      nascondiBaseConoscenza(percorso);
      if (KB_TECNICO.test(percorso)) return;
    }
    var ticket = percorso.match(TICKET_TECNICO);
    if (ticket) {
      mostraFascia(ticket[1]);
      mostraRichiesta(ticket[1]);
      segnaConversazione(ticket[1]);
      puliziaCronologia();
      vistaConversazione(ticket[1]);
      cornicePerImmagini();
      coloraTicket();
    } else { fermaRichiesta(); togliFascia(); togliRichiesta(); togliInterruttoreVista(); }
    if (ELENCO_TECNICO.test(percorso)) { mostraRicerca(); coloraElenco(); }
    else togliRicerca();
    coloraViste();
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
