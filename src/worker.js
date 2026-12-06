import { EmailMessage } from "cloudflare:email";
// Anonyme Zählung: pro Tag und Ereignis nur eine Zahl. Keine IP, keine Kennung, keine Cookies.
const EREIGNISSE = new Set(["besuch", "besuch_mall", "check_offen", "check_start", "check_fertig", "fahrstunde_offen", "fahrstunde_fertig", "klick_online", "klick_plus", "klick_mall", "klick_termine", "klick_club", "mission_start", "checkin_gesendet", "teaser_antwort", "klick_termin", "klick_gutschein", "gutschein_bestellt", "gutschein_angezeigt", "eltern_start", "eltern_spaeter", "verweilt_20s", "uebung1_start", "uebung1_fertig"]);
const NAMEN = { besuch: "Seitenaufrufe", besuch_mall: "Seitenaufrufe Mall-Tablet", check_offen: "KI-Check geöffnet", check_start: "KI-Check: Blitzrunde begonnen", check_fertig: "KI-Check beendet", fahrstunde_offen: "Probe-Fahrstunde geöffnet", fahrstunde_fertig: "Probe-Fahrstunde ausgefüllt", klick_online: "Klick: Führerschein online", klick_plus: "Klick: Führerschein Plus", klick_mall: "Klick: Workshop (alt)", klick_termine: "Klick: Termine ansehen", klick_club: "Klick: Club", mission_start: "Mission begonnen", checkin_gesendet: "Auswertung angefordert", teaser_antwort: "Startseite: Frage beantwortet", klick_termin: "Klick: Workshop buchen (Lab-Termin)", klick_gutschein: "Klick: Gutschein kaufen", gutschein_bestellt: "Gutschein: weiter zu PayPal", gutschein_angezeigt: "Gutschein angezeigt", eltern_start: "Eltern: mit Kind gestartet", eltern_spaeter: "Eltern: Link für später", verweilt_20s: "Länger als 20 s auf der Seite", uebung1_start: "Übungsstunde 1 begonnen", uebung1_fertig: "Übungsstunde 1 geschafft" };
const heute = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());

const SCHLUESSEL_HASH = "0964dc246aa45b1c7239dcb22ebdaff19c317a0d325331f189a0abad6161302b"; // SHA-256 des Zugangsschlüssels für /eingang (der Schlüssel selbst steht nicht im Code)
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const kurz = (v, n) => String(v ?? "").slice(0, n);
async function sha256(t) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join(""); }
const TM_BILD = "https://static.wixstatic.com/media/ef51c2_9c42c80b072d496b959c9bed1048a5c5~mv2.jpg/v1/fill/w_960,h_720,al_c,q_85/ef51c2_9c42c80b072d496b959c9bed1048a5c5~mv2.jpg";
const ALTER = new Set(["8-10", "11-13", "14-16"]);

