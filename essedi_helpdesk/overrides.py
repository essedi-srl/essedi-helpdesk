"""Estensioni dei controller e delle API di Helpdesk."""

import re

import frappe
from helpdesk.api.doc import get_filterable_fields as helpdesk_get_filterable_fields
from helpdesk.helpdesk.doctype.hd_ticket.hd_ticket import HDTicket

# Campi riservati ai tecnici (Team, Priorità, scadenze SLA): sul server sono al livello
# di permesso 8, che i clienti non leggono. Nell'elenco del portale resterebbero colonne
# vuote, quindi le togliamo.
COLONNE_NASCOSTE_AL_CLIENTE = {"priority", "agent_group", "response_by", "resolution_by"}


def campi_non_leggibili(doctype: str) -> set:
	"""Campi del DocType che l'utente corrente non può leggere per livello di permesso."""
	meta = frappe.get_meta(doctype)
	livelli = meta.get_permlevel_access("read")
	return {df.fieldname for df in meta.fields if (df.permlevel or 0) not in livelli}


# Elenco dei tecnici senza una vista scelta: le colonne che servono a colpo d'occhio
# (chi deve muoversi, priorità, cliente, categoria) vengono subito dopo l'oggetto, prima
# delle scadenze SLA. Le altre colonne di Helpdesk restano dopo, nello stesso ordine.
ORDINE_TECNICI = ["name", "subject", "status", "tocca_a", "priority", "customer", "ticket_type", "_assign"]
LARGHEZZE_TECNICI = {"subject": "20rem", "status": "10rem", "customer": "12rem", "_assign": "9rem", "priority": "6rem", "ticket_type": "9rem"}
COLONNA_TOCCA_A = {"label": "Tocca a", "type": "Select", "key": "tocca_a", "width": "6rem"}

# Portale clienti: al posto di "Creato" la data dell'ultimo aggiornamento, che dice se c'è
# qualcosa di nuovo. Stessa larghezza (8rem): le regole per i telefoni in essedi.css
# riconoscono l'elenco del cliente dalle larghezze delle colonne.
COLONNA_AGGIORNATO = {"label": "Ultimo aggiornamento", "type": "Datetime", "key": "modified", "width": "8rem"}


def colonne_tecnici(colonne: list, campi: set) -> list:
	"""Colonne dell'elenco dei tecnici nell'ordine di ORDINE_TECNICI, poi tutte le altre.
	«Tocca a» si aggiunge solo se il campo esiste nel ticket."""
	colonne = [dict(c) for c in colonne]
	if "tocca_a" in campi and not any(c.get("key") == "tocca_a" for c in colonne):
		colonne.append(dict(COLONNA_TOCCA_A))
	for c in colonne:
		if c.get("key") in LARGHEZZE_TECNICI:
			c["width"] = LARGHEZZE_TECNICI[c["key"]]
	posizione = {k: i for i, k in enumerate(ORDINE_TECNICI)}
	return sorted(colonne, key=lambda c: posizione.get(c.get("key"), len(ORDINE_TECNICI)))


class EssediHDTicket(HDTicket):
	@staticmethod
	def default_list_data(show_customer_portal_fields=False):
		data = HDTicket.default_list_data(show_customer_portal_fields)
		if show_customer_portal_fields:
			data["columns"] = [
				dict(COLONNA_AGGIORNATO) if col.get("key") == "creation" else col
				for col in data["columns"]
				if col.get("key") not in COLONNE_NASCOSTE_AL_CLIENTE
			]
		else:
			campi = {df.fieldname for df in frappe.get_meta("HD Ticket").fields}
			data["columns"] = colonne_tecnici(data["columns"], campi)
			if "tocca_a" in campi and "tocca_a" not in data["rows"]:
				data["rows"] = list(data["rows"]) + ["tocca_a"]
		return data

	def before_insert(self):
		super().before_insert()
		if self.via_customer_portal and self.description:
			self.description = togli_suggerimenti(self.description)


def togli_suggerimenti(html: str) -> str:
	"""Toglie dalla descrizione i suggerimenti del testo guida rimasti com'erano.

	Il testo guida del modulo cliente ha domande che finiscono con «:» (restano: danno la
	struttura alla richiesta) e suggerimenti come «Se può, alleghi una foto…», che nel
	messaggio inviato non servono più. Si toglie solo il testo di un paragrafo che contiene
	esattamente un suggerimento e niente altro scritto dal cliente. Foto e altri contenuti
	incollati nello stesso paragrafo restano: il paragrafo si cancella solo se è vuoto."""
	from essedi_helpdesk.api import MODELLO_CLIENTI, righe_guida

	suggerimenti = {r for r in righe_guida(MODELLO_CLIENTI) if not r.endswith(":")}
	if not suggerimenti:
		return html

	def sostituisci(m):
		paragrafo = m.group(0)
		testo = " ".join(frappe.utils.strip_html(paragrafo).replace("&nbsp;", " ").split())
		if testo not in suggerimenti:
			return paragrafo
		contenuti = [c.group(0) for c in CONTENUTI_DA_TENERE.finditer(paragrafo)]
		if not contenuti:
			return ""
		apertura = re.match(r"<p\b[^>]*>", paragrafo, flags=re.I).group(0)
		return apertura + "".join(contenuti) + "</p>"

	return re.sub(r"<p\b[^>]*>.*?</p>", sostituisci, html, flags=re.I | re.S)


# Contenuti che non sono testo e non si perdono mai togliendo un suggerimento: immagini
# (anche dentro un link) e video o altri oggetti incollati nell'editor.
CONTENUTI_DA_TENERE = re.compile(
	r"<a\b[^>]*>\s*<img\b[^>]*>\s*</a>|<img\b[^>]*>|<(video|audio|iframe|picture|object)\b.*?</\1>",
	flags=re.I | re.S,
)


@frappe.whitelist()
def get_filterable_fields(
	doctype: str,
	show_customer_portal_fields: bool = False,
	ignore_team_restrictions: bool = False,
):
	"""Campi proposti nel menu Filtro, senza quelli che l'utente non può leggere.

	Helpdesk propone ai clienti un elenco fisso che comprende Priorità e scadenze SLA:
	il server blocca comunque il filtro su quei campi, ma il cliente vedrebbe la voce e
	poi un errore. Per i tecnici non cambia niente: leggono tutti i livelli.
	"""
	campi = helpdesk_get_filterable_fields(
		doctype,
		show_customer_portal_fields=show_customer_portal_fields,
		ignore_team_restrictions=ignore_team_restrictions,
	)
	nascosti = campi_non_leggibili(doctype)
	return [c for c in campi if c.get("fieldname") not in nascosti]
