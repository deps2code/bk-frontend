// Login / signup form, used on the welcome screen and in the account sheet.
// Errors come back as stable codes from the API and are shown in the UI
// language; a validation error also marks its field.

import { useState, type FormEvent } from "react";
import { accountsEnabled, ApiError } from "../lib/api";
import { login, register, type Me } from "../lib/auth";
import { useT } from "../lib/i18n";

export type AuthMode = "login" | "signup";

export function AuthForm({ mode, onDone }: { mode: AuthMode; onDone: (me: Me) => void }) {
  const T = useT();
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState(false);
  const signup = mode === "signup";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!accountsEnabled) {
      setNotice(true); // no backend configured: accounts aren't available
      return;
    }
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const me = signup ? await register(identifier, email, password) : await login(identifier, password);
      setPassword("");
      onDone(me);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "unknown"));
    } finally {
      setBusy(false);
    }
  };

  // which field an error belongs to (login errors concern the pair)
  const bad = (field: string) =>
    error && (error.field === field || (!signup && error.code === "invalid_credentials" && field === "password"));

  return (
    <>
      <form className="wl-form" onSubmit={submit} noValidate aria-busy={busy}>
        <Field
          icon="user"
          label={signup ? T.username : T.usernameOrEmail}
          name={signup ? "username" : "identifier"}
          autoComplete="username"
          value={identifier}
          onChange={setIdentifier}
          invalid={bad("username")}
        />
        {signup && (
          <Field icon="mail" label={T.email} name="email" type="email" autoComplete="email" value={email} onChange={setEmail} invalid={bad("email")} />
        )}
        <Field
          icon="lock"
          label={T.password}
          name="password"
          type="password"
          autoComplete={signup ? "new-password" : "current-password"}
          value={password}
          onChange={setPassword}
          invalid={bad("password")}
          hint={signup ? T.passwordHint : undefined}
        />
        <button type="submit" className="wl-btn wl-btn-wood" disabled={busy}>
          {busy ? T.busy : signup ? T.register : T.login}
        </button>
      </form>
      {error && (
        <p className="wl-error" role="alert">
          {T.apiError(error.code, error.retryAfter)}
        </p>
      )}
      {notice && (
        <p className="wl-notice" role="status">
          {T.accountsSoon}
        </p>
      )}
    </>
  );
}

export const ICONS = {
  user: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.4-8 5.4V21h16v-1.6c0-3-3.6-5.4-8-5.4Z",
  lock: "M7 10V7.5a5 5 0 0 1 10 0V10h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1Zm2 0h6V7.5a3 3 0 0 0-6 0V10Zm3 4a1.5 1.5 0 0 0-.75 2.8V18h1.5v-1.2A1.5 1.5 0 0 0 12 14Z",
  mail: "M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1.4 2L12 12.2 19.6 7H4.4ZM20 8.9l-7.4 5a1 1 0 0 1-1.2 0L4 8.9V17h16V8.9Z",
  tree: "M12 2 6 10h3l-4 6h5v6h4v-6h5l-4-6h3Z",
};

export function Field(props: {
  icon: keyof typeof ICONS;
  label: string;
  name: string;
  type?: string;
  autoComplete: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean | null;
  hint?: string;
  maxLength?: number;
}) {
  return (
    <label className={props.invalid ? "wl-field is-invalid" : "wl-field"}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d={ICONS[props.icon]} />
      </svg>
      <span className="wl-sr">{props.label}</span>
      <input
        name={props.name}
        type={props.type ?? "text"}
        placeholder={props.hint ? `${props.label} · ${props.hint}` : props.label}
        autoComplete={props.autoComplete}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={props.invalid ? true : undefined}
        maxLength={props.maxLength}
        autoCapitalize="none"
        spellCheck={false}
      />
    </label>
  );
}
