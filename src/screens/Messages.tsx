import { ArrowUp, MessageSquare, PenSquare, Search, Trash2, User } from "lucide-react";
import { Fragment, useContext, useState, type FormEvent } from "react";
import { api, routerTime, when, type Message } from "../api";
import { Button, Card, Empty, Field, Page, Shell, useAction, useLoad } from "../ui";

// A sender keeps the same colour every time, so people are quick to find.
const TINTS = ["blue", "purple", "teal", "green", "orange", "red"];
const Avatar = ({ name }: { name: string }) => {
  const tint = TINTS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TINTS.length];
  return <span className={`tile avatar ${tint}`}>{/^[a-z]/i.test(name) ? name[0].toUpperCase() : <User size={17} />}</span>;
};

const day = (date: string | null) => (date ? new Date(date).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }) : "");

export function Messages() {
  const { data, error, reload } = useLoad(() => api<Message[]>("messages"), 10000);
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);
  const [open, setOpen] = useState<string>(); // phone number; "" = new message
  const [number, setNumber] = useState("");
  const [body, setBody] = useState("");
  const [query, setQuery] = useState("");

  // The router returns newest first, so the first message seen per number is its latest.
  const threads = new Map<string, Message[]>();
  for (const m of data ?? []) threads.set(m.number, [...(threads.get(m.number) ?? []), m]);
  const thread = open ? threads.get(open) ?? [] : [];
  const wanted = query.trim().toLowerCase();
  const found = [...threads].filter(([n, list]) => !wanted || n.toLowerCase().includes(wanted) || list.some((m) => m.body.toLowerCase().includes(wanted)));
  const compose = () => { setOpen(""); setNumber(""); setBody(""); };

  const show = async (n: string) => {
    setOpen(n);
    setBody("");
    const ids = threads.get(n)!.filter((m) => m.unread).map((m) => m.id);
    if (ids.length && (await run("read", () => api("read_sms", { ids })))) reload();
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const to = open || number;
    if (!to || !body.trim()) return;
    if (await run("send", () => api("send_sms", { number: to, body, time: routerTime() }), "Message sent")) {
      setBody("");
      setOpen(to.replace(/[\s-]/g, ""));
    }
    reload();
  };

  const remove = async () => {
    if (!(await confirm({ title: "Delete this conversation?", body: "The messages are deleted from the router. This can't be undone.", action: "Delete", danger: true }))) return;
    if (await run("delete", () => api("delete_sms", { ids: thread.map((m) => m.id) }), "Deleted")) setOpen(undefined);
    reload();
  };

  return (
    <Page fill title="Messages" subtitle="SMS on your router's SIM" error={error} loading={!data} actions={<Button variant="primary" onClick={compose}><PenSquare size={15} />New message</Button>}>
      <div className="mail">
        <Card className="threads">
          <label className="search">
            <Search size={15} aria-hidden />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search messages" aria-label="Search messages" />
          </label>
          {found.length === 0 && <Empty>{wanted ? "Nothing matches." : "No messages."}</Empty>}
          {found.map(([n, list]) => (
            <button key={n} className={`thread ${n === open ? "active" : ""}`} onClick={() => show(n)}>
              <Avatar name={n} />
              <span>
                <span className="thread-top"><strong>{n}</strong><small>{when(list[0].date)}</small></span>
                <span className="thread-top"><small>{list[0].body}</small>{list.some((m) => m.unread) && <em>New</em>}</span>
              </span>
            </button>
          ))}
        </Card>
        <Card className="conversation">
          {open === undefined ? (
            <div className="pick">
              <span className="orb green"><MessageSquare size={28} /></span>
              <h2>Your messages</h2>
              <p>Choose a conversation, or write a new one.</p>
              <Button onClick={compose}><PenSquare size={15} />New message</Button>
            </div>
          ) : (
            <>
              {open ? (
                <div className="conversation-head">
                  <Avatar name={open} />
                  <div><h2>{open}</h2><small>{thread.length} message{thread.length === 1 ? "" : "s"}</small></div>
                  <Button variant="ghost" className="icon" aria-label="Delete conversation" busy={busy === "delete"} onClick={remove}><Trash2 size={15} /></Button>
                </div>
              ) : (
                <Field label="To" type="tel" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="+94771234567" autoFocus />
              )}
              <div className="bubbles">
                {/* Newest first + column-reverse keeps the latest message in view. */}
                {thread.map((m, i) => (
                  <Fragment key={m.id}>
                  <div className={`bubble ${m.outgoing ? "mine" : ""}`}>
                    {m.body}
                    <time>{m.failed ? "Not sent, " : ""}{m.date ? new Date(m.date).toLocaleTimeString([], { timeStyle: "short" }) : ""}</time>
                  </div>
                  {/* The list is reversed, so this lands above the first message of its day. */}
                  {day(m.date) !== day(thread[i + 1]?.date ?? null) && <span className="day-mark">{day(m.date)}</span>}
                  </Fragment>
                ))}
              </div>
              <form className="compose" onSubmit={send}>
                <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" aria-label="Message" maxLength={670} rows={2} required
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) e.currentTarget.form?.requestSubmit(); } }} />
                <Button type="submit" variant="primary" aria-label="Send" busy={busy === "send"} disabled={!body || (!open && !number)}><ArrowUp size={18} /></Button>
              </form>
              {body.length > 70 && <small>Long message: your operator may charge for {Math.ceil(body.length / 67)} SMS.</small>}
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}
