// playlist.mag · Admin: the little staff chatbox (bottom right of the Orders tab). ONE room for everybody, mostly used for notes.
// The four names are the person you write as: click your name, then write. Messages are kept for good.
// Everybody uses the same admin login, so "who are you" is just the name picked here (kept in this browser).
export const STAFF = ["brandon", "emil", "gilbert", "marvin"];
const cap = (n) => n[0].toUpperCase() + n.slice(1);
const ME_KEY = "pm-staff";

export function createChat({ h, api, toast }) {
  let me = ""; try { me = localStorage.getItem(ME_KEY) || ""; } catch { /* no storage */ }
  if (!STAFF.includes(me)) me = "";
  const st = { open: false, messages: [], last: null, unread: false, seenAt: 0, tick: 0, loading: false, quiet: false };
  const dock = h("div", { class: "chatdock", hidden: true });
  document.body.append(dock);
  const listeners = new Set();
  const setMe = (n) => {
    me = STAFF.includes(n) ? n : ""; try { localStorage.setItem(ME_KEY, me); } catch { /* no storage */ }
    st.messages = []; st.seenAt = 0; st.last = null; st.unread = false; draw(); listeners.forEach((f) => f(me)); if (me) refresh(true);
  };

  /** peek at the newest message (two cheap reads); when the room is open and something new arrived (or `full`), read the whole room, which also counts as read */
  async function refresh(full = false) {
    if (!me || st.loading) return;
    st.loading = true;
    try {
      const s = await api("/api/chat?me=" + me);
      st.last = s.last; st.unread = s.unread;
      if (st.open && (full || (s.last ? s.last.at !== st.seenAt : false) || s.unread)) {
        const c = await api(`/api/chat?me=${me}&room=1`);
        st.messages = c.messages; st.seenAt = c.messages.length ? c.messages[c.messages.length - 1].at : 0; st.unread = false;
      }
    } catch (e) { if (e.message !== "Logged out" && !st.quiet) { st.quiet = true; toast("Staff chat: " + e.message, true); } }
    st.loading = false; draw();
  }
  function tick() {
    if (dock.hidden || document.hidden) return;
    st.tick++;
    if (st.open || st.tick % 4 === 0) refresh();                                  // open: every 8 s; closed: every 32 s (only to light the dot)
  }

  async function send(input) {
    const text = input.value.trim(); if (!text || !me) return;
    input.disabled = true;
    try { await api("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ me, text }) }); input.value = ""; await refresh(true); }
    catch (e) { toast(e.message, true); }
    input.disabled = false; input.focus();
  }

  function draw() {
    const keepText = dock.querySelector(".chatinp")?.value || "";
    const hadFocus = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("chatinp"));
    const log0 = dock.querySelector(".chatlog");
    const wasBottom = !log0 || log0.scrollHeight - log0.scrollTop - log0.clientHeight < 40;
    if (!st.open) {
      dock.replaceChildren(h("button", { type: "button", class: "chatfab", onclick: () => { st.open = true; draw(); refresh(true); } }, "💬 Staff chat", st.unread ? h("i", { class: "dotnew" }) : null));
      return;
    }
    const head = h("div", { class: "chathead" }, h("b", {}, "Staff chat"), h("span", { class: "grow" }),
      h("button", { type: "button", class: "chatx", "aria-label": "Close the chat", onclick: () => { st.open = false; draw(); } }, "–"));
    const names = h("div", { class: "chatnames", role: "group", "aria-label": "Write as" },
      ...STAFF.map((n) => h("button", { type: "button", class: "chatname" + (n === me ? " on" : ""), "aria-pressed": n === me ? "true" : "false", onclick: () => { if (n !== me) setMe(n); } }, cap(n))));
    const hint = h("p", { class: "muted tiny chathint" }, me ? "You write as " : "Click your name to read and write.", me ? h("b", {}, cap(me)) : null, me ? ". Click another name to write as them. Messages are kept." : null);
    let body;
    if (!me) {
      body = h("div", { class: "chatbody" }, names, hint);
    } else {
      const log = h("div", { class: "chatlog" }, ...(st.messages.length ? st.messages : [null]).map((m) => !m ? h("p", { class: "muted tiny" }, st.last === null && !st.loading ? "Nothing here yet. Write the first note!" : "Loading…") :
        h("div", { class: "chatmsg" + (m.from === me ? " mine" : "") }, h("div", { class: "chatby" }, cap(m.from) + " · " + new Date(m.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })), h("div", { class: "chattext" }, m.text))));
      const inp = h("textarea", { class: "chatinp", rows: "2", maxlength: "600", placeholder: "Write a note… (Enter sends)", "aria-label": "Message" });
      inp.value = keepText;
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(inp); } });
      body = h("div", { class: "chatbody conv" }, names, log, h("div", { class: "chatsend" }, inp, h("button", { type: "button", class: "btn small primary", onclick: () => send(inp) }, "Send")), hint);
      requestAnimationFrame(() => { if (wasBottom) log.scrollTop = log.scrollHeight; if (hadFocus) inp.focus(); });
    }
    dock.replaceChildren(h("div", { class: "chatpanel" }, head, body));
  }

  setInterval(tick, 8000);
  return {
    show(v) { dock.hidden = !v; if (v) { st.tick = 0; if (me && !st.last && !st.loading) refresh(); draw(); } },
    staff: () => me, pick: setMe, onChange: (f) => listeners.add(f),
  };
}
