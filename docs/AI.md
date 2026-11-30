# AI assistant

The AI assistant is an optional feature that explains what a file or folder is and whether
it looks safe to remove. It is **off by default**: with it disabled, Disk Manager behaves
exactly as before and makes no automatic network calls. Loading models, testing the
connection and asking a question are explicit user actions.

The assistant uses OpenCode Console models. All HTTP is performed by Rust (`reqwest`); the
webview never calls OpenCode and never receives the API key.

## Setup

1. Create an OpenCode Console API key (`oc_sk_...`) on a pay-as-you-go or Go account.
2. Open **Settings → AI assistant**, paste the key and choose **Save key**.
3. Choose **Load models**, then select a model.
4. Tick the consent checkbox. Path redaction is enabled by default and can be turned off.
5. Choose **Test connection** to verify the key, model and endpoint.
6. Enable the assistant with the switch.

The switch stays disabled until a key is saved, a model is selected and consent is ticked.
The consent checkbox is the only gate; there is no payload preview. Removing the key clears
the cached model list and turns the assistant off.

## Models and endpoints

| Provider | Plan | Chat endpoint |
| --- | --- | --- |
| `opencode` | Pay-as-you-go | `https://opencode.ai/inference/openai/v1/chat/completions` |
| `opencode-go` | Go | `https://opencode.ai/inference/go/openai/v1/chat/completions` |

Requests use `Authorization: Bearer <key>` and `x-opencode-session: ses_...`.

**Load models** tries the endpoints in this order:

1. `GET https://opencode.ai/console/api/v1/models`. The response is a provider-keyed
   object; only the `opencode` and `opencode-go` providers are flattened.
2. If that request fails or returns no models, `GET https://opencode.ai/inference/v1/models`
   and `GET https://opencode.ai/inference/go/v1/models` (OpenAI list shape).

Models with a `type` other than `chat` are dropped (a missing `type` is treated as `chat`).
Models whose id ends in `-free`, and zero-priced pay-as-you-go models such as Big Pickle, are
filtered out: free-tier chat models only work inside OpenCode, and other clients receive HTTP
403. Zero-priced Go models are kept because their cost is included in the subscription.

The list is cached in `ai.json` with a `modelsFetchedAt` timestamp and returned to the UI as
`AiConfigPublic.models`. The selected model's provider chooses the chat endpoint.

## Data sent

File metadata leaves the machine only when the assistant is enabled, consent is recorded,
and the user asks a question. The request contains a fixed system prompt, the user's question
and a metadata block for one item:

- name, path, kind (file or directory), logical size, category and modified time;
- file extension, parent chain (up to 8 levels) and the 6 largest siblings;
- smart group (kind, name, size) when the item belongs to one;
- the local risk level, reasons and signals;
- scan root and total scanned bytes.

If **Redact my Windows user name** is on, `C:\Users\<name>` becomes `C:\Users\<user>` in
every path in the payload. File contents are never read or sent. Loading models and testing
the connection send the API key to OpenCode but no file metadata.

## What is never sent

- File contents, previews or hashes.
- The API key to the frontend, to `settings.json` or to logs. It travels only in the
  `Authorization` header to OpenCode.
- Any file metadata while the assistant is disabled or when no question is asked.
- Conversation history or previous answers; each request is self-contained.

## Key storage

The API key is stored in Windows Credential Manager through the `keyring` crate. It is never
returned to the frontend: about the key, the UI only receives `hasKey` and a masked hint such
as `oc_sk_…abcd`.

Non-secret configuration lives in `%APPDATA%\DiskManager\ai.json`:

```json
{
  "enabled": false,
  "consent": false,
  "model": null,
  "modelProvider": null,
  "redactPaths": true,
  "models": [],
  "modelsFetchedAt": null
}
```

## Safety model

The local risk engine (`crates/disk-core/src/risk.rs`) runs before and after the model. It is
pure and deterministic for a given input (the recency rule reads the current clock), performs
no filesystem I/O, and returns one of four levels:

| Level | Meaning |
| --- | --- |
| `safe` | Known disposable or regenerable content: Temp, browser caches, build outputs. |
| `caution` | User data, AppData, version-control metadata, game data, installers, recent files. |
| `risky` | Windows, Program Files, ProgramData\Microsoft, drivers, boot/recovery data, the scan root. |
| `unknown` | No rule matched; the item needs review. |

The engine checks Windows/Program Files/AppData/Temp paths, system files, extensions, smart
groups, recency, installers and caches. It is covered by 24 unit tests.

