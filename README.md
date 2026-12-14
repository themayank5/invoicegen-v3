# InvoiceGen

GST invoicing in the browser, built with Angular 22. The data stays in CSV files in a folder on the user's own computer.

| Part | Folder | What it is |
|---|---|---|
| App | `src/` | The invoicing app |
| Website | `projects/site/` | Home, pricing and policy pages, prerendered as static files |
| Shared files | `public/` | Fonts, icons, the "How to use" guide, the Hindi dictionary and the sample data download |
| Documents | `docs/` | Feature list, test report and GST research |

## Commands

```bash
npm install          # once
npm start            # the app, http://localhost:4200
npm run start:site   # the website, http://localhost:4320
npm test             # tests for both
npm run build        # builds into dist/web and dist/site
npm run build:pages  # what GitHub Pages serves, into dist/pages
```

Every push to `main` is tested, built and published by `.github/workflows/deploy.yml`: the website at
https://themayank5.github.io/invoicegen-v3/ and the app under `app/`.

The website's "Try it for free" button expects the app on port 4317 during development, so to use both together start the app with `npm start -- --port 4317`.

The app needs Chrome or Edge on a computer, because it saves to a folder.
