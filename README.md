# Essedi Helpdesk

Personalizzazioni Essedi per [Frappe Helpdesk](https://github.com/frappe/helpdesk), in un'app separata:
il codice di Helpdesk resta intatto e aggiornabile.

## Contenuto

- **Strato di stile comune** (`essedi_helpdesk/public/css/essedi.css`): colori del tema chiaro
  secondo la guida del marchio Essedi e la guida UI delle app interne (pulsante primario scuro,
  corallo per errori e azioni distruttive). Agisce soprattutto sulle variabili CSS di
  frappe-ui. Le regole su elementi specifici, descritte nel file, sono poche: logo intero
  nella barra laterale, colori dei pallini degli stati, elenco ticket del cliente leggibile
  su schermi stretti (l'oggetto si restringe, sul telefono la colonna Creato si nasconde),
  nome del contatto che va a capo nei dettagli del ticket, bordo dei campi obbligatori
  mancanti, colori della conversazione (risposte di Essedi con fondo grigio-azzurro e barra
  scura, messaggi del cliente bianchi, note interne tratteggiate) ed esempi italiani nelle
  caselle di risposta dei tecnici al posto di «Hi John, ...». Ognuna smette semplicemente
  di agire se Helpdesk cambia quell'elemento.
- **Inserimento del foglio di stile** (`essedi_helpdesk/style.py`): un hook `after_request` aggiunge
  il `<link>` alle pagine `/helpdesk` e alle pagine di accesso di Frappe (`/login`,
  `/update-password`), che non offrono un punto di estensione per i CSS.
  Il link porta la versione dell'app (`?v=`), così i browser scaricano il foglio nuovo
  a ogni rilascio. Nelle pagine `/helpdesk` lo stesso hook aggiunge anche gli script dei
  testi italiani, degli aiuti del portale e degli aiuti per i tecnici (sotto).
- **Testi italiani** (`essedi_helpdesk/public/js/essedi-it.js`): una parte dell'interfaccia
  di Helpdesk ha i testi scritti fissi in inglese nel codice (intestazioni dell'elenco,
  campi e operatori dei filtri, schede del ticket, scadenze SLA, tempi relativi come
  "2 hours ago", editor, base di conoscenza, dashboard) e i record Translation non li
  cambiano. Lo script li sostituisce nella pagina dopo che Helpdesk li ha disegnati:
  - traduce solo i testi che corrispondono esattamente a una voce dell'elenco `T` o a
    uno dei modelli `MODELLI` (tempi, scadenze, date brevi, "Set ...");
  - non tocca editor, campi di testo e contenuto delle email;
  - si attiva solo se la pagina è in italiano (`<html lang="it">`).

  Prima di aggiungere una voce, controlla se il testo si traduce già con un record
  Translation: lo script serve solo per quelli che non passano dalla traduzione di Frappe.
  Dopo un aggiornamento di Helpdesk un testo nuovo o cambiato resta in inglese finché non
  lo si aggiunge all'elenco.
- **Aiuti del portale clienti** (`essedi_helpdesk/public/js/essedi-portale.js`), caricato
  dallo stesso hook nelle pagine `/helpdesk`:
  - nel modulo di apertura nasconde il riquadro degli articoli suggeriti quando non ne trova
    (o mentre li cerca): con una base di conoscenza ancora vuota sembrava un errore. Se ci
    sono articoli pertinenti il riquadro resta;
  - dopo l'invio mostra in cima al ticket «Richiesta 0010 ricevuta»;
  - nella pagina del ticket del cliente mostra in cima la copertura (campo personalizzato
    `copertura`, scritto dal server) con una frase su cosa succede dopo. La frase dipende
    dal testo della copertura: se contiene «preventivo» spiega il preventivo e l'assenza di
    tempi garantiti, se inizia con «Contratto» rimanda al contratto. Se cambi i testi scritti
    dal server, ricontrolla la funzione `cosaSuccede`;
  - nel modulo di apertura, al tentativo di invio, evidenzia insieme tutti i campi
    obbligatori vuoti (Helpdesk ne segnala uno alla volta in un avviso in basso) e porta in
    vista il primo; nel modulo cliente toglie la voce vuota iniziale dai menu a scelta;
  - nel modulo di apertura del cliente propone già compilati il referente («Nome Cognome,
    telefono» dal contatto collegato all'utente) e la sede (quella dell'ultimo ticket aperto
    dallo stesso utente), con una nota sotto il campo. Compila solo campi vuoti e il cliente
    può correggerli. I valori arrivano da `essedi_helpdesk.api.dati_richiedente`, che legge
    solo i dati dell'utente collegato; i nomi dei campi sono in cima a `api.py`, e lo script
    ritrova i campi dal testo di esempio (placeholder) del modello del ticket o dall'etichetta;
  - nel modulo di apertura del cliente, se nella descrizione c'è solo il testo guida del
    modello del ticket (Helpdesk abilita Invia anche così), Invia evidenzia la descrizione con
    un avviso invece di partire. Le righe della guida arrivano da `dati_richiedente`
    (`__guida`, dal modello `Default`); la regola, meno di 10 caratteri oltre la guida, è la
    stessa del Server Script che rifiuta comunque il ticket sul server (vedi Configurazione
    richiesta);
  - in cima al modulo di apertura del cliente mostra la copertura prima dell'invio
    (`__copertura` da `dati_richiedente`), con la stessa frase della pagina del ticket: il
    cliente sa prima di inviare se l'intervento è a preventivo;
  - nel portale clienti aggiunge accanto alla graffetta dell'editor (solo icona) la scritta
    «Allega foto o file», che apre la stessa scelta del file, e fa chiedere conferma a
    «Scarta» prima di cancellare un testo scritto (Helpdesk svuota l'editor senza chiedere);
    nel modulo di apertura «Scarta» annulla tutta la richiesta (oggetto, campi e
    descrizione) e riporta il cliente all'elenco dei ticket, con conferma se ha già scritto
    qualcosa;
  - se in Impostazioni Helpdesk «Mostra la base di conoscenza» è spento, nel
    portale clienti nasconde la voce di menu Base di conoscenza e gli articoli suggeriti, e
    le pagine pubbliche degli articoli (`/helpdesk/kb-public`) rimandano ai ticket. Per i
    tecnici lo stesso interruttore nasconde la voce del menu (vedi sotto);
  - nella pagina del ticket del cliente legge da `essedi_helpdesk.api.stato_ticket` se il
    ticket è chiuso o già valutato (Helpdesk rifiuta i messaggi del cliente in quei casi):
    nasconde il campo di risposta, se la pagina era aperta da prima, e mette una riga che
    invita ad aprire un nuovo ticket citando il numero. Lo stesso metodo dice quali mittenti
    sono tecnici: accanto al loro nome compare «– Assistenza Essedi» e la loro scheda prende
    `data-essedi="tecnico"` (fondo grigio-azzurro e barra scura a sinistra, in `essedi.css`).
    Se nella conversazione compaiono messaggi nuovi a pagina aperta, lo stato si rilegge (al
    massimo ogni 3 secondi); in ogni caso si rilegge ogni 15 secondi finché il ticket è
    aperto, anche a pagina ferma (ogni lettura programma la successiva e, riaprendo un ticket letto da meno di 15 secondi, il timer riparte per il tempo che manca; uscendo dal ticket
    il timer si ferma e con la scheda del browser nascosta non si legge); dopo un errore di
    lettura si riprova da soli dopo 10 secondi;
  - un indirizzo del ticket senza zeri (`/my-tickets/15`) diventa `/my-tickets/0015`: lo fa
    lo script che `style.py` mette nella testa della pagina, perché l'app di Helpdesk legge
    l'indirizzo appena parte;
  - nella descrizione del modulo di apertura il testo scritto accanto o sotto una domanda
    guida resta normale (l'editor continuerebbe il grassetto o il corsivo della guida);
  - nell'anteprima di un allegato aggiunge «Scarica»;
  - nella pagina del ticket, quando il tecnico aspetta una risposta del cliente (stato
    `Replied`, campo `in_attesa` di `essedi_helpdesk.api.stato_ticket`), in cima compare
    l'avviso arancione «Attendiamo una sua risposta», sotto la copertura; sparisce quando il
    ticket non è più in attesa, anche quando il tecnico cambia solo lo stato senza scrivere
    (lo stato si rilegge ogni 15 secondi, come sopra);
  - nella barra dell'editor del portale restano grassetto, corsivo, elenchi, immagine e link:
    i pulsanti dei titoli (con la scritta «Titolo»), citazione, codice, video e «Rimuovi
    formattazione» si nascondono. I pulsanti si riconoscono dal nome (`aria-label`, in
    italiano e in inglese) nella barra che contiene «Grassetto»;
  - se il contatto del cliente non ha un telefono, il referente si propone come «Nome, » con
    la nota di aggiungere il numero;
  - al primo caricamento la pagina resta nascosta finché gli script non hanno applicato testi
    italiani e aiuti (classe `essedi-attesa` messa da `style.py`, tolta dagli script o dopo
    2,5 secondi), così non si vedono per un attimo voci inglesi o la base di conoscenza.

  Il riquadro si costruisce con testo semplice, senza HTML preso dal server.
- **Aiuti per i tecnici** (`essedi_helpdesk/public/js/essedi-tecnici.js`), caricato dallo
  stesso hook nelle pagine `/helpdesk`. Usa solo `frappe.client.get_value` e
  `frappe.client.get_list`, quindi con i permessi del tecnico:
  - nella pagina del ticket (`/helpdesk/tickets/<numero>`) mostra in cima alla
    conversazione una fascia con il contratto dell'azienda del ticket, letto dai campi
    della scheda HD Customer copiati da Contratti & Scadenze (`stato_contratto`,
    `livello_contratto`, `scadenza_contratto`, `presa_in_carico`, `intervento_onsite`,
    `agente_vendita`, `pdf_contratto`). Colori: verde per il contratto attivo,
    arancione se scade entro 30 giorni o è da attivare, rosso se è scaduto (anche con la
    scadenza già passata ma lo stato ancora «Attivo») o se la scheda dice esplicitamente
    «Nessun contratto» (intervento a preventivo), grigio per il ticket senza azienda.
    Se la lettura fallisce, la risposta è vuota o lo stato è vuoto o non riconosciuto, la
    fascia è grigia con «Copertura non disponibile», mai «Nessun contratto»; dopo un errore
    di lettura riprova da sola dopo 10 secondi. La fascia si inserisce nel contenitore
    subito sopra l'area di risposta (`.comm-area`): se Helpdesk cambia quella struttura,
    la fascia smette di comparire;
  - sotto la fascia, il riquadro «Richiesta» ripete in una riga i dati del guasto che nel
    pannello a destra sono in fondo e tagliati: `apparato`, `numero_serie`, `imei`,
    `impatto` (rosso se «Impianto fermo», arancione se «Funziona in parte»),
    `referente_sede` e `sede_intervento`. I campi vuoti non compaiono; senza nessun dato il
    riquadro non c'è. Si rilegge ogni 15 secondi finché il ticket è aperto, anche a pagina
    ferma (ogni lettura programma la successiva e, riaprendo un ticket letto da meno di 15 secondi, il timer riparte per il tempo che manca; uscendo dal ticket il timer si ferma e con
    la scheda del browser nascosta non si legge), così una correzione fatta da un altro
    tecnico compare presto; dopo un errore resta l'ultima lettura e si riprova dopo 10
    secondi;
  - nella cronologia del ticket le righe che non sono mail o note (cambi di campo,
    assegnazione, SLA) sono più piccole e grigie; i cambi di campo senza differenza
    (`.activity[id^='version:']` con valore prima e dopo uguale, per esempio «Aperto →
    Aperto») si nascondono;
  - nell'elenco dei ticket aggiunge al gruppo dei pulsanti a destra dell'intestazione
    (`header > div.shrink-0`, accanto a «Crea») la casella «Cerca seriale o IMEI»: legge
    tutto l'archivio visibile al tecnico, i ticket con `numero_serie` o `imei` compilati a
    blocchi di 2000, li confronta ignorando maiuscole, spazi e trattini e mostra le prime
    10 corrispondenze. L'elenco letto resta in memoria per un minuto; dopo un errore
    compare «Ricerca non disponibile» con «Riprova», e il tentativo successivo rilegge.
    Tab o frecce scelgono un risultato, Invio lo apre (dal campo apre il primo), Esc
    chiude. L'elenco si apre solo mentre il focus è nella ricerca;
  - nella conversazione del ticket ogni scheda prende `data-essedi` solo da dati sicuri, mai
    dal nome visualizzato: la riga di una mail ha l'id `email:<Communication>`, il mittente si
    legge con la stessa lettura della conversazione di Helpdesk
    (`frappe.desk.form.activity.get_activity_timeline`, tutte le pagine di mail), che
    controlla il permesso sul ticket: un tecnico non può leggere le Communication con
    `get_list`. È «tecnico» se la sua email è tra gli HD Agent (ex tecnici
    compresi), altrimenti «cliente»; la riga di una nota interna ha l'id `comment:<codice>`
    («nota»). Accanto al nome compare l'etichetta «Essedi», «Cliente» o «Nota interna». Se
    un dato manca la scheda resta neutra, bianca come in Helpdesk; dopo un errore di lettura
    si riprova da soli dopo 10 secondi, e una mail comparsa dopo la lettura fa rileggere i
    mittenti (al massimo ogni 5 secondi: se l'ultima lettura è troppo recente, la
    rilettura parte allo scadere, anche a pagina ferma);
  - se il tecnico non ha mai scelto il filtro delle risposte pronte, la finestra parte da
    «Tutti» invece che dalle sole risposte personali (chiave `saved-replies-filter` nella
    memoria del browser).
  - se in Impostazioni Helpdesk «Mostra la base di conoscenza» è spento, spariscono anche per
    i tecnici la voce Base di conoscenza del menu a sinistra e i comandi «Base di
    conoscenza» e «Nuovo articolo» della ricerca Ctrl+K: le frecce li saltano e Invio non li
    esegue. Le pagine degli articoli (`/helpdesk/knowledge-base`, `/helpdesk/articles/…`)
    rimandano all'elenco dei ticket. Lo script guarda solo le voci della barra laterale e
    l'elenco dei comandi, mai il contenuto dei ticket. Il pannello «Aiuto» resta: è la guida
    di Helpdesk, non la nostra base di conoscenza. Gli articoli restano nel database: riaccendendo l'interruttore tornano
    visibili a tutti.
- **Interruttore della base di conoscenza** (`essedi_helpdesk/setup.py`): all'installazione e
  a ogni `migrate` l'app crea in Impostazioni Helpdesk (DocType HD Settings) il campo
  `essedi_kb_clienti` («Mostra la base di conoscenza»), spento all'inizio: vale per clienti
  e tecnici (il nome del campo è quello della prima versione, che valeva solo per i
  clienti). Allo stesso modo crea sul contatto il campo
  `essedi_partita_iva` usato dalla registrazione. Si cambia dalla pagina delle impostazioni di Frappe
  (`/app/hd-settings`, ruoli Agent Manager o System Manager): il pannello impostazioni
  dentro l'Helpdesk non mostra i campi aggiunti. `style.py` lo passa agli script della
  pagina come `window.essediHelpdesk`.
- **Registrazione con i dati aziendali** (`essedi_helpdesk/templates/signup.html`,
  `essedi_helpdesk/registrazione.py`): il modulo «Registrati» della pagina di accesso chiede,
  oltre a nome ed email, azienda e telefono (obbligatori) e partita IVA (facoltativa).
  - Il modulo sostituisce quello di Frappe con l'hook `signup_form_template`. È una copia
    di `frappe/templates/signup.html` con gli stessi id per nome ed email, perché li usa lo
    script di accesso di Frappe. Uno script nel modulo aggiunge i campi in più alla chiamata,
    controlla tutti i campi insieme prima del controllo di Frappe (che segnala un errore alla
    volta) e dopo l'invio scrive «Registrazione inviata» sul pulsante. Il telefono è un campo
    di testo con tastiera numerica: con `type="tel"` lo stile di Frappe lo mostrava grigio.
    Dopo un aggiornamento di Frappe confronta le due versioni.
  - `registrazione.sign_up` sostituisce `frappe.core.doctype.user.user.sign_up`
    (`override_whitelisted_methods`). Controlla i dati in più, lascia a Frappe la creazione
    dell'utente e poi li scrive sul contatto: azienda in `company_name`, telefono come numero
    principale, partita IVA nel campo `essedi_partita_iva`, che l'app crea su Contact. Se
    l'utente esisteva già, non cambia nulla. L'azienda indicata è solo un testo: non collega
    il contatto alla scheda cliente (vedi Registrazione dei clienti sotto). A registrazione
    riuscita il messaggio dice da quale indirizzo arriva la mail di verifica (la casella di
    uscita predefinita del sito) e cosa fare se non arriva.
- **Colonne predefinite dell'elenco ticket** (`essedi_helpdesk/overrides.py`): Helpdesk le
  definisce nel codice, quindi l'app estende il controller di HD Ticket
  (`override_doctype_class`).
  - Portale clienti: toglie Priorità, Team e le scadenze SLA (prima risposta e
    risoluzione), che sono riservati ai tecnici (vedi sotto) e resterebbero vuote, e al
    posto di «Creato» mette «Ultimo aggiornamento» (`modified`), con la stessa larghezza:
    le regole per i telefoni in `essedi.css` riconoscono l'elenco del cliente dalle
    larghezze. La colonna delle caselle di selezione resta ma la casella si nasconde.
  - Tecnici (elenco senza una vista scelta): dopo ID, oggetto e stato vengono «Tocca a»
    (se esiste il campo `tocca_a`), Priorità, Cliente, Categoria e Assegnato a; poi le
    altre colonne di Helpdesk. Le viste pubbliche hanno colonne proprie, scelte in
    configurazione.
- **Suggerimenti tolti dalla descrizione** (`essedi_helpdesk/overrides.py`,
  `before_insert` del controller): nei ticket aperti dal portale si toglie dalla
  descrizione il testo di ogni paragrafo che contiene solo un suggerimento del testo guida
  (le righe che non finiscono con «:», come «Se può, alleghi una foto…»). Le domande guida
  restano. Foto (anche dentro un link), video e altri oggetti incollati nello stesso
  paragrafo restano: il paragrafo si toglie solo se resta vuoto.
- **Menu Filtro** (`essedi_helpdesk/overrides.py`, `override_whitelisted_methods`): toglie
  dai campi proposti quelli che l'utente non può leggere per livello di permesso. Helpdesk
  propone ai clienti un elenco fisso con Priorità e scadenze SLA: il server blocca già il
  filtro su quei campi, ma il cliente vedrebbe la voce e poi un errore. Per i tecnici
  l'elenco non cambia.
- **Link nelle mail di notifica** (`essedi_helpdesk/notifiche.py`, `doc_events` su
  Notification Log): le mail di menzione e di assegnazione le manda Frappe, con un pulsante
  verso la scheda del documento nell'area tecnica di Frappe (`/desk/hd-ticket/...`). Per le
  notifiche su un ticket che non hanno già un link, l'app mette quello della pagina del
  ticket in Helpdesk (`/helpdesk/tickets/<numero>`). La campanella di Helpdesk non usa
  questo campo e non cambia. Oggetto e testo della mail si traducono con record
  Translation (vedi Configurazione richiesta).

## Configurazione richiesta

- **Logo della barra laterale** (Impostazioni Helpdesk, campo `brand_logo`): carica l'icona
  quadrata del marchio, non il logo esteso. Helpdesk lo mostra in un riquadro di 32x32 px;
  un logo largo resterebbe illeggibile anche intero. Il logo esteso può restare nelle
  impostazioni del sito web (pagina di accesso).
- **Campi del ticket riservati ai tecnici**: vanno al livello di permesso 8, che i ruoli
  cliente non leggono:
  - Team (`agent_group`) e Priorità (`priority`);
  - tutti i campi dello SLA: `sla`, `response_by`, `resolution_by`, `first_responded_on`,
    `resolution_date`, `first_response_time`, `resolution_time`,
    `first_response_failed_by`, `resolution_failed_by` (`agreement_status` è già al
    livello 8). Senza il campo `sla` il portale non mostra nessuna scadenza;
  - i campi personalizzati interni (per Essedi: stato del contratto e commerciale del
    cliente).

  Per i campi standard si usa un Property Setter `permlevel`, per quelli personalizzati il
  campo `permlevel` del Custom Field. Nascondere un campo nel modello del ticket ("Visible
  to: Agents") non basta: lo toglie dalla pagina del portale ma il cliente può ancora
  leggerlo via API. I campi dello SLA continuano a essere calcolati e salvati anche quando
  il cliente apre un ticket o risponde.
- **Pagina di accesso**: è quella standard di Frappe (`/login`). I testi si cambiano con
  il DocType Translation (lingua `it`), senza toccare il codice:
  - `Welcome! Please sign in to continue.`: frase sotto "Accedi", per dire che è il
    portale assistenza;
  - `jane@example.com`: esempio nel campo email;
  - `Login with Email Link`: pulsante per entrare con un link via email.

  Il nome mostrato da Frappe è in Impostazioni di sistema (`app_name`), il logo in
  Impostazioni del sito web.

  Allo stesso modo si traducono le frasi di Frappe che restano in inglese: recupero della
  password, pagina della nuova password, mail di reimpostazione e di nuovo account. Ai
  clienti si dà del Lei; i pulsanti restano nella forma breve ("Accedi", "Registrati").
- **Mail di notifica ai tecnici** (record Translation, lingua `it`): l'oggetto delle mail
  di assegnazione e di menzione è una frase di Frappe con il tipo di documento, che per i
  ticket sarebbe "HD Ticket". Si traducono le frasi intere senza il tipo, per esempio
  `{0} assigned a new task {1} {2} to you` → `Ti è stato assegnato il ticket: {2}`.
- **Registrazione dei clienti**: si apre togliendo `disable_signup` in Impostazioni del sito
  web; il ruolo dato a chi si registra è `default_role` in Impostazioni del portale (per
  Helpdesk: `HD Customer`). Il modulo con i dati aziendali è dell'app (vedi sopra). Frappe
  crea solo l'utente: il contatto e il collegamento alla scheda cliente si fanno in
  configurazione, con due Server Script (DocType Event):
  - su User, After Insert: per gli utenti del sito web crea il contatto con la stessa email
    e lo collega all'utente (se il contatto esiste già, gli imposta l'utente);
  - su Contact, After Insert: se il dominio della mail corrisponde al campo `domain` di una
    sola scheda cliente (HD Customer, più domini separati da virgola), aggiunge il contatto
    ai suoi membri (`contacts`). Esclude i domini di posta generici (gmail, libero, outlook…):
    quei contatti li collega un tecnico, aiutandosi con l'azienda indicata.

  Helpdesk collega un ticket al cliente solo tramite i membri della scheda cliente, non
  con il Dynamic Link del contatto né con il campo `domain`.
- **Copertura e descrizione dei ticket** (Server Script su HD Ticket):
  - Before Validate: scrive sul ticket `copertura` e `stato_contratto` dai campi della
    scheda cliente (`stato_contratto`, `livello_contratto`, `scadenza_contratto`).
    `copertura_utente` in `api.py` ripete gli stessi testi per mostrarli nel modulo prima
    dell'invio: se cambi i testi nello script, cambiali anche lì;
  - Before Insert: per i ticket aperti dal portale da chi non è tecnico, rifiuta la
    descrizione se, tolte le righe del testo guida, restano meno di 10 caratteri. Se cambi il
    testo guida del modello `Default`, aggiorna anche l'elenco delle righe nello script.
- **Stati dei ticket** (DocType HD Ticket Status):
  - colore (campo `color`): blu = tocca a noi (Aperto), arancione = tocca al cliente
    (In attesa del cliente, colore `Orange`), grigio = concluso (Chiuso), viola = fermo
    per un motivo esterno (In attesa del produttore, In spedizione), verde = Risolto.
    Il rosso resta allo SLA non rispettato. Il foglio di stile porta verde e viola ai
    valori esatti di Narnia;
  - nel menu degli stati del ticket Helpdesk traduce il nome con i suoi testi italiani
    («Replied» = «Risposto»), prima dello script dei testi italiani: un record Translation
    `Replied` → «In attesa del cliente» rende il nome uguale a quello della cronologia;
  - **l'etichetta per i tecnici (`label_agent`) deve restare uguale al nome dello stato**
    (`Open`, `Replied`, `Resolved`, `Closed` per quelli standard): il nome dello stato
    nasce da quel campo e l'interfaccia ritrova lo stato di un ticket confrontandoli. Con
    un'etichetta diversa elenco, portale e intestazione del ticket non mostrano più lo
    stato (pallino nero, "Stato —"), e salvando lo stato Frappe la riporta comunque al
    nome. Il testo italiano per i tecnici lo mette lo script dei testi italiani;
  - l'etichetta per i clienti (`label_customer`) si può scrivere liberamente in italiano.

## Regole del repository

Il portale e' aperto ai clienti, quindi il codice va considerato pubblicabile (AGPL-3.0):
niente credenziali, indirizzi interni o dati dei clienti. Tutto questo resta nella
configurazione del server.

## Installazione

### Con frappe_docker (installazione Essedi)

I container di frappe_docker non scaricano app all'avvio: l'app va inclusa nell'immagine.
Si costruisce un'immagine a strati sopra quella di Helpdesk già in uso, così le versioni
di Frappe e Helpdesk restano identiche. Nel Containerfile, come utente `frappe` e dentro
`/home/frappe/frappe-bench`:

1. clonare il repository in `apps/essedi_helpdesk` e fissare il commit da rilasciare;
2. installarlo con `env/bin/pip install -e apps/essedi_helpdesk`;
3. aggiungere `essedi_helpdesk` a `sites/apps.txt` (attenzione: il file dell'immagine può
   non finire con un a capo);
4. collegare `apps/essedi_helpdesk/essedi_helpdesk/public` in `assets/essedi_helpdesk`:
   l'app ha solo file statici, quindi non serve `bench build`.

Poi, sul server:

1. fare un backup del sito;
2. indicare la nuova immagine nel `docker-compose.yml` e ricreare i container
   (`docker compose up -d`);
3. aggiungere `essedi_helpdesk` anche al `sites/apps.txt` del volume dei siti, che non
   viene dall'immagine;
4. `bench --site <sito> install-app essedi_helpdesk` nel container backend, poi riavviarlo.

Per tornare indietro: `bench --site <sito> uninstall-app essedi_helpdesk`, togliere l'app da
`sites/apps.txt` del volume e rimettere l'immagine precedente nel `docker-compose.yml`.

### Con un bench classico

```bash
bench get-app <url-del-repository>
bench --site <sito> install-app essedi_helpdesk
bench build --app essedi_helpdesk
```

## Aggiornamento

1. Unire la modifica su `main` e aumentare `__version__` in `essedi_helpdesk/__init__.py`.
2. Ricostruire l'immagine con il nuovo commit e un nuovo tag.
3. Fare un backup, indicare il nuovo tag nel `docker-compose.yml` e lanciare
   `docker compose up -d`.
4. `bench --site <sito> migrate` nel container backend.
5. Se è cambiata anche la versione di Helpdesk, aprire elenco, ticket e portale clienti e
   controllare che non siano comparsi testi in inglese: vanno aggiunti a
   `essedi_helpdesk/public/js/essedi-it.js` (o a un record Translation, se il testo passa
   dalla traduzione di Frappe). Controllare anche, come cliente, il modulo di apertura e la
   pagina del ticket: gli aiuti del portale dipendono dalla struttura delle pagine di
   Helpdesk.

Concordare con il responsabile IT giorno e orario prima di aggiornare l'installazione in uso.

## Licenza

AGPL-3.0, come Frappe Helpdesk.