**Safety invariant:** the final verdict is never more optimistic than the local assessment.

- Local `risky` forces `risky`, with confidence at least 0.9.
- Local `caution` with an AI `safe` verdict becomes `caution`, with confidence at least 0.7.
- Local `unknown` with an AI `safe` verdict becomes `caution`, with confidence at most 0.6.

The AI is advisory only. The app never auto-deletes, and deletion still requires the normal
confirmation and only moves items to the Recycle Bin.

## Answer schema

The system prompt asks for strict JSON:

```json
{
  "verdict": "safe | caution | risky | unknown",
  "confidence": 0.0,
  "purpose": "one sentence",
  "explanation": "two to four sentences",
  "evidence": ["short reason"],
  "suggested_action": "one sentence"
}
```

The parser accepts fenced JSON and falls back to plain text, in which case the verdict is
`unknown` and the raw text becomes the explanation. The returned `AiAnswer` adds `model`,
`cached` and `localRisk`. Local enforcement runs after parsing and can only move the verdict
towards more caution.

## Caching

Answers are cached in memory for the lifetime of the process, bounded to 128 entries and
evicted in insertion order. The key includes the prompt version, model, provider, mode,
question, path, size, modified time, local risk level and the full metadata context. A
repeated identical request returns the cached answer with `cached: true`. The cache is not
persisted and is cleared when the configuration or key changes.

## Privacy

- Local by default. The assistant is opt-in, off by default, and never runs in the background.
- Only file metadata is sent, only to OpenCode, and only when the user asks.
- Paths can be redacted before sending.
- The key never reaches the webview, application logs or `settings.json`.
- No telemetry and no automatic uploads.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| HTTP 401 | OpenCode rejected the key. | Re-enter the `oc_sk_...` key, save it and test again. |
| HTTP 403 | The key cannot use the selected model; free-tier chat models only work inside OpenCode. | Select a paid model; free models are filtered from the list. |
| HTTP 429 | Rate limit reached. | Wait and retry. |
| HTTP 5xx | OpenCode server error. | Retry later. |
| No models | The key has no paid chat models, or both model-list endpoints failed. | Check the account plan and key, then load models again. |
| Credential Manager error | Windows Credential Manager is locked or blocked by policy. | Unlock it, verify the policy and retry. |

## Limitations

- Answers are metadata-only guesses; the model can be wrong.
- No streaming, conversation history, tool calling or file upload.
- Free-tier models are unavailable outside OpenCode.
- API usage is billed by OpenCode to the user's account.
- The Recycle Bin is finite; moving items does not guarantee immediate space reclamation.
- The AI cannot override local safety rules; it can only add context.

## Why not a local model?

This iteration supports OpenCode only. The Rust client is isolated behind the `src-tauri/src/ai/`
modules, so a local OpenAI-compatible provider can be added later behind the same command
contract with limited UI changes.

## Commands and DTOs

| Command | Args | Returns |
| --- | --- | --- |
| `get_ai_config` | — | `AiConfigPublic` |
| `save_ai_config` | `{ input }` | `AiConfigPublic` |
| `clear_ai_key` | — | `AiConfigPublic` |
| `list_ai_models` | — | `AiModel[]` |
| `test_ai_connection` | — | `AiTestResult` |
| `ask_ai` | `{ nodeId, question?, mode }` | `AiAnswer` |

Modes: `explain`, `delete_advice` and `custom`. `question` is used with `custom` and can
accompany the other modes.

```ts
interface AiModel {
  id: string;
  name: string;
  provider: string;        // "opencode" | "opencode-go"
  context: number | null;
  free: boolean;
}

interface AiConfigPublic {
  enabled: boolean;
  consent: boolean;
  hasKey: boolean;
  keyHint: string | null;  // masked, e.g. "oc_sk_…abcd"
  model: string | null;
  modelProvider: string | null;
  redactPaths: boolean;
  models: AiModel[];
}

interface AiAnswer {
  verdict: 'safe' | 'caution' | 'risky' | 'unknown';
  confidence: number;      // 0..1
  purpose: string;
  explanation: string;
  evidence: string[];
  suggestedAction: string;
  model: string;
  cached: boolean;
  localRisk: 'safe' | 'caution' | 'risky' | 'unknown';
}

interface AiTestResult {
  ok: boolean;
  model: string;
  latencyMs: number;
  message: string;
}
```

The full wire contract is in [API.md](API.md).
