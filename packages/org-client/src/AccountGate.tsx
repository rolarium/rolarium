import { Menu } from "@base-ui/react/menu";
import { UserIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cancelSignIn, type ClientAccount, signIn, signOut, signsInHere } from "./account";
import type { AccountState } from "./accountContract";

/** Takes the place of the app while nobody with a role is signed in. */
export function AccountGate({ account }: { readonly account: ClientAccount }) {
  return (
    <main className="flex h-dvh w-full flex-col items-center justify-center bg-background px-6 text-foreground [-webkit-app-region:drag]">
      <div className="flex w-full max-w-sm flex-col items-start gap-4 [-webkit-app-region:no-drag]">
        <GateContent account={account} />
      </div>
    </main>
  );
}

function GateContent({ account }: { readonly account: ClientAccount }) {
  switch (account.status) {
    case "signed-out":
      return (
        <>
          <Heading title="Accedi">
            Usa il tuo account aziendale.{signsInHere ? "" : " Si aprirà il browser."}
          </Heading>
          {account.message ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {account.message}
            </p>
          ) : null}
          <GateButton onClick={signIn}>
            {signsInHere ? "Accedi" : "Accedi con il browser"}
          </GateButton>
        </>
      );
    case "signing-in":
      return (
        <>
          <Heading title={signsInHere ? "Accesso in corso" : "Completa l'accesso nel browser"}>
            {signsInHere
              ? "Se lo hai interrotto, ricomincia."
              : "Quando hai finito, torni qui automaticamente."}
          </Heading>
          <div className="flex gap-3">
            <GateButton onClick={signIn}>
              {signsInHere ? "Ricomincia" : "Riapri il browser"}
            </GateButton>
            <GateButton secondary onClick={cancelSignIn}>
              Annulla
            </GateButton>
          </div>
        </>
      );
    case "signed-in":
      return (
        <>
          <Heading title="Non hai ancora un ruolo">
            Hai effettuato l'accesso come {account.user.email ?? account.user.name ?? "utente"}.
            Chiedi a un amministratore di assegnarti un ruolo: l'app si aggiorna da sola.
          </Heading>
          <GateButton secondary onClick={signOut}>
            Esci
          </GateButton>
        </>
      );
    default:
      return null;
  }
}

function Heading({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

function GateButton({
  secondary = false,
  onClick,
  children,
}: {
  readonly secondary?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-4 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        secondary
          ? "border border-border hover:bg-accent"
          : "bg-primary text-primary-foreground hover:bg-primary/90"
      }`}
    >
      {children}
    </button>
  );
}

export function AccountMenu({
  account: { user, offline },
}: {
  readonly account: Extract<AccountState, { status: "signed-in" }>;
}) {
  const name = user.name ?? user.email ?? "Utente";
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Account: ${name}`}
        className="mt-auto flex size-9 items-center justify-center rounded-full border border-border text-muted-foreground outline-none [-webkit-app-region:no-drag] hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <UserIcon aria-hidden className="size-4" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="right" align="end" sideOffset={8} className="z-50">
          <Menu.Popup className="min-w-52 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
            <div className="mb-1 border-b border-border px-2 pt-1 pb-2">
              <p className="font-medium">{name}</p>
              {user.email && user.email !== name ? (
                <p className="text-xs text-muted-foreground">{user.email}</p>
              ) : null}
              {offline ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Ruoli non aggiornati: sono quelli dell'ultimo collegamento.
                </p>
              ) : null}
            </div>
            <Menu.Item
              onClick={signOut}
              className="cursor-default rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
            >
              Esci
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