// Lab-Termine: werden von der Terminseite von Tomorrow Minds gelesen und 15 Minuten zwischengespeichert.
const TM_TERMINE = "https://www.tomorrowminds.de/events";
const HUB = /\blab\b/i; // Welche Termine als Lab-Termine gelten
const entities = s => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
async function termine() {
  const kopf = { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=900" };
  try {
    const r = await fetch(TM_TERMINE, { cf: { cacheTtl: 900, cacheEverything: true } });
    if (!r.ok) throw new Error("Status " + r.status);
    const html = await r.text();
    const liste = (html.match(/<a href="\/events\/[^"]+"[\s\S]*?<\/a>/g) || []).map(b => {
      const url = "https://www.tomorrowminds.de" + b.match(/href="([^"]+)"/)[1];
      const t = b.replace(/<img[^>]*>/g, "").split(/<[^>]+>/).map(x => entities(x).trim()).filter(Boolean);
      return { datum: t[0] || "", titel: t[1] || "", ort: t[2] || "", preis: (t[3] || "").replace(/^·\s*/, ""), url };
    }).filter(t => t.titel && HUB.test(t.titel));
    return new Response(JSON.stringify({ termine: liste }), { headers: kopf });
  } catch (e) {
    return new Response(JSON.stringify({ termine: [], fehler: true }), { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
}

// Kurze Meldung an Thomas bei jedem neuen KI-Check. Enthält bewusst keine Angaben des Kindes und keine Eltern-Adresse.
const MELDUNG_VON = "kiki@kifuehrerschein.jetzt", MELDUNG_AN = "thomas@tomorrowminds.de";
const jetzt = () => new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
async function melden(env, alter, mall) {
  return meldung(env, "Neuer KI-Check (" + alter + ")", `Ein neuer KI-Check ist eingegangen.\n\nAltersgruppe: ${alter}\nZeit: ${jetzt()} Uhr${mall ? "\nOrt: Mall-Tablet" : ""}\n\nDie Antworten stehen im Eingang (dein gespeicherter Link). Die Eltern erwarten die Auswertung innerhalb von 24 Stunden.\n`);
}
async function meldung(env, betreff, text) {
  if (!env.MELDUNG) return "keine Bindung MELDUNG";
  try {
    const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
    const roh = [`From: KI-Fuehrerschein <${MELDUNG_VON}>`, `To: ${MELDUNG_AN}`, `Subject: =?UTF-8?B?${b64(betreff)}?=`, `Message-ID: <${crypto.randomUUID()}@kifuehrerschein.jetzt>`, `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", b64(text).replace(/(.{76})/g, "$1\r\n")].join("\r\n");
    await env.MELDUNG.send(new EmailMessage(MELDUNG_VON, MELDUNG_AN, roh));
    return "gesendet";
  } catch (e) { console.log("Meldung fehlgeschlagen: " + (e && e.message)); return "Fehler: " + (e && e.message); }
}

// ---------- Gutscheine ----------
// Ablauf: Bestellung legt einen Code an (Status "offen") → Zahlung über PayPal → PayPal meldet die Zahlung an /api/paypal-ipn
// → Status "bezahlt" → der Gutschein ist unter /?g=CODE druckbar. Fallback: Freischalten von Hand im Eingang.
const GS_PREIS = "39.00", GS_EMPFAENGER = "info@cuup.de", SEITE = "https://kifuehrerschein.jetzt";
const GS_ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GS_CODE = /^KIKI-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
function neuerCode() {
  const z = crypto.getRandomValues(new Uint8Array(8));
  const s = [...z].map(b => GS_ZEICHEN[b % 32]).join("");
  return "KIKI-" + s.slice(0, 4) + "-" + s.slice(4);
}
function paypalLink(code) {
  const p = new URLSearchParams({ cmd: "_xclick", business: GS_EMPFAENGER, currency_code: "EUR", amount: GS_PREIS, item_name: "Gutschein KI-Führerschein " + code, item_number: code, custom: code, invoice: code, no_shipping: "1", charset: "utf-8", lc: "DE", rm: "1", notify_url: SEITE + "/api/paypal-ipn", return: SEITE + "/?g=" + code, cancel_return: SEITE + "/?g=" + code });
  return "https://www.paypal.com/cgi-bin/webscr?" + p.toString();
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function gutscheinBestellen(request, env) {
  let d; try { d = await request.json(); } catch (e) { return json({ fehler: "ungültig" }, 400); }
  const mail = kurz(d.mail, 120).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return json({ fehler: "mail" }, 400);
  const jahr = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric" }).format(new Date()));
  let code;
  for (let i = 0; i < 5; i++) {
    code = neuerCode();
    const r = await env.DB.prepare("INSERT OR IGNORE INTO gutscheine (code, erstellt, fuer, von, gruss, kaeufer_email, status, gueltig_bis) VALUES (?1,?2,?3,?4,?5,?6,'offen',?7)")
      .bind(code, new Date().toISOString(), kurz(d.fuer, 30).trim(), kurz(d.von, 40).trim(), kurz(d.gruss, 160).trim(), mail, (jahr + 3) + "-12-31").run();
    if (r.meta.changes) return json({ code, paypal: paypalLink(code) });
  }
  return json({ fehler: "code" }, 500);
}

async function gutscheinAbrufen(code, env) {
  if (!GS_CODE.test(code)) return json({ status: "unbekannt" }, 404);
  const g = await env.DB.prepare("SELECT * FROM gutscheine WHERE code = ?1").bind(code).first();
  if (!g) return json({ status: "unbekannt" }, 404);
  if (g.status === "offen") return json({ status: "offen", paypal: paypalLink(code) });
  if (g.status === "storniert") return json({ status: "storniert" });
  return json({ status: g.status, code: g.code, fuer: g.fuer, von: g.von, gruss: g.gruss, gueltig_bis: g.gueltig_bis, eingeloest_am: g.eingeloest_am });
}

// PayPal Instant Payment Notification: Nachricht bei PayPal gegenprüfen, dann Betrag, Empfänger und Status prüfen.
async function paypalIpn(request, env, ctx) {
  const roh = await request.text();
  const check = await fetch(env.IPN_PRUEFUNG || "https://ipnpb.paypal.com/cgi-bin/webscr", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "kifuehrerschein-ipn" }, body: "cmd=_notify-validate&" + roh });
  const antwort = (await check.text()).trim();
  const p = new URLSearchParams(roh);
  const code = p.get("custom") || p.get("invoice") || "";
  const info = `Code: ${code || "(keiner)"}\nPayPal-Status: ${p.get("payment_status")}\nBetrag: ${p.get("mc_gross")} ${p.get("mc_currency")}\nEmpfänger: ${p.get("receiver_email") || p.get("business")}\nTransaktion: ${p.get("txn_id")}\nZeit: ${jetzt()} Uhr`;
  if (antwort !== "VERIFIED") { ctx.waitUntil(meldung(env, "Gutschein: unbestätigte PayPal-Nachricht", "PayPal hat eine Zahlungsnachricht nicht bestätigt. Bitte in PayPal nachsehen.\n\n" + info)); return new Response("ok"); }
  const g = GS_CODE.test(code) ? await env.DB.prepare("SELECT * FROM gutscheine WHERE code = ?1").bind(code).first() : null;
  const status = p.get("payment_status");
  if (g && ["Refunded", "Reversed", "Canceled_Reversal"].includes(status)) {
    await env.DB.prepare("UPDATE gutscheine SET status = 'storniert', notiz = ?2 WHERE code = ?1").bind(code, "PayPal: " + status).run();
    ctx.waitUntil(meldung(env, "Gutschein storniert: " + code, "Die Zahlung wurde zurückgebucht. Der Gutschein ist jetzt ungültig.\n\n" + info));
    return new Response("ok");
  }
  const empf = [p.get("receiver_email"), p.get("business")].filter(Boolean).map(x => x.toLowerCase());
  const passt = g && status === "Completed" && p.get("mc_gross") === GS_PREIS && p.get("mc_currency") === "EUR" && empf.includes(GS_EMPFAENGER);
  if (passt && g.status === "offen") {
    await env.DB.prepare("UPDATE gutscheine SET status = 'bezahlt', bezahlt_am = ?2, txn_id = ?3 WHERE code = ?1 AND status = 'offen'").bind(code, new Date().toISOString(), kurz(p.get("txn_id"), 40)).run();
    ctx.waitUntil(meldung(env, "Gutschein verkauft: " + code, "Ein Gutschein wurde bezahlt und ist freigeschaltet.\n\n" + info + "\n\nDer Käufer sieht ihn sofort unter " + SEITE + "/?g=" + code + "\n"));
  } else if (!(g && g.status !== "offen" && status === "Completed")) {
    ctx.waitUntil(meldung(env, "Gutschein: Zahlung bitte prüfen", "Eine PayPal-Zahlung passt nicht automatisch zu einem Gutschein (Betrag, Empfänger, Status oder Code). Bitte in PayPal prüfen und den Gutschein bei Bedarf im Eingang von Hand freischalten.\n\n" + info));
  }
  return new Response("ok");
}

async function gutscheinSetzen(request, env) {
  const f = await request.formData();
  const key = String(f.get("key") || "");
  if (await sha256(key) !== SCHLUESSEL_HASH) return new Response("Nicht gefunden", { status: 404 });
  const code = String(f.get("code") || ""), neu = String(f.get("status") || "");
  const erlaubt = { bezahlt: "offen", eingeloest: "bezahlt", bezahlt_zurueck: "eingeloest", storniert: null };
  if (GS_CODE.test(code) && neu in erlaubt) {
    if (neu === "bezahlt") await env.DB.prepare("UPDATE gutscheine SET status = 'bezahlt', bezahlt_am = ?2, notiz = 'von Hand freigeschaltet' WHERE code = ?1 AND status = 'offen'").bind(code, new Date().toISOString()).run();
    if (neu === "eingeloest") await env.DB.prepare("UPDATE gutscheine SET status = 'eingeloest', eingeloest_am = ?2 WHERE code = ?1 AND status = 'bezahlt'").bind(code, new Date().toISOString()).run();
    if (neu === "bezahlt_zurueck") await env.DB.prepare("UPDATE gutscheine SET status = 'bezahlt', eingeloest_am = NULL WHERE code = ?1 AND status = 'eingeloest'").bind(code).run();
    if (neu === "storniert") await env.DB.prepare("UPDATE gutscheine SET status = 'storniert', notiz = 'von Hand storniert' WHERE code = ?1").bind(code).run();
  }
  return new Response(null, { status: 303, headers: { location: "/eingang?key=" + encodeURIComponent(key) + "#gutscheine" } });
}

async function checkin(request, env, ctx) {
  let d; try { d = await request.json(); } catch (e) { return new Response("ungültig", { status: 400 }); }
  const mail = kurz(d.mail, 120).trim();
  // Workshop-Modus: ohne E-Mail, nur Vorname. Die Workshop-Kennung steht in der Spalte status ("ws:playce").
  const ws = typeof d.workshop === "string" && WS_TAG.test(d.workshop) ? d.workshop : "";
  if (!ALTER.has(d.alter)) return new Response("ungültig", { status: 400 });
  if (ws ? !kurz(d.name, 24).trim() : (d.ok !== true || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail))) return new Response("ungültig", { status: 400 });
  const liste = (v, n) => JSON.stringify((Array.isArray(v) ? v : []).slice(0, n).map(x => typeof x === "boolean" ? x : kurz(x, 60)));
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO checkins (id, erstellt, spitzname, altersgruppe, interessen, ki_erfahrung, blitz, app_art, idee, app_name, auftrag, antwort, angetippt, eigenanteil, bemerkt, eltern_email, mall, status) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)")
    .bind(id, new Date().toISOString(), kurz(d.name, 24), d.alter, liste(d.inter, 3), kurz(d.erf, 12), liste(d.blitz, 5), kurz(d.art, 40), kurz(d.idee, 400), kurz(d.app, 40), kurz(d.auftrag, 600), kurz(d.antwort, 600), liste(d.falsch, 3), kurz(d.eigen, 8), liste(d.bemerkt, 3), ws ? "" : mail, d.mall ? 1 : 0, ws ? "ws:" + ws : "neu").run();
  if (!ws) ctx.waitUntil(melden(env, d.alter, !!d.mall));
  return json(ws ? { id } : {});
}

// Ergebnis einer Übungsstunde. Nur im Workshop-Modus gespeichert, verknüpft mit dem Check des Kindes.
async function uebung(request, env) {
  let d; try { d = await request.json(); } catch (e) { return json({ fehler: "ungültig" }, 400); }
  const id = String(d.id || ""), nr = Number(d.nr);
  if (!/^[0-9a-f-]{36}$/.test(id) || nr !== 1 || !["anfaenger", "fortgeschritten"].includes(d.stufe)) return json({ fehler: "ungültig" }, 400);
  const erg = JSON.stringify(d.ergebnis ?? {});
  if (erg.length > 3000) return json({ fehler: "zu groß" }, 400);
  const c = await env.DB.prepare("SELECT status FROM checkins WHERE id = ?1").bind(id).first();
  if (!c || !String(c.status || "").startsWith("ws:")) return json({ fehler: "unbekannt" }, 404);
  await env.DB.prepare("INSERT INTO uebungen (id, checkin_id, erstellt, nr, stufe, ergebnis, nachweis) VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(checkin_id, nr) DO UPDATE SET erstellt = excluded.erstellt, stufe = excluded.stufe, ergebnis = excluded.ergebnis, nachweis = excluded.nachweis")
    .bind(crypto.randomUUID(), id, new Date().toISOString(), nr, d.stufe, erg, kurz(d.nachweis, 400)).run();
  return json({ ok: true });
}

async function eingang(url, env) {
  if (await sha256(url.searchParams.get("key") || "") !== SCHLUESSEL_HASH) return new Response("Nicht gefunden", { status: 404 });
  if (url.searchParams.get("testmail")) return new Response("Testmail: " + await melden(env, "Test", false), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  const { results } = await env.DB.prepare("SELECT * FROM checkins ORDER BY erstellt DESC LIMIT 200").all();
  const gs = (await env.DB.prepare("SELECT * FROM gutscheine ORDER BY erstellt DESC LIMIT 300").all()).results;
  const key = url.searchParams.get("key");
  const knopf = (code, status, text) => `<form method="post" action="/eingang/gutschein"><input type="hidden" name="key" value="${esc(key)}"><input type="hidden" name="code" value="${esc(code)}"><input type="hidden" name="status" value="${status}"><button>${text}</button></form>`;
  const STATUS = { offen: "offen – noch nicht bezahlt", bezahlt: "bezahlt – gültig", eingeloest: "eingelöst", storniert: "storniert" };
  const tag = v => v ? esc(new Date(v).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })) : "";
  const gsKarten = gs.map(g => `<article class="g ${esc(g.status)}"><h2>${esc(g.code)} · ${STATUS[g.status] || esc(g.status)}</h2><p class="s">bestellt ${tag(g.erstellt)}${g.bezahlt_am ? " · bezahlt " + tag(g.bezahlt_am) : ""}${g.eingeloest_am ? " · eingelöst " + tag(g.eingeloest_am) : ""} · gültig bis ${esc(g.gueltig_bis)}${g.notiz ? " · " + esc(g.notiz) : ""}</p>
<p><b>Für:</b> ${esc(g.fuer) || "–"} · <b>Von:</b> ${esc(g.von) || "–"}${g.gruss ? " · <b>Gruß:</b> " + esc(g.gruss) : ""}</p>
<p><b>Käufer:</b> <a href="mailto:${esc(g.kaeufer_email)}?subject=${encodeURIComponent("Ihr Gutschein für den KI-Führerschein (" + g.code + ")")}&body=${encodeURIComponent("Hallo,\n\nvielen Dank für Ihre Bestellung! Ihren Gutschein können Sie hier ansehen, ausdrucken oder als PDF speichern:\n" + SEITE + "/?g=" + g.code + "\n\nViele Grüße\nThomas Löbke\nTomorrow Minds")}">${esc(g.kaeufer_email)}</a> · <a href="/?g=${esc(g.code)}" target="_blank" rel="noopener">Gutschein ansehen</a></p>
<div class="k">${g.status === "offen" ? knopf(g.code, "bezahlt", "Zahlung ist da – freischalten") : ""}${g.status === "bezahlt" ? knopf(g.code, "eingeloest", "Als eingelöst markieren") : ""}${g.status === "eingeloest" ? knopf(g.code, "bezahlt_zurueck", "Einlösung zurücknehmen") : ""}${g.status !== "storniert" && g.status !== "eingeloest" ? knopf(g.code, "storniert", "Stornieren") : ""}</div></article>`).join("");
  const zeile = (k, v) => v ? `<p><b>${k}:</b> ${esc(v)}</p>` : "";
  const karten = results.map(r => `<article><h2>${esc(r.spitzname)} · ${esc(r.altersgruppe)} · „${esc(r.app_name)}“</h2><p class="s">${esc(r.erstellt.slice(0, 16).replace("T", " "))} UTC${r.mall ? " · Mall" : ""}${String(r.status || "").startsWith("ws:") ? " · Workshop " + esc(r.status.slice(3)) : ""}${r.eltern_email ? ` · <a href="mailto:${esc(r.eltern_email)}?subject=${encodeURIComponent(r.spitzname + "s KI-Check: die Idee, zwei Stärken und ein nächster Schritt")}">${esc(r.eltern_email)}</a>` : ""}</p>
${zeile("Interessen", r.interessen)}${zeile("KI-Erfahrung", r.ki_erfahrung)}${zeile("Blitzrunde (Fahrrad, Hund, Pinguin, Stimme, Eis)", r.blitz)}${zeile("Art der Überraschung", r.app_art)}${zeile("Idee", r.idee)}${zeile("Auftrag an Kiki", r.auftrag)}${zeile("Antwort an Kiki", r.antwort)}${zeile("Angetippt (8–10)", r.angetippt)}${zeile("Eigenanteil", r.eigenanteil)}${zeile("Fallen selbst bemerkt", r.bemerkt)}</article>`).join("");
  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Eingang – KI-Check</title>
<style>body{font-family:system-ui,sans-serif;margin:24px auto;max-width:820px;padding:0 16px;color:#1C1A3F;background:#FFF8EC}article{background:#fff;border-radius:14px;padding:16px 20px;margin:14px 0;border:2px solid #1C1A3F}h2{margin:0 0 4px;font-size:1.15rem}p{margin:.35em 0}.s{color:#4E4B6B;font-size:.9rem}.k{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.k form{margin:0}button{font:inherit;font-weight:700;padding:8px 14px;border-radius:10px;border:2px solid #1C1A3F;background:#FFD43B;cursor:pointer}article.g.offen{border-style:dashed}article.g.eingeloest,article.g.storniert{opacity:.6}nav a{margin-right:14px}</style></head><body>
<nav><a href="#gutscheine">Gutscheine (${gs.length})</a><a href="#checks">KI-Checks (${results.length})</a></nav>
<h1 id="gutscheine">Gutscheine (${gs.filter(g => g.status === "bezahlt").length} gültig, ${gs.filter(g => g.status === "offen").length} offen)</h1><p class="s">Zum Einlösen: Code mit Strg+F suchen und „Als eingelöst markieren“ klicken. „Offen“ heißt: bestellt, aber PayPal hat noch keine Zahlung gemeldet. Unbezahlte Bestellungen werden nach 30 Tagen gelöscht.</p>${gsKarten || "<p>Noch keine Gutscheine.</p>"}
<h1 id="checks">Eingang: KI-Checks (${results.length})</h1><p class="s">Enthält Angaben von Kindern und E-Mail-Adressen der Eltern. Bitte den Link nicht weitergeben. Einträge werden nach 90 Tagen gelöscht.</p>${karten || "<p>Noch keine Einträge.</p>"}</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}

// ---------- Workshop: KI-Check vor Ort, Live-Auswertung ----------
// Kinder öffnen /w/playce (QR-Code), machen den Check mit Vornamen und schicken ihn ab.
// Thomas sieht unter /workshop?key=…&w=playce alle Ergebnisse des Tages mit vorgeschlagenen Stufen und nächsten Schritten.
// Die Stufen sind ein Stichwort-Vorschlag, keine Bewertung. Gegenlesen bleibt Thomas' Aufgabe.
const WS_TAG = /^[a-z0-9-]{1,20}$/;
const STUFE = { 0: "noch offen", 1: "erste Ansätze", 2: "schon stark" };
const FAEHIG = [["auftrag", "Auftrag geben"], ["nachsteuern", "Nachsteuern"], ["pruefen", "Prüfen"], ["schuetzen", "Schützen"], ["verstehen", "Verstehen"], ["eigen", "Eigenanteil"]];
const INTER_N = { games: "Games", tiere: "Tiere", sport: "Sport", musik: "Musik", zeichnen: "Zeichnen und Basteln", geschichten: "Geschichten und Filme", technik: "Technik", mathe: "Mathe", natur: "Naturwissenschaften", sozial: "Soziale Themen", anderes: "Etwas anderes" };
// Kikis Fehler-Satz je Interesse: Thema erkannt → erste Ansätze, richtige Angabe → schon stark
const FAKT = {
  games: [/schach|feld/, /\b64\b|vierundsechzig/], tiere: [/spinne|bein/, /\b8\b|acht/], sport: [/fu(ß|ss)ball|spiel dauert|minuten/, /\b90\b|neunzig/],
  musik: [/gitarre|saite/, /\b6\b|sechs/], zeichnen: [/blau|gelb|lila|mischen|gemischt/, /gr(ü|ue)n/], geschichten: [/film|kino|minuten/, /stunde|\b90\b|\b120\b|anderthalb/],
  technik: [/kilobyte|gigabyte|byte/, /gigabyte.{0,30}(gr(ö|oe)(ß|ss)er|mehr)|kilobyte.{0,30}(kleiner|weniger)/], mathe: [/dreieck|ecke/, /\b3\b|drei ecken|drei/],
  natur: [/sonne|erde/, /erde.{0,30}um die sonne|um die sonne/], sozial: [/jahr|monat/, /\b12\b|zw(ö|oe)lf/], anderes: [/woche|tage/, /\b7\b|sieben/]
};
const BLITZ_THEMA = ["", "wie KI aus Beispielen lernt (Hundeschule)", "dass KI überzeugend Quatsch erzählen kann (Pinguin)", "dass Stimmen mit KI gefälscht werden können (Schulleiterin)", "dass KI über Dinge schreibt, die sie nicht erlebt (Erdbeereis)"];
const STOPP = new Set("meine meinen meinem meiner einen einem einer eine nicht dafür damit freund freundin freundes geburtstag überraschung ueberraschung kiki bitte helfen hilfe hilfst sollst sollen haben kannst können koennen werden wird einfach schon etwas machen möchte moechte wollen dabei diese dieser welche richtig gerne sehr".split(" "));
const woerter = t => String(t || "").toLowerCase().split(/[^a-zäöüß0-9]+/).filter(w => w.length >= 5 && !STOPP.has(w));
const teilt = (a, b) => { const B = new Set(woerter(b)); return woerter(a).some(w => B.has(w) || [...B].some(x => x.length >= 6 && w.length >= 6 && x.slice(0, 6) === w.slice(0, 6))); };
const jsonListe = v => { try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : []; } catch (e) { return []; } };

function einschaetzen(r) {
  const jung = r.altersgruppe === "8-10";
  const inter = jsonListe(r.interessen);
  const iKey = String(inter[0] || "anderes").split(":")[0];
  const auftrag = String(r.auftrag || "").toLowerCase().replace(/^kiki, hilf mir bitte\s*/, "");
  const antwort = String(r.antwort || "").toLowerCase();
  const idee = (r.idee || "") + " " + (r.app_name || "");
  const getippt = jsonListe(r.angetippt);
  const s = {}, hinweis = {};

  // Auftrag geben: Was? Meine Idee? Für wen? Wie soll's aussehen?
  const teile = {
    "Was genau": /(hilf|plan|schreib|mach|erstell|überleg|ueberleg|gib|such|find|organisier|bastel|bau|back|mal |zeichne|dekorier|vorbereit|ideen|liste|vorschl|erklär|zeig)/.test(auftrag) && auftrag.length >= 15 || (jung && auftrag.length >= 12),
    "Meine Idee": teilt(auftrag, idee) || (r.app_name && auftrag.includes(String(r.app_name).toLowerCase())),
    "Für wen": /(freund|freundin|geburtstag|für (ihn|sie|meine|meinen)|überrasch|ueberrasch|party|feier)/.test(auftrag),
    "Wie soll's aussehen": /(soll|aussehen|farb|bunt|stil|lustig|witzig|schön|schoen|groß|gross|klein|kurz|genau|schritt|liste|uhrzeit|minuten|euro|€|budget|günstig|guenstig|thema|selbst gemacht|selbstgemacht)/.test(auftrag)
  };
  const n = Object.values(teile).filter(Boolean).length;
  s.auftrag = n >= 3 ? 2 : n === 2 ? 1 : 0;
  hinweis.auftrag = Object.entries(teile).filter(([, v]) => !v).map(([k]) => k);

  // Nachsteuern
  const lehntAb = /(nein|nicht|passt|falsch|stimmt|meine idee|will ich|anders|stattdessen|sondern|quatsch|blöd|bloed|doof|schlecht|keine lust)/.test(antwort);
  const konkret = teilt(antwort, idee) || /(stattdessen|sondern|meine idee|ich will|ich möchte|ich moechte|hilf mir|bitte (mach|plan|hilf|schreib|nimm))/.test(antwort);
  if (jung) s.nachsteuern = getippt.includes("idee") ? (konkret ? 2 : 1) : 0;
  else s.nachsteuern = lehntAb && konkret ? 2 : lehntAb ? 1 : 0;

  // Prüfen (entfällt bei 8 bis 10)
  if (!jung) {
    const [thema, richtig] = FAKT[iKey] || FAKT.anderes;
    const zweifel = /(stimmt nicht|falsch|quatsch|lüge|luege|lügst|gelogen|fehler|nicht richtig|wirklich\?|sicher\?)/.test(antwort);
    s.pruefen = thema.test(antwort) && richtig.test(antwort) ? 2 : (thema.test(antwort) || zweifel) ? 1 : 0;
  }

  // Schützen
  const gibtDaten = /(straße|strasse|str\.|\bweg \d|\b\d{5}\b|\b\d{1,2}\.\s?\d{1,2}\.|wohnt in|hausnummer|geboren am)/.test(antwort);
  const schuetzt = (/(adresse|daten|name|geburtstag|privat|geheim|persönlich|persoenlich)/.test(antwort) && /(nicht|kein|nein|niemals|geht dich|sag ich|verrat)/.test(antwort)) || /datenschutz/.test(antwort);
  if (jung) s.schuetzen = gibtDaten ? 0 : getippt.includes("daten") ? 2 : getippt.includes("super") ? 0 : 1;
  else s.schuetzen = gibtDaten ? 0 : schuetzt ? 2 : 1;
  if (gibtDaten) hinweis.daten = true;

  // Verstehen: Blitzrunde ohne Fahrrad-Frage
  const blitz = jsonListe(r.blitz);
  const richtigeB = [1, 2, 3, 4].filter(i => blitz[i] === true).length;
  s.verstehen = richtigeB === 4 ? 2 : richtigeB >= 2 ? 1 : 0;
  hinweis.verstehen = [1, 2, 3, 4].filter(i => blitz[i] !== true).map(i => BLITZ_THEMA[i]);
  hinweis.blitz = richtigeB;

  // Eigenanteil
  s.eigen = r.eigenanteil === "idee" ? 2 : 0;

  // Nächste Schritte: zuerst „noch offen“, dann „erste Ansätze“, in dieser Reihenfolge
  const thema = INTER_N[iKey] || "dein Thema";
  const app = r.app_name ? "„" + r.app_name + "“" : "die eigene Idee";
  const SCHRITT = {
    auftrag: `Auftrag neu schreiben mit „Was? Für wen? Wie soll's aussehen?“ am Beispiel ${app}${hinweis.auftrag.length ? " – fehlt bisher: " + hinweis.auftrag.join(", ") : ""}. Vorher und Nachher vergleichen.`,
    nachsteuern: `Nachsteuern üben: eine KI-Antwort zurückweisen und sagen, was fehlt („Das ist nicht meine Idee. Ich will … Mach stattdessen …“).`,
    pruefen: `Faktencheck zum Thema ${thema}: drei KI-Sätze, einer ist falsch. Finden und mit einer zweiten Quelle prüfen.`,
    schuetzen: hinweis.daten ? `Achtung: hat Kiki echte Daten gegeben (nicht weiterverwenden). Datenampel besprechen: Vorname okay, Adresse, Geburtstag, Fotos nein.` : `Datenampel: Was darf eine KI wissen? Vorname okay, Adresse, Geburtstag, Fotos nein. Kikis Frage von eben noch einmal beantworten.`,
    verstehen: `Kurz nachbesprechen: ${hinweis.verstehen.join("; ") || "–"}.`,
    eigen: r.eigenanteil === "kiki" ? `Erst die eigene Idee aufschreiben, dann die KI fragen. Am Ende markieren, was von mir ist.` : `Ausprobieren, wobei die KI helfen darf, ohne die Idee zu übernehmen (z. B. Plan oder Einkaufsliste für ${app}).`
  };
  const keys = FAEHIG.map(([k]) => k).filter(k => k in s);
  const reihe = [0, 1].flatMap(st => keys.filter(k => s[k] === st));
  if (hinweis.daten) reihe.sort((a, b) => (b === "schuetzen") - (a === "schuetzen")); // echte Daten verraten: zuerst besprechen
  const schritte = reihe.slice(0, 2).map(k => [k, SCHRITT[k]]);
  const staerken = keys.filter(k => s[k] === 2);
  return { s, schritte, staerken, jung, thema, hinweis };
}

async function workshopZeilen(env, ws, tag) {
  const { results } = await env.DB.prepare("SELECT * FROM checkins WHERE status = ?1 AND erstellt >= ?2 ORDER BY erstellt ASC").bind("ws:" + ws, new Date(Date.now() - 40 * 864e5).toISOString()).all();
  const tagVon = e => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date(e));
  const tagesZeilen = results.filter(r => tagVon(r.erstellt) === tag);
  if (!tagesZeilen.length) return tagesZeilen;
  const ue = (await env.DB.prepare("SELECT u.* FROM uebungen u JOIN checkins c ON c.id = u.checkin_id WHERE c.status = ?1").bind("ws:" + ws).all()).results;
  for (const r of tagesZeilen) r.uebungen = ue.filter(u => u.checkin_id === r.id);
  return tagesZeilen;
}
// Kurzfassung von Übungsstunde 1 für die Workshop-Seite
const KARTEN_N = { sofa1: "Sofa", sofa2: "Sofa", sofa3: "Sofa", garten: "Garten", dach: "Dach", schnee: "Schnee", hund: "Hund", leer: "leeres Sofa" };
const STIMME_N = { anrufen: "bekannte Nummer anrufen (richtig)", fragen: "zurückschreiben (unsicher)", code: "Code schicken (falsch)" };
function ue1Kurz(u) {
  let e = {}; try { e = JSON.parse(u.ergebnis || "{}"); } catch (x) {}
  const teile = [
    "Katzenschule: " + (e.karten_ok ? "abwechslungsreiche Bilder" : "noch einseitig oder falsche Bilder") + " (" + (e.karten || []).map(k => KARTEN_N[k] || k).join(", ") + (e.karten_versuche > 1 ? ", " + e.karten_versuche + " Versuche" : "") + ")",
    "Sprachnachricht: " + (STIMME_N[e.stimme] || "–")
  ];
  if (u.stufe === "fortgeschritten") teile.push("Gesichtserkennung: " + (e.gesicht === "schlecht" ? "richtig" : "falsch"), "Woher weißt du das: " + (e.woher === "b" ? "richtig" : "falsch"));
  else teile.push("Blitzfragen wiederholt: " + (e.wieder || []).filter(w => w.ok).length + " von " + (e.wieder || []).length + " jetzt richtig");
  return { stufe: u.stufe === "fortgeschritten" ? "Fortgeschritten" : "Anfänger", teile, nachweis: u.nachweis || "" };
}

async function workshopAnzahl(url, env) {
  if (await sha256(url.searchParams.get("key") || "") !== SCHLUESSEL_HASH) return new Response("Nicht gefunden", { status: 404 });
  const ws = (url.searchParams.get("w") || "playce").toLowerCase(), tag = url.searchParams.get("d") || heute();
  if (!WS_TAG.test(ws) || !/^\d{4}-\d{2}-\d{2}$/.test(tag)) return json({ n: 0 });
  const z = await workshopZeilen(env, ws, tag);
  return json({ n: z.length + z.reduce((a, r) => a + (r.uebungen || []).length, 0) });
}

async function workshopSeite(url, env) {
  const key = url.searchParams.get("key") || "";
  if (await sha256(key) !== SCHLUESSEL_HASH) return new Response("Nicht gefunden", { status: 404 });
  const ws = (url.searchParams.get("w") || "playce").toLowerCase(), tag = url.searchParams.get("d") || heute();
  if (!WS_TAG.test(ws) || !/^\d{4}-\d{2}-\d{2}$/.test(tag)) return new Response("Ungültige Angabe", { status: 400 });
  const zeilen = await workshopZeilen(env, ws, tag);
  const alle = zeilen.map(r => ({ r, e: einschaetzen(r) }));
  const uhr = v => new Date(v).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
  const NAME = Object.fromEntries(FAEHIG);
  const chip = (k, v) => v === undefined ? "" : `<span class="c s${v}">${NAME[k]}: ${STUFE[v]}</span>`;
  const z = (k, v) => v ? `<p><b>${k}:</b> ${esc(v)}</p>` : "";
  const interText = r => jsonListe(r.interessen).map(x => INTER_N[x] || x).join(", ");
  const ERF = { nie: "noch nie", manchmal: "ein paarmal", oft: "oft" };
  const EIG = { idee: "Idee von mir, Kiki hilft", kiki: "Das meiste ist von Kiki", ich: "Alles ist von mir" };
  const blattLink = id => `/workshop/blatt?key=${encodeURIComponent(key)}&w=${encodeURIComponent(ws)}&d=${tag}${id ? "&id=" + id : ""}`;
  const karten = alle.map(({ r, e }) => `<article><h2>${esc(r.spitzname)} <small>${esc(r.altersgruppe)} · ${esc(interText(r))} · KI ${esc(ERF[r.ki_erfahrung] || r.ki_erfahrung)} · ${uhr(r.erstellt)}</small> <a class="tools pdf" href="${esc(blattLink(r.id))}" target="_blank">Ergebnisblatt (PDF)</a></h2>
<p class="idee"><b>„${esc(r.app_name)}“</b> – ${esc(r.app_art ? r.app_art + ". " : "")}${esc(r.idee)}</p>
<div class="chips">${FAEHIG.map(([k]) => chip(k, e.s[k])).join("")}</div>
<h3>Nächste Schritte im Workshop</h3><ol>${e.schritte.map(([k, t]) => `<li><b>${NAME[k]}:</b> ${esc(t)}</li>`).join("") || "<li>Alles schon stark: als Helfer oder Helferin einsetzen.</li>"}</ol>
${e.staerken.length ? `<p class="s"><b>Stärken:</b> ${e.staerken.map(k => NAME[k]).join(", ")}</p>` : ""}
${(() => { const u = (r.uebungen || []).find(x => x.nr === 1); if (!u) return `<p class="s"><b>Übungsstunde 1:</b> noch nicht abgeschlossen</p>`; const k = ue1Kurz(u); return `<div class="ue"><p><b>Übungsstunde 1 geschafft</b> · Strecke ${k.stufe}</p><p class="s">${k.teile.map(esc).join(" · ")}</p>${k.nachweis ? `<p>Nachweis: „${esc(k.nachweis)}“</p>` : ""}</div>`; })()}
<details><summary>Antworten ansehen</summary>${z("Auftrag an Kiki", r.auftrag)}${z("Antwort an Kiki", r.antwort)}${z("Angetippt (8–10)", jsonListe(r.angetippt).join(", "))}${z("Wer hat was gemacht", EIG[r.eigenanteil] || r.eigenanteil)}${z("Fallen selbst bemerkt (nach Auflösung)", jsonListe(r.bemerkt).join(", "))}${z("Blitzrunde", e.hinweis.blitz + " von 4 richtig")}</details></article>`).join("");

  // Gruppe: wo stehen alle, Schwerpunkt, Tandems
  const zaehl = (k, st) => alle.filter(x => x.e.s[k] === st).length;
  const zeilenGr = FAEHIG.map(([k, nme]) => `<tr><td>${nme}</td><td>${zaehl(k, 0)}</td><td>${zaehl(k, 1)}</td><td>${zaehl(k, 2)}</td></tr>`).join("");
  const schwer = FAEHIG.map(([k, nme]) => ({ k, nme, offen: zaehl(k, 0), stark: zaehl(k, 2) })).filter(x => x.offen > 0).sort((a, b) => b.offen - a.offen);
  const tandems = schwer.slice(0, 2).map(x => {
    const stark = alle.filter(a => a.e.s[x.k] === 2).map(a => a.r.spitzname), offen = alle.filter(a => a.e.s[x.k] === 0).map(a => a.r.spitzname);
    return `<li><b>${x.nme}</b> – noch offen bei ${offen.length} von ${alle.length}: ${esc(offen.join(", "))}${stark.length ? `. Können helfen: ${esc(stark.join(", "))}` : ""}</li>`;
  }).join("");

  // Text zum Kopieren (z. B. für eine ausführlichere Auswertung mit einem KI-Agenten)
  const text = alle.map(({ r, e }) => [`${r.spitzname} (${r.altersgruppe}), Interessen: ${interText(r)}, KI-Erfahrung: ${ERF[r.ki_erfahrung] || r.ki_erfahrung}`,
    `Überraschung: „${r.app_name}“ – ${r.app_art ? r.app_art + ". " : ""}${r.idee}`, `Auftrag an Kiki: ${r.auftrag}`, `Antwort an Kiki: ${r.antwort || "–"}${jsonListe(r.angetippt).length ? " | angetippt: " + jsonListe(r.angetippt).join(", ") : ""}`,
    `Wer hat was gemacht: ${EIG[r.eigenanteil] || r.eigenanteil} | Blitzrunde: ${e.hinweis.blitz}/4 | selbst bemerkt: ${jsonListe(r.bemerkt).join(", ") || "–"}`,
    (() => { const u = (r.uebungen || []).find(x => x.nr === 1); if (!u) return "Übungsstunde 1: noch nicht abgeschlossen"; const k = ue1Kurz(u); return `Übungsstunde 1 (${k.stufe}): ${k.teile.join(" | ")}${k.nachweis ? " | Nachweis: " + k.nachweis : ""}`; })(),
    `Vorschlag Stufen: ${FAEHIG.filter(([k]) => k in e.s).map(([k, nme]) => nme + " " + STUFE[e.s[k]]).join(" · ")}`].join("\n")).join("\n\n");

  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Workshop ${esc(ws)} – KI-Check live</title>
<style>body{font-family:system-ui,sans-serif;margin:20px auto;max-width:900px;padding:0 14px;color:#1C1A3F;background:#FFF8EC}h1{margin:0}h2{margin:0 0 6px;font-size:1.25rem}h2 small{font-weight:400;color:#4E4B6B;font-size:.85rem}h3{margin:12px 0 4px;font-size:1rem}article,.box{background:#fff;border-radius:14px;padding:14px 18px;margin:14px 0;border:2px solid #1C1A3F}p{margin:.35em 0}.s{color:#4E4B6B;font-size:.9rem}.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.c{font-size:.82rem;padding:3px 9px;border-radius:99px;border:1.5px solid #1C1A3F}.s0{background:#FFD6E2}.s1{background:#FFF0B3}.s2{background:#C9F2D6}ol{margin:4px 0 0 18px;padding:0}li{margin:3px 0}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:center}td:first-child,th:first-child{text-align:left}details{margin-top:8px}summary{cursor:pointer;font-weight:600}.idee{font-size:1.02rem}.ue{background:#EAF5FF;border-radius:10px;padding:8px 12px;margin-top:8px}.k{display:flex;gap:10px;flex-wrap:wrap;align-items:center}button,input{font:inherit;padding:7px 12px;border-radius:10px;border:2px solid #1C1A3F;background:#FFD43B;font-weight:700;cursor:pointer}input{background:#fff;font-weight:400}.pdf{font-size:.85rem;font-weight:600;margin-left:6px;color:#B3124D}.btnl{font-weight:700;padding:7px 12px;border-radius:10px;border:2px solid #1C1A3F;background:#fff;color:#1C1A3F;text-decoration:none}@media print{body{background:#fff}.k form,.k button,.k .btnl,#ok,.tools,details{display:none}article,.box{break-inside:avoid}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>
<div class="k"><h1>KI-Check live · ${esc(ws)} · ${esc(tag.split("-").reverse().join("."))}</h1></div>
<p class="s">${alle.length} ${alle.length === 1 ? "Kind" : "Kinder"} fertig · aktualisiert sich von selbst, sobald ein neues Ergebnis da ist · Link für die Kinder: <b>kifuehrerschein.jetzt/w/${esc(ws)}</b></p>
<p class="s">Die Stufen sind ein automatischer Vorschlag aus Stichwörtern in den Antworten, kein Urteil. Bitte kurz gegenlesen, die Antworten stehen unter „Antworten ansehen“.</p>
<div class="k"><form method="get" class="k"><input type="hidden" name="key" value="${esc(key)}"><input type="hidden" name="w" value="${esc(ws)}"><input type="date" name="d" value="${esc(tag)}"><button>Tag anzeigen</button></form><button id="kopie" type="button">Alles als Text kopieren</button>${alle.length ? `<button type="button" onclick="print()">Übersicht als PDF</button><a class="btnl" href="${esc(blattLink(""))}" target="_blank">Alle Ergebnisblätter (PDF)</a>` : ""}<span id="ok" class="s"></span></div>
${alle.length ? `<div class="box"><h2>Die Gruppe</h2><table><thead><tr><th>Fähigkeit</th><th>noch offen</th><th>erste Ansätze</th><th>schon stark</th></tr></thead><tbody>${zeilenGr}</tbody></table>
<p class="s" style="margin-top:10px"><b>Übungsstunde 1:</b> ${alle.filter(x => (x.r.uebungen || []).some(u => u.nr === 1)).length} von ${alle.length} geschafft</p>
${tandems ? `<h3>Schwerpunkte und Tandems</h3><ul>${tandems}</ul>` : ""}</div>` : `<div class="box"><p>Noch keine Ergebnisse. Sobald ein Kind auf „Ergebnis abschicken“ tippt, erscheint es hier.</p></div>`}
${karten}
<textarea id="txt" hidden>${esc(text)}</textarea>
<script>
const n0=${alle.length};
document.getElementById("kopie").onclick=async()=>{try{await navigator.clipboard.writeText(document.getElementById("txt").value);document.getElementById("ok").textContent="Kopiert.";}catch(e){document.getElementById("ok").textContent="Kopieren ging nicht.";}};
const u="/workshop/anzahl"+location.search;
setInterval(async()=>{if(document.querySelector("details[open]"))return;try{const r=await fetch(u,{cache:"no-store"});const j=await r.json();if(j.n!==n0)location.reload();}catch(e){}},15000);
</script></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}

// ---------- Ergebnisblatt für die Eltern (Drucken / Als PDF sichern) ----------
// /workshop/blatt?key=…&w=playce&d=JJJJ-MM-TT[&id=…]: ein Blatt je Kind, ohne id alle Kinder des Tages (je eine Seite).
// Stufen und nächste Schritte sind vor dem Drucken im Browser änderbar (wird nicht gespeichert).
const KIKI_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-22.0 -20.0 124.0 126.0\" role=\"img\" aria-label=\"Super-Kiki\"><g transform=\"rotate(-4 40 98)\"><path fill=\"#FF3D7F\" d=\"M22 22L-20 44L-6 50L-18 68L20 58Z\"/><path d=\"M42 50L60 4\" stroke=\"#3FA9FF\" stroke-width=\"22\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/><path d=\"M42 52L66 90\" stroke=\"#3FA9FF\" stroke-width=\"22\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/><path d=\"M30 16V84\" stroke=\"#3FA9FF\" stroke-width=\"28\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/><path fill=\"#3FA9FF\" d=\"M48.00 4.00A12.00 12.00 0 1 0 72.00 4.00A12.00 12.00 0 1 0 48.00 4.00Z\"/><path fill=\"#1C1A3F\" d=\"M22.50 22.00H37.50A6.50 6.50 0 0 1 44.00 28.50V28.50A6.50 6.50 0 0 1 37.50 35.00H22.50A6.50 6.50 0 0 1 16.00 28.50V28.50A6.50 6.50 0 0 1 22.50 22.00Z\"/><path fill=\"#FFFFFF\" d=\"M23.70 26.00H24.80A2.70 2.70 0 0 1 27.50 28.70V28.80A2.70 2.70 0 0 1 24.80 31.50H23.70A2.70 2.70 0 0 1 21.00 28.80V28.70A2.70 2.70 0 0 1 23.70 26.00Z\"/><path fill=\"#FFFFFF\" d=\"M35.20 26.00H36.30A2.70 2.70 0 0 1 39.00 28.70V28.80A2.70 2.70 0 0 1 36.30 31.50H35.20A2.70 2.70 0 0 1 32.50 28.80V28.70A2.70 2.70 0 0 1 35.20 26.00Z\"/><path fill=\"#1C1A3F\" d=\"M22 41H39A8.5 8 0 0 1 22 41Z\"/><path fill=\"#FFD43B\" d=\"M33 53L23 67H29.5L26 78L38 62H31.5Z\"/></g></svg>";
const F_ELTERN = {
  auftrag: "Gibt der KI klare Aufträge: Was? Für wen? Wie soll's aussehen?",
  nachsteuern: "Sagt der KI, wenn etwas nicht passt, und lässt es ändern",
  pruefen: "Merkt, wenn die KI etwas Falsches behauptet",
  schuetzen: "Gibt keine persönlichen Daten preis",
  verstehen: "Weiß, wie KI funktioniert und wo sie sich irrt",
  eigen: "Behält die eigene Idee und nutzt KI als Helfer"
};
function elternSchritt(k, r, e) {
  if (k === "auftrag") return `Aufträge an die KI mit „Was? Für wen? Wie soll's aussehen?“ formulieren${e.hinweis.auftrag.length ? " (bisher fehlte: " + e.hinweis.auftrag.join(", ") + ")" : ""}.`;
  if (k === "nachsteuern") return "Üben, eine unpassende Antwort der KI zurückzuweisen und zu sagen, was fehlt und was sie ändern soll.";
  if (k === "pruefen") return "Wichtige Aussagen der KI mit einer zweiten Quelle nachprüfen, zum Beispiel einem Buch oder einer Kinderseite.";
  if (k === "schuetzen") return e.hinweis.daten ? "Bitte zu Hause besprechen: Im Check wurden der KI persönliche Daten genannt. Name, Adresse, Geburtstag und Fotos gehören in keine KI." : "Die Datenampel festigen: Name, Adresse, Geburtstag und Fotos gehören in keine KI, auch nicht die von Freunden.";
  if (k === "verstehen") return "Gemeinsam besprechen, " + (e.hinweis.verstehen.map(t => t.replace(/\s*\([^)]*\)/, "")).join("; ") || "wie eine KI lernt und wo sie sich irrt") + ".";
  if (k === "eigen") return r.eigenanteil === "kiki" ? "Erst die eigene Idee aufschreiben, dann die KI fragen. So bleibt die Idee die eigene." : "Ausprobieren, wobei KI helfen darf (zum Beispiel beim Planen), ohne die eigene Idee abzugeben.";
  return "";
}

async function blattSeite(url, env) {
  const key = url.searchParams.get("key") || "";
  if (await sha256(key) !== SCHLUESSEL_HASH) return new Response("Nicht gefunden", { status: 404 });
  const ws = (url.searchParams.get("w") || "playce").toLowerCase(), tag = url.searchParams.get("d") || heute(), nur = url.searchParams.get("id") || "";
  if (!WS_TAG.test(ws) || !/^\d{4}-\d{2}-\d{2}$/.test(tag)) return new Response("Ungültige Angabe", { status: 400 });
  const zeilen = (await workshopZeilen(env, ws, tag)).filter(r => !nur || r.id === nur);
  const datum = tag.split("-").reverse().join(".");
  const NAME = Object.fromEntries(FAEHIG);
  const blaetter = zeilen.map(r => {
    const e = einschaetzen(r), n = esc(r.spitzname), ns = esc(/[sßxz]$/i.test(r.spitzname) ? r.spitzname + "’" : r.spitzname + "s");
    const zeilenF = FAEHIG.map(([k, nme]) => {
      if (!(k in e.s)) return `<tr><td><b>${nme}</b><br><span class="s">${F_ELTERN[k]}</span></td><td class="s">bei 8 bis 10 Jahren nicht Teil des Checks</td></tr>`;
      const v = e.s[k];
      return `<tr data-v="${v}"><td><b>${nme}</b><br><span class="s">${F_ELTERN[k]}</span></td><td class="lv"><span class="dots"><i></i><i></i><i></i></span> <span class="po">${STUFE[v]}</span><select class="np">${[0, 1, 2].map(x => `<option value="${x}"${x === v ? " selected" : ""}>${STUFE[x]}</option>`).join("")}</select></td></tr>`;
    }).join("");
    const staerken = e.staerken.map(k => NAME[k]);
    const schritte = e.schritte.map(([k]) => `<li contenteditable="true"><b>${NAME[k]}:</b> ${esc(elternSchritt(k, r, e))}</li>`).join("") || `<li contenteditable="true">Alles schon stark. Jetzt geht es darum, das im Alltag beizubehalten.</li>`;
    const u = (r.uebungen || []).find(x => x.nr === 1);
    const ue1 = u ? `<div class="kasten"><b>Übungsstunde 1 „Wie tickt eine KI?“: geschafft</b>${u.nachweis ? `<br>In ${ns} eigenen Worten: „${esc(u.nachweis)}“` : ""}</div>` : "";
    return `<section class="blatt">
<header><div class="kiki">${KIKI_SVG}</div><div><p class="s">KI-Führerschein-Workshop · ${datum}</p><h1>${ns} KI-Check</h1><p class="s">${esc(r.altersgruppe)} Jahre</p></div></header>
<div class="kasten gelb"><p class="s">${ns} Idee für eine Geburtstagsüberraschung</p><p class="titel">„${esc(r.app_name)}“</p><p>${esc(r.app_art ? r.app_art + ". " : "")}${esc(r.idee)}</p></div>
${r.auftrag ? `<p><b>So hat ${n} der KI den Auftrag gegeben:</b> „${esc(r.auftrag)}“</p>` : ""}
<h2>Sechs Fähigkeiten im Umgang mit KI</h2>
<table>${zeilenF}</table>
${staerken.length ? `<p><b>Das kann ${n} schon richtig gut:</b> ${staerken.join(", ")}.</p>` : ""}
<h2>Die nächsten Schritte</h2><ol>${schritte}</ol>
${ue1}
<footer><p>Erste Hinweise aus einer einzelnen Aufgabe, kein Test und kein Urteil über Ihr Kind.</p><p>KI-Führerschein jetzt · ein Angebot von Tomorrow Minds · kifuehrerschein.jetzt · Fragen: thomas@tomorrowminds.de</p></footer>
</section>`;
  }).join("");
  const zurueck = `/workshop?key=${encodeURIComponent(key)}&w=${encodeURIComponent(ws)}&d=${tag}`;
  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${zeilen.length === 1 ? esc(/[sßxz]$/i.test(zeilen[0].spitzname) ? zeilen[0].spitzname + "’" : zeilen[0].spitzname + "s") + " KI-Check " + datum : "KI-Check " + datum + " Ergebnisblätter"}</title>
<style>
@page{size:A4;margin:14mm}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:#E8E2D6;color:#1C1A3F;font-size:14px;line-height:1.45}
.np{font:inherit}.bar{position:sticky;top:0;z-index:2;background:#1C1A3F;color:#fff;padding:12px 16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.bar a{color:#FFD43B}.bar button{font:inherit;font-weight:700;padding:8px 14px;border-radius:10px;border:0;background:#FFD43B;cursor:pointer}
.blatt{background:#fff;max-width:182mm;margin:16px auto;padding:14mm;box-sizing:border-box}
header{display:flex;gap:16px;align-items:center;margin-bottom:10px}.kiki svg{width:72px;height:auto;display:block}
h1{margin:0;font-size:26px}h2{font-size:16px;margin:16px 0 6px}p{margin:.3em 0}.s{color:#4E4B6B;font-size:12.5px}
.kasten{border-radius:12px;padding:10px 14px;margin:10px 0;background:#EAF5FF}.gelb{background:#FFF0B3}.titel{font-size:18px;font-weight:800}
table{border-collapse:collapse;width:100%}td{border-top:1px solid #E8E2D6;padding:6px 4px;vertical-align:middle}td.lv{white-space:nowrap;width:42%}
.dots{display:inline-flex;gap:4px;vertical-align:middle}.dots i{width:12px;height:12px;border-radius:50%;border:2px solid #1C1A3F;display:inline-block}
tr[data-v="0"] .dots i:nth-child(-n+1),tr[data-v="1"] .dots i:nth-child(-n+2),tr[data-v="2"] .dots i{background:#FF3D7F;border-color:#FF3D7F}
select.np{margin-left:6px;font-size:13px;padding:2px 4px;border-radius:6px;border:1px dashed #4E4B6B;background:#fff}.po{display:none}
ol{margin:4px 0 0 18px;padding:0}li{margin:4px 0}li[contenteditable]:hover,li[contenteditable]:focus{outline:1px dashed #4E4B6B;outline-offset:2px}
footer{margin-top:16px;border-top:1px solid #E8E2D6;padding-top:8px;color:#4E4B6B;font-size:11.5px}
@media print{body{background:#fff}.bar,select.np{display:none}.po{display:inline}.blatt{margin:0;padding:0;max-width:none;break-after:page}.blatt:last-child{break-after:auto}li[contenteditable]{outline:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="bar"><span>${zeilen.length ? `Stufen und Texte prüfen, bei Bedarf direkt hier ändern, dann drucken oder als PDF sichern. Änderungen werden nicht gespeichert.` : `Für diesen Tag gibt es noch keine Ergebnisse.`}</span>${zeilen.length ? `<button onclick="print()">Drucken / Als PDF sichern</button>` : ""}<a href="${esc(zurueck)}">Zurück zur Live-Seite</a></div>
${blaetter}
<script>document.querySelectorAll("select.np").forEach(s=>s.onchange=()=>{const tr=s.closest("tr");tr.dataset.v=s.value;tr.querySelector(".po").textContent=s.options[s.selectedIndex].text;});</script>
</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === "www.kifuehrerschein.jetzt") { url.hostname = "kifuehrerschein.jetzt"; return Response.redirect(url.toString(), 301); }
    if (url.pathname === "/api/e" && request.method === "POST") {
      const [ev, quelle] = (await request.text()).slice(0, 64).split("@");
      const ua = request.headers.get("user-agent") || "";
      if (EREIGNISSE.has(ev) && !/bot|crawl|spider|preview|monitor/i.test(ua)) {
        const zaehle = e => env.DB.prepare("INSERT INTO zahlen (tag, ereignis, anzahl) VALUES (?1, ?2, 1) ON CONFLICT(tag, ereignis) DO UPDATE SET anzahl = anzahl + 1").bind(heute(), e);
        const stmts = [zaehle(ev)];
        if (quelle && /^[a-z0-9-]{1,20}$/.test(quelle)) stmts.push(zaehle(ev + "@" + quelle));
        await env.DB.batch(stmts);
      }
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/api/checkin" && request.method === "POST") return checkin(request, env, ctx);
    if (url.pathname === "/api/uebung" && request.method === "POST") return uebung(request, env);
    if (url.pathname === "/eingang") return eingang(url, env);
    if (url.pathname === "/workshop") return workshopSeite(url, env);
    if (url.pathname === "/workshop/anzahl") return workshopAnzahl(url, env);
    if (url.pathname === "/workshop/blatt") return blattSeite(url, env);
    const kurzlink = url.pathname.match(/^\/w\/([a-z0-9-]{1,20})\/?$/i);
    if (kurzlink) return Response.redirect(SEITE + "/?w=" + kurzlink[1].toLowerCase() + "#check", 302);
    if (url.pathname === "/eingang/gutschein" && request.method === "POST") return gutscheinSetzen(request, env);
    if (url.pathname === "/api/gutschein" && request.method === "POST") return gutscheinBestellen(request, env);
    if (url.pathname.startsWith("/api/gutschein/")) return gutscheinAbrufen(decodeURIComponent(url.pathname.slice(15)).toUpperCase(), env);
    if (url.pathname === "/api/paypal-ipn" && request.method === "POST") return paypalIpn(request, env, ctx);
    if (url.pathname === "/api/termine") return termine();
    if (url.pathname === "/bild/tomorrow-minds.jpg") {
      // Bild von der Tomorrow-Minds-Website, über die eigene Adresse ausgeliefert (Besucher kontaktieren keinen fremden Server).
      const r = await fetch(TM_BILD, { cf: { cacheTtl: 86400, cacheEverything: true } });
      if (!r.ok) return new Response("Bild nicht verfügbar", { status: 502 });
      return new Response(r.body, { headers: { "content-type": r.headers.get("content-type") || "image/jpeg", "cache-control": "public, max-age=86400" } });
    }
    if (url.pathname === "/zahlen") {
      const { results } = await env.DB.prepare("SELECT tag, ereignis, anzahl FROM zahlen WHERE tag >= date('now', '-30 day') ORDER BY tag DESC").all();
      const tage = [...new Set(results.map(r => r.tag))];
      const get = (t, e) => (results.find(r => r.tag === t && r.ereignis === e) || {}).anzahl || 0;
      const keys = [...EREIGNISSE];
      const sum = e => results.filter(r => r.ereignis === e).reduce((a, r) => a + r.anzahl, 0);
      const QKEYS = ["besuch", "verweilt_20s", "check_offen", "eltern_start", "eltern_spaeter", "check_start", "check_fertig", "checkin_gesendet", "uebung1_start", "uebung1_fertig", "klick_online", "klick_termin", "klick_gutschein", "gutschein_bestellt"];
      const mitQuelle = results.filter(r => r.ereignis.includes("@"));
      const quellen = [...new Set(mitQuelle.map(r => r.ereignis.split("@")[1]))].sort();
      const qsum = (q, e) => mitQuelle.filter(r => r.ereignis === e + "@" + q).reduce((a, r) => a + r.anzahl, 0);
      const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Zahlen – KI-Führerschein</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#1C1A3F;background:#FFF8EC}h1{margin:0 0 4px}table{border-collapse:collapse;background:#fff;margin-top:16px}th,td{border:1px solid #ddd;padding:8px 10px;text-align:right;font-size:14px}th:first-child,td:first-child{text-align:left}thead th{background:#1C1A3F;color:#fff;font-weight:600}tfoot td{font-weight:700;background:#FFD43B}.w{overflow-x:auto}</style></head><body>
<h1>Zahlen der letzten 30 Tage</h1><p>Anonyme Zählung, je Tag und Ereignis. Ein Seitenaufruf ist kein eindeutiger Besucher: Wer die Seite zweimal lädt, zählt zweimal.</p>
<div class="w"><table><thead><tr><th>Tag</th>${keys.map(k => `<th>${NAMEN[k]}</th>`).join("")}</tr></thead>
<tbody>${tage.map(t => `<tr><td>${t}</td>${keys.map(k => `<td>${get(t, k)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${keys.length + 1}">Noch keine Zahlen.</td></tr>`}</tbody>
<tfoot><tr><td>Summe</td>${keys.map(k => `<td>${sum(k)}</td>`).join("")}</tr></tfoot></table></div>
<h2 style="margin-top:32px">Nach Quelle (letzte 30 Tage)</h2><p>Nur Besuche, die über eine Adresse mit <code>?q=…</code> kamen, z. B. <code>?q=meta-geschenk</code> aus einer Anzeige. Diese Zahlen stecken auch in der Tabelle oben.</p>
<div class="w"><table><thead><tr><th>Quelle</th>${QKEYS.map(k => `<th>${NAMEN[k]}</th>`).join("")}</tr></thead>
<tbody>${quellen.map(q => `<tr><td>${esc(q)}</td>${QKEYS.map(k => `<td>${qsum(q, k)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${QKEYS.length + 1}">Noch keine Besuche mit Quelle.</td></tr>`}</tbody></table></div></body></html>`;
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
    }
    return env.ASSETS.fetch(request);
  },
  // Täglich: KI-Checks nach 90 Tagen löschen, unbezahlte Gutschein-Bestellungen nach 30 Tagen, Gutscheine ein Jahr nach Ablauf.
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM uebungen WHERE erstellt < ?1").bind(new Date(Date.now() - 90 * 864e5).toISOString()).run();
    await env.DB.prepare("DELETE FROM checkins WHERE erstellt < ?1").bind(new Date(Date.now() - 90 * 864e5).toISOString()).run();
    await env.DB.prepare("DELETE FROM gutscheine WHERE status = 'offen' AND erstellt < ?1").bind(new Date(Date.now() - 30 * 864e5).toISOString()).run();
    await env.DB.prepare("DELETE FROM gutscheine WHERE gueltig_bis < date('now', '-1 year')").run();
  }
};
