# Internet Offline (IOL)

A local experiment: can a model make an explorable, fictional page **inspired by** a website address, without fetching the website? IOL is not a browser, mirror, or archive. It does not verify what the real site contains. The simulation can invent details.

## Try it in 30 seconds

Requires Node.js 22 or newer. There are no npm dependencies.

```sh
npm start
```

Open **http://127.0.0.1:3000** and select **Try the built-in fictional field station**. Follow the field guide link and return to the station. The sample uses fixed content and does not need Ollama or network access. To restrict the whole server to this sample, set `IOL_DEMO=1` before starting it.

## Generate a simulation

1. Install and start [Ollama](https://ollama.com/download). Make its model available, for example with `ollama pull gpt-oss:20b`. This initial download requires a network connection and can be large.
2. Start IOL and enter a non-sensitive public website address.
3. Read the simulation label above the generated content. Links stay in IOL and request another simulation; no live site is opened.

| Setting | Default |
| --- | --- |
| `OLLAMA_MODEL` | `gpt-oss:20b` |
| `OLLAMA_URL` | `http://127.0.0.1:11434/api/chat` (loopback only) |
| `PORT` | `3000` |
| `IOL_CACHE_DIR` | `cache/` |
| `IOL_DEMO` | Off; set to `1` for fixture-only mode |

IOL listens only on `127.0.0.1` and targets a local Ollama instance. Use a locally installed model, not an Ollama cloud model, for offline operation. Requests are sent to that configured backend. Do not enter passwords, private URLs, access tokens, or personal data. Keep this development server local; it is not intended for public hosting.

### How it works

Address → local model → validated structured page → escaped HTML → browser. IOL renders the model’s text through a fixed template rather than executing model-generated HTML or scripts. It never passes forms or generated images through to the browser. Valid HTTP(S) navigation is routed back into the simulator. The cache stores structured page text keyed by address, model, and backend; delete the local `cache/` directory to reset the default cache. Previous raw HTML cache entries are not used.

### Verification

Run `npm test` to exercise the fixture, navigation, cache, and defensive input handling against a mock local backend. No model download is needed for tests. If the real model cannot generate a page, check that Ollama is running and that the selected model is available.

No open-source license is currently granted. All rights reserved.
