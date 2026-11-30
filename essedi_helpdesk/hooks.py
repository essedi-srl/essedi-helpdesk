app_name = "essedi_helpdesk"
app_title = "Essedi Helpdesk"
app_publisher = "Essedi Srl"
app_description = "Personalizzazioni Essedi per Frappe Helpdesk"
app_email = "info@essedisrl.eu"
app_license = "AGPL-3.0"
required_apps = ["helpdesk"]

# Foglio di stile e testi italiani Essedi nelle pagine /helpdesk (tecnici e portale clienti) e di accesso
after_request = ["essedi_helpdesk.style.inject_style"]

# Elenco ticket del portale clienti senza le colonne riservate ai tecnici
override_doctype_class = {"HD Ticket": "essedi_helpdesk.overrides.EssediHDTicket"}

# Menu Filtro senza i campi che l'utente non può leggere (per i clienti: Priorità, SLA)
override_whitelisted_methods = {
	"helpdesk.api.doc.get_filterable_fields": "essedi_helpdesk.overrides.get_filterable_fields",
	# Registrazione con azienda, telefono e partita IVA (modulo in templates/signup.html)
	"frappe.core.doctype.user.user.sign_up": "essedi_helpdesk.registrazione.sign_up",
}

# Mail di menzione e assegnazione: il pulsante apre il ticket in Helpdesk, non la scheda di Frappe
doc_events = {"Notification Log": {"before_insert": "essedi_helpdesk.notifiche.link_al_ticket"}}

# Interruttore "Mostra la base di conoscenza ai clienti" in Impostazioni Helpdesk
after_install = "essedi_helpdesk.setup.crea_campi"
after_migrate = ["essedi_helpdesk.setup.crea_campi"]

# Modulo "Registrati" della pagina di accesso con i dati aziendali
signup_form_template = "essedi_helpdesk/templates/signup.html"
