import { Send, Trash2 } from "lucide-react";
import { useContext, useState, type FormEvent } from "react";
import { api } from "../api";
import { Button, Card, Field, Row, Shell, useAction, useLoad } from "../ui";

type Profile = { index: number; name: string; apn: string; type: string; preset: boolean };
type Apn = { auto: boolean; current: string; profiles: Profile[] };

/** Balance checks and packages: the mobile network's own menus. */
export function Ussd() {
  const [code, setCode] = useState("");
  const [answer, setAnswer] = useState<{ text: string; canReply: boolean }>();
  const { busy, run } = useAction();

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const reply = !!answer?.canReply;
    if (await run("ussd", async () => setAnswer(await api("ussd", { code, reply })))) setCode("");
  };

  return (
    <Card title="USSD codes" hint="Balance and package menus, like *#456#. Some choices cost money.">
      {answer && <p className="ussd-answer" role="status">{answer.text || "No text came back."}</p>}
      <form className="form ussd" onSubmit={send}>
        <Field label={answer?.canReply ? "Your reply" : "Code"} value={code} onChange={(e) => setCode(e.target.value)} required inputMode="tel" />
        <Button type="submit" variant="primary" busy={busy === "ussd"}><Send size={15} />Send</Button>
        {answer && <Button type="button" onClick={async () => { if (answer.canReply) await run("end", () => api("ussd_cancel")); setAnswer(undefined); }}>{answer.canReply ? "End" : "Clear"}</Button>}
      </form>
    </Card>
  );
}

export function ApnCard() {
  const { data, error, reload } = useLoad(() => api<Apn>("apn"));
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", apn: "", user: "", password: "" });
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) });

  const warn = () => confirm({ title: "Change APN settings?", body: "Internet drops for a moment. A wrong APN leaves you offline until you switch back to Automatic.", action: "Change" });
  const apply = async (command: string, args: Record<string, unknown>, done: string) => {
    if (!(await warn())) return false;
    const ok = await run("apn", () => api(command, args), done);
    reload();
    return ok;
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await apply("add_apn", form, "Profile added")) {
      setAdding(false);
      setForm({ name: "", apn: "", user: "", password: "" });
    }
  };

  return (
    <Card title="APN" hint="How the router reaches your operator. Automatic is right for most people." side={<Button onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Add"}</Button>}>
      {error && <div className="banner">{error.message}</div>}
      {data && (
        <>
          <Row tint="green" title="Automatic" note="The router chooses">
            <Button busy={busy === "apn" && !data.auto} disabled={data.auto} onClick={() => apply("use_apn", { index: null }, "APN set to automatic")}>{data.auto ? "In use" : "Use"}</Button>
          </Row>
          {data.profiles.map((p) => {
            const active = !data.auto && p.name === data.current;
            return (
              <Row key={p.index} tint="blue" title={p.name} note={`${p.apn || "no APN"}, ${p.type}${p.preset ? ", built in" : ""}`}>
                <Button disabled={active} onClick={() => apply("use_apn", { index: p.index }, `Using ${p.name}`)}>{active ? "In use" : "Use"}</Button>
                {!p.preset && !active && <Button variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => apply("delete_apn", { index: p.index }, "Profile deleted")}><Trash2 size={15} /></Button>}
              </Row>
            );
          })}
        </>
      )}
      {adding && (
        <form className="form" onSubmit={add}>
          <div className="pair">
            <Field label="Profile name" {...field("name")} required />
            <Field label="APN" {...field("apn")} required autoCapitalize="off" spellCheck={false} />
          </div>
          <div className="pair">
            <Field label="Username (if any)" {...field("user")} />
            <Field label="Password (if any)" type="password" {...field("password")} />
          </div>
          <div className="actions"><Button type="submit" variant="primary" busy={busy === "apn"}>Add profile</Button></div>
        </form>
      )}
    </Card>
  );
}
