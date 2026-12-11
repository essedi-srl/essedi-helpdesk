"""Aggiunge foglio di stile e testi italiani Essedi alle pagine dell'Helpdesk.

La pagina /helpdesk di Helpdesk e' un file HTML generato in fase di build e non offre
punti in cui aggiungere fogli di stile o script. Invece di modificarla, inseriamo i tag
nella risposta HTML, subito prima di </head>, cosi' il codice di Helpdesk resta intatto.
- foglio di stile: pagine /helpdesk e pagine di accesso di Frappe (da cui passano
  tecnici e clienti);
- script dei testi italiani (public/js/essedi-it.js) e degli aiuti del portale clienti
  (public/js/essedi-portale.js) e degli aiuti per i tecnici (public/js/essedi-tecnici.js):
  solo pagine /helpdesk, perche'
  le pagine di accesso si traducono gia' da configurazione. Prima degli script, sempre
  nelle pagine /helpdesk, window.essediHelpdesk porta le impostazioni che usano
  (per ora: se mostrare ai clienti la base di conoscenza). Prima ancora, la classe
  essedi-attesa nasconde la pagina finché gli script non l'hanno sistemata (al massimo
  2,5 secondi).
"""

import json

import frappe

from essedi_helpdesk import __version__

CSS_HREF = "/assets/essedi_helpdesk/css/essedi.css"
JS_SRC = (
	"/assets/essedi_helpdesk/js/essedi-it.js",
	"/assets/essedi_helpdesk/js/essedi-portale.js",
	"/assets/essedi_helpdesk/js/essedi-tecnici.js",
)

# Script nella testa delle pagine /helpdesk, eseguito prima dell'app di Helpdesk:
# - nasconde la pagina finché gli script Essedi non l'hanno sistemata (essedi.css,
#   classe essedi-attesa; il timer la mostra comunque dopo 2,5 secondi);
# - corregge l'indirizzo di un ticket scritto senza zeri (/my-tickets/15 -> /my-tickets/0015):
#   l'app legge l'indirizzo appena parte e risponderebbe "Ticket non trovato".
SCRIPT_IN_TESTA = (
	"(function(){var h=document.documentElement;h.classList.add('essedi-attesa');"
	"setTimeout(function(){h.classList.remove('essedi-attesa')},2500);"
	"var m=location.pathname.match(/^\\/helpdesk\\/(my-tickets|tickets)\\/(\\d{1,3})\\/?$/);"
	"if(m)history.replaceState(history.state,'','/helpdesk/'+m[1]+'/'+('0000'+m[2]).slice(-4)"
	"+location.search+location.hash);})();"
)

# Pagine di Frappe da cui si entra nell'Helpdesk: accesso e scelta della nuova password
PAGINE_DI_ACCESSO = ("/login", "/update-password")


def _is_helpdesk_page(path: str) -> bool:
	return path == "/helpdesk" or path.startswith("/helpdesk/")


def _is_styled_page(path: str) -> bool:
	return _is_helpdesk_page(path) or path in PAGINE_DI_ACCESSO


def _configurazione() -> dict:
	"""Impostazioni lette dagli script del portale (window.essediHelpdesk)."""
	try:
		kb = bool(frappe.db.get_single_value("HD Settings", "essedi_kb_clienti"))
	except Exception:
		kb = True  # campo non ancora creato (migrate non eseguito): portale come prima
	return {"kbClienti": kb}


def inject_style(response=None, request=None):
	"""Hook after_request: non deve mai rompere la risposta."""
	try:
		if response is None or request is None:
			return
		path = request.path or ""
		if not _is_styled_page(path):
			return
		if response.mimetype != "text/html" or response.direct_passthrough:
			return
		body = response.get_data(as_text=True)
		if CSS_HREF in body or "</head>" not in body:
			return
		tags = f'<link rel="stylesheet" href="{CSS_HREF}?v={__version__}">'
		if _is_helpdesk_page(path):
			# pagina nascosta finché gli script non hanno tradotto (essedi.css, essedi-attesa);
			# il timer la mostra comunque se uno script non parte
			tags += f"<script>{SCRIPT_IN_TESTA}</script>"
			tags += f"<script>window.essediHelpdesk={json.dumps(_configurazione())};</script>"
			tags += "".join(f'<script src="{src}?v={__version__}" defer></script>' for src in JS_SRC)
		response.set_data(body.replace("</head>", tags + "</head>", 1))
	except Exception:
		frappe.log_error(title="essedi_helpdesk: stile non applicato")
