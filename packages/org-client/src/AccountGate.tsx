import { Menu } from "@base-ui/react/menu";
import { InfoIcon, UserIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cancelSignIn, type ClientAccount, signIn, signOut, signsInHere } from "./account";
import type { AccountState } from "./accountContract";

/** Takes the place of the app while nobody with a role is signed in. */
export function AccountGate({ account }: { readonly account: ClientAccount }) {
  return (
    <main className="flex h-dvh w-full flex-col items-center justify-center bg-background px-6 text-foreground [-webkit-app-region:drag]">
      <div className="flex w-full max-w-sm flex-col items-start gap-4 [-webkit-app-region:no-drag]">
        <img src="/icon-192x192.png" alt="Rolarium" className="size-12" />
        <GateContent account={account} />
        <div className="mt-6 border-t border-border pt-4">
          <Credit />
        </div>
      </div>
    </main>
  );
}

/** T3 Code asks forks to state plainly that they are unofficial. */
function Credit() {
  return (
    <p className="text-xs text-muted-foreground">
      Rolarium is an unofficial project based on the{" "}
      <a
        href="https://github.com/pingdotgg/t3code"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2"
      >
        T3 Code
      </a>{" "}
      source code. It is not affiliated with, endorsed by or maintained by T3 Tools, Inc.
    </p>
  );
}

function GateContent({ account }: { readonly account: ClientAccount }) {
  switch (account.status) {
    case "signed-out":
      return (
        <>
          <Heading title="Sign in">
            Use your company account.{signsInHere ? "" : " Your browser will open."}
          </Heading>
          {account.message ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {account.message}
            </p>
          ) : null}
          <GateButton onClick={signIn}>
            {signsInHere ? "Sign in" : "Sign in with your browser"}
          </GateButton>
        </>
      );
    case "signing-in":
      return (
        <>
          <Heading title={signsInHere ? "Signing in" : "Finish signing in in your browser"}>
            {signsInHere
              ? "If you interrupted it, start again."
              : "When you are done, you come back here automatically."}
          </Heading>
          <div className="flex gap-3">
            <GateButton onClick={signIn}>
              {signsInHere ? "Start again" : "Open the browser again"}
            </GateButton>
            <GateButton secondary onClick={cancelSignIn}>
              Cancel
            </GateButton>
          </div>
        </>
      );
    case "signed-in":
      return (
        <>
          <Heading title="You do not have a role yet">
            You are signed in as {account.user.email ?? account.user.name ?? "user"}. Ask an
            administrator to assign you a role: the app updates by itself.
          </Heading>
          <GateButton secondary onClick={signOut}>
            Sign out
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
  account,
}: {
  readonly account: Extract<AccountState, { status: "signed-in" }>;
}) {
  const { user, offline } = account;
  const name = user.name ?? user.email ?? "User";
  return (
    <RailMenu label={`Account: ${name}`} icon={<UserIcon aria-hidden className="size-4" />}>
      <div className="mb-1 border-b border-border px-2 pt-1 pb-2">
        <p className="font-medium">{name}</p>
        {user.email && user.email !== name ? (
          <p className="text-xs text-muted-foreground">{user.email}</p>
        ) : null}
        {offline ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Roles may be out of date: these are from the last connection.
          </p>
        ) : null}
      </div>
      <Menu.Item
        onClick={signOut}
        className="cursor-default rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
      >
        Sign out
      </Menu.Item>
      <div className="mt-1 max-w-64 border-t border-border px-2 pt-2 pb-1">
        <Credit />
      </div>
    </RailMenu>
  );
}

/** Without a company server there is no account, but the credit must still be somewhere. */
export function AboutMenu() {
  return (
    <RailMenu label="About Rolarium" icon={<InfoIcon aria-hidden className="size-4" />}>
      <div className="max-w-64 px-2 py-1">
        <Credit />
      </div>
    </RailMenu>
  );
}

function RailMenu({
  label,
  icon,
  children,
}: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        className="mt-auto flex size-9 items-center justify-center rounded-full border border-border text-muted-foreground outline-none [-webkit-app-region:no-drag] hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {icon}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="right" align="end" sideOffset={8} className="z-50">
          <Menu.Popup className="min-w-52 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
