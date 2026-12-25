# Modifiche ai file di T3 Code

Questo progetto è un fork non ufficiale di [T3 Code](https://github.com/pingdotgg/t3code). Il nostro codice sta in `packages/org-client`; qui sono elencati gli unici file di T3 Code che modifichiamo.

| File                                  | Modifica                            | Motivo                                                  |
| ------------------------------------- | ----------------------------------- | ------------------------------------------------------- |
| `apps/web/src/AppRoot.tsx`            | `OrgShell` avvolge `RouterProvider` | Monta il selettore di ruolo attorno all'app             |
| `apps/web/src/index.css`              | Una riga `@source`                  | Genera gli stili usati dal nostro pacchetto             |
| `apps/web/package.json`               | Dipendenza `@rolegate/client`       | Collega il pacchetto                                    |
| `scripts/lib/third-party-licenses.ts` | Prefisso `@rolegate/`               | Non tratta il nostro codice come libreria di terzi      |
| `pnpm-lock.yaml`                      | Generato                            | Da rigenerare con `pnpm install`, non correggere a mano |
| `apps/web/src/routeTree.gen.ts`       | Generato                            | Si aggiorna avviando il web                             |

File nuovi nelle cartelle di T3 Code:

- `apps/web/src/routes/_chat.org.tsx`: pagina `/org`.
- `apps/web/src/orgSeams.test.ts` e `apps/web/src/AppRoot.browser.test.tsx`: verificano gli agganci dopo ogni allineamento.

Da T3 Code usiamo anche i link `/new?prompt=…`, le pagine `/issues` e `/pull-requests`, i colori del tema e la variabile `--desktop-window-controls-inset`.
