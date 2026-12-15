// Placeholder until the UI lane lands (src/views/). Proves the scaffold builds with the contract.
import { useAppStore } from "~/store";
import { accountTitle } from "~/core/format";

export default function App() {
  const s = useAppStore();
  return (
    <main style={{ padding: 24, fontFamily: "system-ui" }}>
      <h1>Claude Accounts</h1>
      <p>Current: {s.current ? accountTitle(s.current) : "—"}</p>
      <ul>
        {s.visibleAccounts.map((a) => (
          <li key={a.id}>{accountTitle(a)} {a.current ? "(current)" : ""}</li>
        ))}
      </ul>
    </main>
  );
}
