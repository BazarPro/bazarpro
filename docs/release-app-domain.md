# Release mit eigener App-Domain

## Vor dem Tag

- [ ] `DOMAIN_NAME=bazarpro.de` als GitHub-Variable und Secret konsistent halten. Traefik leitet `/api` auf beiden Domains an Rust und die übrigen Pfade von `app.bazarpro.de` an die SPA weiter. Der gleiche Frontend-Container liefert auf `bazarpro.de` den separaten Astro-Build aus. Beide werden mit demselben Tag aktualisiert.
- [ ] DNS, vorgeschalteten Proxy, Wildcard-Zertifikat und WebSocket-Weiterleitung für `app.bazarpro.de` prüfen. Host-Header erhalten. HTML, `sw.js` und API am Proxy nicht dauerhaft zwischenspeichern.
- [ ] Bei aktivierter Anmeldung die Rücksprungadressen `https://app.bazarpro.de/api/auth/oauth/google/callback` und `https://app.bazarpro.de/api/auth/oauth/github/callback` einstellen. Alte Adressen für einen möglichen Rückwechsel erhalten, soweit der Anbieter das erlaubt.
- [ ] Datenschutzhinweise zum lokalen Speicher prüfen. Im Adminbereich gespeicherte Rechtstexte haben Vorrang vor den mitgelieferten Vorlagen. Hinweise auf die noch ausstehende Store-Veröffentlichung dort ebenfalls prüfen.
- [ ] Wechsel außerhalb eines laufenden Basars planen. Alle Geräte vorher online synchronisieren. Cookies, lokale Entwürfe und Offline-Daten ziehen nicht automatisch auf die neue Domain um. Erneute Anmeldung und Kamerafreigabe ankündigen.
- [ ] Datenbank und Uploads sichern und die Wiederherstellung prüfen. Der automatische Dump vor dem Deploy kann fehlschlagen, ohne den Deploy zu stoppen.
- [ ] Den App-Stand und die getrennten Docs jeweils in den vorgesehenen Release-Stand übernehmen. Ein Tag mit Präfix `v` startet Produktion und anschließend die Demo. Die Docs veröffentlichen bei einem Push auf `main`. Die neuen App-Links erst nach dem Domainwechsel veröffentlichen.

## SumUp

| Umgebung   | GitHub Actions                                                                                                             | In SumUp registrierte Redirect URI                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Produktion | `SUMUP_CLIENT_ID` als Variable oder Secret und `SUMUP_CLIENT_SECRET` als Secret der Live-OAuth-App                         | `https://app.bazarpro.de/api/sumup/callback`               |
| Demo       | `SUMUP_DEMO_MERCHANT_CODE` als Variable mit dem Händlercode des Sandbox-Kontos, dazu standardmäßig die Review-Zugangsdaten | `https://demo.bazarpro.de/api/sumup/callback`              |
| Review     | `SUMUP_REVIEW_CLIENT_ID` und `SUMUP_REVIEW_CLIENT_SECRET` der Sandbox, optional `SUMUP_REVIEW_SCOPES`                      | `https://review-<PR>.bazarpro.de/api/sumup/callback` je PR |

- [ ] Für die Live-App die im Backend angeforderten Scopes prüfen. Sie lauten `payments user.profile_readonly readers.read readers.write transactions.history`. Erst nach Freigabe mit dem vorgesehenen Händler testen. Die Anmeldung erfolgt über [SumUp OAuth](https://developer.sumup.com/tools/authorization/oauth/). Der Client-Secret verschlüsselt gespeicherte Tokens. Nach einem Wechsel Konten neu verbinden.
- [ ] Der optionale `SUMUP_AFFILIATE_KEY` wird im Produktionsbackend aus der Variable oder dem Secret gelesen. Der spätere native Build liest nur die Variable. Keine OAuth-Secrets in Vite oder Astro hinterlegen.
- [ ] Für eine eigene Demo-OAuth-App beide Werte `SUMUP_DEMO_CLIENT_ID` und `SUMUP_DEMO_CLIENT_SECRET` zusammen setzen. Optional `SUMUP_DEMO_SCOPES` setzen. Ohne Händlercode bleibt die Demo-Integration inaktiv. Der Code muss zum [Sandbox-Händler](https://developer.sumup.com/terminal-payments/testing/) gehören. In der Demo werden Tokens und Kopplungen der Review-Instanz nicht kopiert. Nach dem nächtlichen Datenbank-Reset erneut verbinden.
- [ ] Im Basar Kartenzahlung aktivieren, speichern, als Veranstalter verbinden und den Solo koppeln. Mit Sandbox und Virtual Solo Erfolg, Abbruch, unklaren Status und getrennte Bar- und Kartensummen prüfen. Direkte Solo-Zahlungen brauchen Internet.

## Nach dem Deploy

- [ ] Auf der Hauptdomain deutsche und englische Seiten, Veranstaltungsübersicht, Kontaktformular und beide Startbuttons testen. Auf der App-Domain Anmeldung, Übersicht, Einladungen, Passwort-Reset, Mail-Links, alte gedruckte QR-Codes und Uploads testen.
- [ ] Beide Sitemaps und Canonicals prüfen. Öffentliche Basare und Artikel gehören zur App-Domain. Plausible und die Domain-Property in der Search Console prüfen.
- [ ] Auf Android und iPhone aus dem Browser installieren. Über das Symbol starten, anmelden, Basar laden und auf „Offline bereit“ warten. Im Flugmodus neu öffnen, scannen, Annahme und Barverkauf testen. Online auf jedem Gerät die Kasse öffnen und prüfen, dass genau einmal gebucht wurde. Konflikte vor der Abrechnung klären.
- [ ] Vor einem Rollback alle Offline-Buchungen abgleichen. Vorherigen Image-Tag und Compose-Stand samt OAuth-Adressen wiederherstellen. Das ältere Backend startet nicht mit den neuen Migrationen, der Rückweg auf v2.6.0 braucht deshalb den Dump von vor dem Deploy. Neue Buchungen vor dem Restore sichern.
