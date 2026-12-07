// playlist.mag · Admin: the little staff chatbox (bottom right of the Orders tab). Four names; click one and write to them. Messages are kept for good,
// so it also works as a place for notes (your own name = notes to yourself). Everybody uses the same admin login, so "who are you" is picked once and kept in this browser.
export const STAFF = ["brandon", "emil", "gilbert", "marvin"];
const cap = (n) => n[0].toUpperCase() + n.slice(1);
const ME_KEY = "pm-staff";

export function createChat({ h, api, toast }) {
  let me = ""; try { me = localStorage.getItem(ME_KEY) || ""; } catch { /* no storage */ }
  if (!STAFF.includes(me)) me = "";
  const st = { open: false, with: "", names: [], messages: [], seenAt: 0, timer: 0, tick: 0, loading: false };
  const dock = h("div", { class: "chatdock", hidden: true });
  document.body.append(dock);
  const listeners = new Set();
  const setMe = (n) => { me = STAFF.includes(n) ? n : ""; try { localStorage.setItem(ME_KEY, me); } catch { /* no storage */ } st.names = []; st.messages = []; st.with = ""; draw(); listeners.forEach((f) => f(me)); if (st.open) refresh(); };

  async function refresh(full = false) {
    if (!me || st.loading) return;
    st.loading = true;
    try {
      const s = await api("/api/chat?me=" + me);
      st.names = s.names;
      if (st.with) {                                                              // the open conversation: read it again only when something new arrived
        const l = st.names.find((n) => n.name === st.with)?.last;
        if (full || (l && l.at !== st.seenAt)) { const c = await api(`/api/chat?me=${me}&with=${st.with}`); st.messages = c.messages; st.seenAt = l ? l.at : 0; st.names = (await api("/api/chat?me=" + me)).names; }
      }
    } catch (e) { if (e.message !== "Logged out" && !st.quiet) { st.quiet = true; toast("Staff chat: " + e.message, true); } }
    st.loading = false; draw();
  }
  function tick() {
    if (dock.hidden || document.hidden) return;
    st.tick++;
    if (st.open || st.tick % 4 === 0) refresh();                                  // open: every 8 s; closed: every 32 s (only to light the dot)
  }
  const anyUnread = () => st.names.some((n) => n.unread);

  async function send(input) {
    const text = input.value.trim(); if (!text || !me || !st.with) return;
    input.disabled = true;
    try { await api("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ me, to: st.with, text }) }); input.value = ""; await refresh(true); }
    catch (e) { toast(e.message, true); }
    input.disabled = false; input.focus();
  }
  async function openWith(name) { st.with = name; st.messages = []; st.seenAt = 0; draw(); await refresh(true); const l = dock.querySelector(".chatlog"); if (l) l.scrollTop = l.scrollHeight; dock.querySelector(".chatinp")?.focus(); }

  function draw() {
    const keepText = dock.querySelector(".chatinp")?.value || "";
    const wasBottom = (() => { const l = dock.querySelector(".chatlog"); return !l || l.scrollHeight - l.scrollTop - l.clientHeight < 40; })();
    if (!st.open) {
      dock.replaceChildren(h("button", { type: "button", class: "chatfab", onclick: () => { st.open = true; refresh(); draw(); } }, "💬 Staff chat", anyUnread() ? h("i", { class: "dotnew" }) : null));
      return;
    }
    const head = h("div", { class: "chathead" }, st.with ? h("button", { type: "button", class: "chatback", "aria-label": "Back to the names", onclick: () => { st.with = ""; draw(); refresh(); } }, "‹") : null,
      h("b", {}, st.with ? (st.with === me ? "Notes to myself" : cap(st.with)) : "Staff chat"), h("span", { class: "grow" }),
      h("button", { type: "button", class: "chatx", "aria-label": "Close the chat", onclick: () => { st.open = false; st.with = ""; draw(); } }, "–"));
    let body;
    if (!me) {
      body = h("div", { class: "chatbody" }, h("p", { class: "chatq" }, "Who are you?"), ...STAFF.map((n) => h("button", { type: "button", class: "chatname", onclick: () => setMe(n) }, cap(n))), h("p", { class: "muted tiny" }, "Saved in this browser. You can change it any time."));
    } else if (!st.with) {
      body = h("div", { class: "chatbody" }, h("p", { class: "muted tiny" }, "You are ", h("b", {}, cap(me)), " · ", h("button", { type: "button", class: "linkbtn", onclick: () => setMe("") }, "not you?")),
        ...STAFF.map((n) => { const info = st.names.find((x) => x.name === n); return h("button", { type: "button", class: "chatname", onclick: () => openWith(n) },
          h("span", { class: "nm" }, cap(n) + (n === me ? " (notes to self)" : "")), info?.unread ? h("i", { class: "dotnew" }) : null,
          h("small", {}, info?.last ? (info.last.from === me ? "You: " : "") + info.last.text : "No messages yet")); }));
    } else {
      const log = h("div", { class: "chatlog" }, ...(st.messages.length ? st.messages : [null]).map((m) => !m ? h("p", { class: "muted tiny" }, "No messages yet. Say something!") :
        h("div", { class: "chatmsg" + (m.from === me ? " mine" : "") }, h("div", { class: "chatby" }, cap(m.from) + " · " + new Date(m.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })), h("div", { class: "chattext" }, m.text))));
      const inp = h("textarea", { class: "chatinp", rows: "2", maxlength: "300", placeholder: "Write a message… (Enter sends)", "aria-label": "Message" });
      inp.value = keepText;
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(inp); } });
      body = h("div", { class: "chatbody conv" }, log, h("div", { class: "chatsend" }, inp, h("button", { type: "button", class: "btn small primary", onclick: () => send(inp) }, "Send")));
      requestAnimationFrame(() => { if (wasBottom) log.scrollTop = log.scrollHeight; });
    }
    dock.replaceChildren(h("div", { class: "chatpanel" }, head, body));
  }

  setInterval(tick, 8000);
  return {
    show(v) { dock.hidden = !v; if (v) { st.tick = 0; if (!st.names.length) refresh(); draw(); } },
    staff: () => me, pick: setMe, onChange: (f) => listeners.add(f),
  };
}
