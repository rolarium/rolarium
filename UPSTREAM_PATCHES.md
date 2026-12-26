# Modifiche ai file di T3 Code

Questo progetto è un fork non ufficiale di [T3 Code](https://github.com/pingdotgg/t3code). Il nostro codice sta in `packages/org-*`; qui sono elencati gli unici file di T3 Code che modifichiamo.

Release di partenza: `v0.1.18`.

| File                                  | Modifica                                    | Motivo                                                  |
| ------------------------------------- | ------------------------------------------- | ------------------------------------------------------- |
| `apps/web/src/AppRoot.tsx`            | `OrgShell` avvolge `RouterProvider`         | Monta il selettore di ruolo attorno all'app             |
| `apps/web/src/index.css`              | Una riga `@source`                          | Genera gli stili usati dal nostro pacchetto             |
| `apps/web/package.json`               | Dipendenza `@rolegate/client`               | Collega il pacchetto                                    |
| `apps/desktop/src/main.ts`            | Import e chiamata di `startCompanyAccount`  | Accesso al server aziendale                             |
| `apps/desktop/src/preload.ts`         | Import e chiamata di `exposeCompanyAccount` | Passa alla finestra utente e ruoli, mai il token        |
| `scripts/lib/third-party-licenses.ts` | Prefisso `@rolegate/`                       | Non tratta il nostro codice come libreria di terzi      |
| `pnpm-lock.yaml`                      | Generato                                    | Da rigenerare con `pnpm install`, non correggere a mano |
| `apps/web/src/routeTree.gen.ts`       | Generato                                    | Si aggiorna avviando il web                             |

File nuovi nelle cartelle di T3 Code:

- `apps/web/src/routes/_chat.org.tsx`: pagina `/org`.
- `apps/web/src/orgSeams.test.ts`: verifica gli agganci dopo ogni allineamento.
- `apps/web/src/AppRoot.browser.test.tsx`: verifica il cambio di ruolo nel browser.
- `apps/web/src/AppRoot.account.browser.test.tsx`: verifica accesso e ruoli assegnati.
- `.github/workflows/org-upstream-patches.yml`: esegue il controllo qui sotto.
- `UPSTREAM_PATCHES.md`: questo elenco.

Da T3 Code usiamo anche i link `/new?prompt=…`, la scrittura `$nome` per le skill, le pagine `/issues` e `/pull-requests`, i colori del tema e la variabile `--desktop-window-controls-inset`.

## Controllo

Questo comando confronta l'ultimo commit con la release di partenza, scaricata da T3 Code. Fallisce se una differenza non è in elenco o se una voce non serve più:

```bash
node packages/org-tools/src/check-upstream-patches.ts
```

Quando allinei il fork a una nuova release, uniscila con merge e aggiorna qui la release di partenza nella stessa pull request.

Una release può aggiungere workflow, che su GitHub nascono attivi. Subito dopo il merge, elenca quelli attivi: deve restare solo `org-upstream-patches.yml`.

```bash
gh workflow list -R rolegate/client
```

Disabilita gli altri con `gh workflow disable <id> -R rolegate/client`.
