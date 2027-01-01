# Modifiche ai file di T3 Code

Rolarium è un fork non ufficiale di [T3 Code](https://github.com/pingdotgg/t3code). Il nostro codice sta in `packages/org-*`; qui sono elencati gli unici file di T3 Code che modifichiamo. Una voce che finisce con `/` vale per tutta la cartella.

Il nome "T3 Code" resta nei file di T3 Code: `packages/org-brand` lo sostituisce durante la compilazione, traduzioni comprese. Lo stesso vale per il comando `t3`, che da noi si chiama `rolarium`. Non correggerlo a mano. I test di T3 Code vedono il nome originale.

Allo stesso modo `packages/org-brand/src/identity.ts` sostituisce ciò che distingue la nostra app da T3 Code sullo stesso computer (identificativi, cartelle, link) e i servizi di T3, e nasconde l'app per telefono e gli installer di T3 Code, che non applicano i ruoli. Un test fallisce se T3 Code sposta uno di questi testi o ne aggiunge altri.

Release di partenza: `v0.1.18`.

| File                                                              | Modifica                                                                       | Motivo                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `README.md`                                                       | Riscritto                                                                      | Presenta Rolarium e dichiara che non è ufficiale        |
| `assets/`                                                         | Icone, logo e istruzioni nostri; tolti i progetti di Icon Composer             | Il marchio di T3 Code non si può usare in un fork       |
| `package.json`                                                    | `register.ts` nei comandi `dev`, `dist:desktop`; `icons:export`, `dist:server` | Nome e cartelle di Rolarium; genera le nostre icone     |
| `apps/web/public/`                                                | Icone di sviluppo e `manifest.webmanifest`                                     | Nome e icona dell'app web                               |
| `apps/web/vite.config.ts`                                         | `brandPlugin` e `APP_NAME` nel titolo                                          | Mostra Rolarium al posto di T3 Code                     |
| `apps/server/vite.config.ts`                                      | `brandPlugin` e `rename`                                                       | Come sopra, nel server                                  |
| `apps/server/scripts/dev.ts`                                      | `--import` di `register.ts`                                                    | Come sopra, nel server in sviluppo                      |
| `apps/desktop/vite.config.ts`                                     | `brandPlugin` in ogni bundle, `--import` di `register.ts`                      | Come sopra, nel desktop                                 |
| `apps/desktop/package.json`                                       | `--import` di `register.ts` in `start`                                         | Come sopra, nell'avvio del desktop                      |
| `apps/web/src/components/T3Wordmark.tsx`                          | Riquadro del nostro segno                                                      | Logo dentro l'app                                       |
| `apps/web/src/components/t3WordmarkPath.ts`                       | Il nostro segno                                                                | Logo dentro l'app                                       |
| `apps/web/src/components/wrapped/scene.ts`                        | Misure del nostro segno                                                        | Logo nel riepilogo annuale                              |
| `apps/web/src/components/sidebar/SidebarChrome.tsx`               | "Rolarium" accanto al segno                                                    | Il nome era diviso tra logo e testo                     |
| `apps/web/src/components/ui/standalone-page.tsx`                  | "Rolarium" accanto al segno                                                    | Il nome era diviso tra logo e testo                     |
| `apps/web/src/AppRoot.tsx`                                        | `OrgShell` avvolge `RouterProvider`                                            | Monta il selettore di ruolo attorno all'app             |
| `apps/web/src/index.css`                                          | Una riga `@source`                                                             | Genera gli stili usati dal nostro pacchetto             |
| `apps/web/package.json`                                           | Dipendenze `@rolarium/*`                                                       | Collega il pacchetto                                    |
| `apps/desktop/resources/`                                         | Nome, segno e scheda per Linux                                                 | Installer con il nostro nome                            |
| `apps/desktop/src/app/DesktopManagedPolicy.ts`                    | `withoutT3Services`                                                            | Niente aggiornamenti di T3 Code                         |
| `apps/server/src/policy/ManagedPolicy.ts`                         | `withoutT3Services`                                                            | Niente dati d'uso a T3 e aggiornamenti di T3 Code       |
| `apps/desktop/src/main.ts`                                        | Import e chiamata di `startCompanyAccount`                                     | Accesso al server aziendale                             |
| `apps/desktop/src/preload.ts`                                     | Import e chiamata di `exposeCompanyAccount`                                    | Passa alla finestra utente e ruoli, mai il token        |
| `apps/web/src/state/server.ts`                                    | Passa `roleLimitsAtom` alle configurazioni                                     | Mostra solo ciò che il ruolo permette                   |
| `packages/client-runtime/src/state/server.ts`                     | Opzione `limitConfigAtom`                                                      | Un solo punto da cui passano tutte le configurazioni    |
| `apps/server/src/server.ts`                                       | Aggiunge `OrgAccountHttp.layer`                                                | Accesso al server aziendale dal browser                 |
| `apps/server/src/orchestration-v2/RuntimePolicy.ts`               | `applyRoleLimits` e `noteDestination` a ogni turno                             | Provider e autonomia del ruolo; chi riceve i documenti  |
| `apps/server/src/orchestration-v2/ProviderTurnStartService.ts`    | `RuntimePolicyRoleError` diventa un errore di permesso                         | Spiega in chat perché il turno non parte e non riprova  |
| `apps/server/src/orchestration-v2/Adapters/ClaudeAdapter.ts`      | Ruolo in prompt, hook, allegati, accesso, chiave e nostro server MCP           | Istruzioni, strumenti, documenti e gateway con Claude   |
| `apps/server/src/orchestration-v2/Adapters/ClaudeAdapter.test.ts` | Un test                                                                        | Verifica i limiti con Claude                            |
| `apps/server/src/terminal/Manager.ts`                             | `resolveOrgTerminal` prima di avviare un terminale                             | Nei nostri terminali parte Claude Code, non una shell   |
| `apps/server/src/terminal/Manager.test.ts`                        | Un test                                                                        | Verifica che non parta mai una shell                    |
| `apps/server/src/provider/ClaudeProvider.ts`                      | `claudeAccessEnvironment` nella verifica di Claude                             | Mostra lo stato del gateway, non del login personale    |
| `apps/server/src/textGeneration/ClaudeTextGeneration.ts`          | `claudeAccessEnvironment` e `claudeAccessSettings`                             | Titoli e testi brevi passano dal gateway                |
| `apps/server/src/mcp/resolveAgentTools.ts`                        | Filtra i server MCP e aggiunge `projectServerFor`                              | Solo i server del ruolo, e quello del passaggio         |
| `apps/server/src/mcp/mcpGatewayPolicy.ts`                         | Passa `thread.id`                                                              | Riconosce la chat di un passaggio                       |
| `apps/server/src/orchestration-v2/ProviderSessionManager.ts`      | Passa `thread.id`                                                              | Come sopra                                              |
| `apps/server/src/textGeneration/TextGeneration.ts`                | Filtra provider, immagini e guide                                              | Titoli e testi brevi solo con provider ammessi          |
| `packages/provider-core/src/server/failure.ts`                    | Un caso, `DocumentRefusedError`                                                | Spiega in chat perché un allegato è bloccato            |
| `packages/provider-core/src/server/ProviderAdapter.ts`            | Campo `role`                                                                   | Porta il ruolo agli agenti                              |
| `packages/provider-core/src/server/runtimeInstructions.ts`        | Aggiunge `roleInstructions`                                                    | Istruzioni del ruolo                                    |
| `packages/provider-copilot/src/server/adapter.ts`                 | Hook, controllo dei messaggi e nostro server MCP                               | Strumenti e documenti con Copilot                       |
| `packages/provider-copilot/src/server/adapter.test.ts`            | Un test                                                                        | Verifica i limiti con Copilot                           |
| `apps/server/src/orchestration-v2/ContextHandoffService.ts`       | `ensureMayMove` prima di trasferire una cronologia                             | La conversazione resta con il suo agente                |
| `apps/server/src/orchestration-v2/ContextHandoffService.test.ts`  | Un test                                                                        | Verifica il blocco dei trasferimenti                    |
| `packages/provider-opencode/src/server/driver.ts`                 | Con il server aziendale: versione verificata, nessun server esterno            | Il plugin funziona solo dove è stato provato            |
| `packages/provider-opencode/src/server/v2/OpenCode2Server.ts`     | `openCodeEnvironment` all'avvio, riavvio se cambia l'elenco                    | Avvia OpenCode con il nostro plugin e i soli modelli    |
| `packages/provider-opencode/src/server/v2/adapter.ts`             | `guardSession` e `refuseMessage` a ogni messaggio                              | Ruolo, servizio e documenti con OpenCode                |
| `packages/provider-opencode/src/server/v2/textGeneration.ts`      | `writingModel`, `refuseWriting` e `guardSession`                               | Titoli e testi brevi con un modello del ruolo           |
| `apps/desktop/src/backend/DesktopBackendConfiguration.ts`         | Due variabili inoltrate a WSL                                                  | I limiti valgono anche lì                               |
| `scripts/lib/third-party-licenses.ts`                             | Prefisso `@rolarium/`                                                          | Non tratta il nostro codice come libreria di terzi      |
| `pnpm-lock.yaml`                                                  | Generato                                                                       | Da rigenerare con `pnpm install`, non correggere a mano |
| `apps/web/src/routeTree.gen.ts`                                   | Generato                                                                       | Si aggiorna avviando il web                             |

File nuovi nelle cartelle di T3 Code:

- `apps/web/src/routes/_chat.org.tsx`: pagina `/org`.
- `apps/web/src/useOpenStep.ts`: apre la chat di un passaggio di workflow o di un'attività, nel suo repository.
- `apps/web/src/routes/_chat.claude-code.tsx`: pagina `/claude-code`.
- `apps/web/src/components/OrgClaudeTerminal.tsx`: schermata con il Claude Code originale.
- `apps/server/src/orgClaudeTerminal.ts`: decide che cosa avvia un terminale.
- `apps/web/src/orgSeams.test.ts`: verifica gli agganci dopo ogni allineamento.
- `apps/web/src/AppRoot.browser.test.tsx`: verifica il cambio di ruolo nel browser.
- `apps/web/src/AppRoot.account.browser.test.tsx`: verifica accesso e ruoli assegnati.
- `apps/web/src/state/roleLimits.ts`: applica alla UI i limiti del ruolo attivo.
- `apps/web/src/state/roleLimits.test.ts`: verifica che la UI non offra altro.
- `apps/server/src/orgAccountHttp.ts`: rotte `/api/rolarium/account` e `/api/rolarium/workflows`, protette dalla sessione di T3 Code.
- `apps/server/src/orgRoleLimits.test.ts`: verifica gli agganci dei limiti nel server.
- `.github/workflows/org-upstream-patches.yml`: esegue il controllo qui sotto.
- `UPSTREAM_PATCHES.md`: questo elenco.

Da T3 Code usiamo anche i link `/new?prompt=…`, anche con `repo`, la scrittura `$nome` per le skill, l'avviso di T3 Code per i limiti di un amministratore (`managedPolicy`), le pagine `/issues` e `/pull-requests`, i colori del tema e la variabile `--desktop-window-controls-inset`.

## Controllo

Questo comando confronta l'ultimo commit con la release di partenza, scaricata da T3 Code. Fallisce se una differenza non è in elenco o se una voce non serve più:

```bash
node packages/org-tools/src/check-upstream-patches.ts
```

## Allineamento

Questo comando cerca l'ultima release stabile di T3 Code. Se è nuova, apre una pull request con il merge e aggiorna qui la release di partenza. In caso di conflitti la pull request è una bozza che li elenca. Non unisce mai da solo e non tocca la cartella in cui lavori:

```bash
node packages/org-tools/src/align-upstream.ts
```

Con `--dry-run` mostra solo i conflitti.

Una release può aggiungere workflow, che su GitHub nascono attivi. Subito dopo il merge, elenca quelli attivi: deve restare solo `org-upstream-patches.yml`.

```bash
gh workflow list -R rolarium/rolarium
```

Disabilita gli altri con `gh workflow disable <id> -R rolarium/rolarium`.
