"""Notifiche di Frappe (menzioni, assegnazioni) che riguardano un ticket.

Frappe manda la mail di notifica con un pulsante verso la scheda del documento
nell'area tecnica di Frappe (/desk/hd-ticket/<numero>), non verso la pagina del
ticket in Helpdesk. Se la notifica non ha già un link, mettiamo quello di Helpdesk:
la mail lo usa al posto della scheda di Frappe. La campanella di Helpdesk non legge
questo campo, quindi non cambia.
"""

import frappe


def link_al_ticket(doc, method=None):
	if doc.document_type == "HD Ticket" and doc.document_name and not doc.link:
		doc.link = frappe.utils.get_url(f"/helpdesk/tickets/{doc.document_name}")
