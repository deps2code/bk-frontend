// Account sheet (person button in the HUD). Signed out: log in / sign up.
// Signed in: the trees you named (tap to walk there), profile, password,
// log out and delete account.

import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import type { Game } from "../game/game";
import { ApiError } from "../lib/api";
import { auth, changePassword, deleteAccount, logout, myTrees, updateProfile, type Me, type MyTree } from "../lib/auth";
import { useT } from "../lib/i18n";
import { loadNames } from "../lib/names";
import { AuthForm, Field, type AuthMode } from "./AuthForm";

export function Account({ game, onClose }: { game: Game; onClose: () => void }) {
  const T = useT();
  const { me } = useSyncExternalStore(auth.subscribe, auth.get);
  const [mode, setMode] = useState<AuthMode>("login");

  return (
    <div className="hud-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="hud-sheet account-sheet" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <div className="sheet-head">
          <h2 id="account-title">{me ? me.username : mode === "login" ? T.login : T.createAccount}</h2>
          <button type="button" className="tc-close" aria-label={T.close} onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6Z" />
            </svg>
          </button>
        </div>
        {me ? (
          <SignedIn me={me} game={game} onClose={onClose} />
        ) : (
          <>
            <AuthForm key={mode} mode={mode} onDone={onClose} />
            <p className="wl-switch">
              {mode === "login" ? T.noAccount : T.haveAccount}{" "}
              <button type="button" className="wl-link" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
                {mode === "login" ? T.register : T.login}
              </button>
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function SignedIn({ me, game, onClose }: { me: Me; game: Game; onClose: () => void }) {
  const T = useT();
  return (
    <div className="account-body">
      <p className="account-sub">
        {me.email} · {T.namedTrees(me.namedTrees)}
      </p>
      <MyTrees game={game} onClose={onClose} />
      <Section title={T.profile}>
        <ProfileForm me={me} />
      </Section>
      <Section title={T.changePassword}>
        <PasswordForm />
      </Section>
      <button type="button" className="wl-btn wl-btn-wood" onClick={() => void logout().then(onClose)}>
        {T.logout}
      </button>
      <Section title={T.deleteAccount} danger>
        <DeleteForm onDeleted={onClose} />
      </Section>
    </div>
  );
}

function Section({ title, danger, children }: { title: string; danger?: boolean; children: ReactNode }) {
  return (
    <details className={danger ? "account-section is-danger" : "account-section"}>
      <summary>{title}</summary>
      <div className="account-section-body">{children}</div>
    </details>
  );
}

function MyTrees({ game, onClose }: { game: Game; onClose: () => void }) {
  const T = useT();
  const [list, setList] = useState<MyTree[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    myTrees().then(setList, (e) => setError(e instanceof ApiError ? e : new ApiError(0, "unknown")));
  }, []);
  return (
    <div className="account-trees">
      <h3>{T.myTrees}</h3>
      {error && <p className="wl-error">{T.apiError(error.code)}</p>}
      {list && list.length === 0 && <p className="account-note">{T.myTreesNone}</p>}
      {list && list.length > 0 && (
        <ul>
          {list.map((t) => (
            <li key={t.treeId}>
              <button
                type="button"
                onClick={() => {
                  game.teleport(t.x, t.y);
                  onClose();
                }}
              >
                <span className="account-tree-name">{t.name}</span>
                <span className="account-tree-meta">{[t.species, t.street].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Shared submit plumbing: busy flag, API error, success flag. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);
  const run = async (e: FormEvent, fn: () => Promise<unknown>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      await fn();
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "unknown"));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

function Status({ error, done, okText }: { error: ApiError | null; done: boolean; okText: string }) {
  const T = useT();
  if (error) {
    return (
      <p className="wl-error" role="alert">
        {T.apiError(error.code, error.retryAfter)}
      </p>
    );
  }
  return done ? (
    <p className="wl-notice" role="status">
      {okText}
    </p>
  ) : null;
}

function ProfileForm({ me }: { me: Me }) {
  const T = useT();
  const [username, setUsername] = useState(me.username);
  const [email, setEmail] = useState(me.email);
  const [current, setCurrent] = useState("");
  const { busy, error, done, run } = useSubmit();
  const emailChanged = email.trim().toLowerCase() !== me.email.toLowerCase();

  return (
    <form
      className="wl-form"
      noValidate
      onSubmit={(e) =>
        run(e, async () => {
          await updateProfile({
            username,
            email,
            ...(emailChanged ? { currentPassword: current } : {}),
          });
          setCurrent("");
        })
      }
    >
      <Field icon="user" label={T.username} name="username" autoComplete="username" value={username} onChange={setUsername} invalid={error?.field === "username"} />
      <Field icon="mail" label={T.email} name="email" type="email" autoComplete="email" value={email} onChange={setEmail} invalid={error?.field === "email"} />
      {emailChanged && (
        <>
          <p className="account-note">{T.emailNeedsPassword}</p>
          <Field
            icon="lock"
            label={T.currentPassword}
            name="current-password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={setCurrent}
            invalid={error?.code === "wrong_password" || error?.field === "currentPassword"}
          />
        </>
      )}
      <button type="submit" className="wl-btn wl-btn-wood" disabled={busy}>
        {busy ? T.busy : T.save}
      </button>
      <Status error={error} done={done} okText={T.saved} />
    </form>
  );
}

function PasswordForm() {
  const T = useT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const { busy, error, done, run } = useSubmit();
  return (
    <form
      className="wl-form"
      noValidate
      onSubmit={(e) =>
        run(e, async () => {
          await changePassword(current, next);
          setCurrent("");
          setNext("");
        })
      }
    >
      {/* hidden username helps password managers update the right entry */}
      <input type="text" name="username" autoComplete="username" value={auth.get().me?.username ?? ""} readOnly hidden />
      <Field
        icon="lock"
        label={T.currentPassword}
        name="current-password"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={setCurrent}
        invalid={error?.code === "wrong_password"}
      />
      <Field
        icon="lock"
        label={T.newPassword}
        name="new-password"
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={setNext}
        invalid={error?.field === "newPassword"}
        hint={T.passwordHint}
      />
      <button type="submit" className="wl-btn wl-btn-wood" disabled={busy}>
        {busy ? T.busy : T.changePassword}
      </button>
      <Status error={error} done={done} okText={T.passwordChanged} />
    </form>
  );
}

function DeleteForm({ onDeleted }: { onDeleted: () => void }) {
  const T = useT();
  const [password, setPassword] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <form
      className="wl-form"
      noValidate
      onSubmit={(e) =>
        run(e, async () => {
          await deleteAccount(password);
          void loadNames().catch(() => {}); // the account's names are released
          onDeleted();
        })
      }
    >
      <p className="account-note">{T.deleteWarning}</p>
      <Field
        icon="lock"
        label={T.password}
        name="password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
        invalid={error?.code === "wrong_password"}
      />
      <button type="submit" className="wl-btn account-delete" disabled={busy || !password}>
        {busy ? T.busy : T.deleteConfirm}
      </button>
      <Status error={error} done={false} okText="" />
    </form>
  );
}
