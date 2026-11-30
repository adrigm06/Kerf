# AI assistant

The AI assistant is an optional feature that explains what a file or folder is and whether
it looks safe to remove. It is **off by default**: with it disabled, Disk Manager behaves
exactly as before and makes no automatic network calls. Loading models, testing the
connection and asking a question are explicit user actions.

The assistant works with one active **provider profile**. A profile describes the provider
kind, base URL, authentication, model, and (for OpenCode) the model plan. Profiles can point
at OpenCode, any OpenAI-compatible API, the OpenAI Responses API, or a local Ollama/LM Studio
server. All HTTP is performed by Rust (`reqwest`); the webview never calls a provider and
never receives an API key.

## Setup

1. Open **Settings → AI assistant**. The default configuration contains an **OpenCode**
   profile; choose it in the **Provider** dropdown, or choose **Add provider** and pick a
   preset.
2. For a hosted provider, paste its API key and choose **Save key**. OpenCode keys start with
   `oc_sk_`. Local providers (Ollama, LM Studio) need no key.
3. Choose **Load models**, then select a model. If discovery is unavailable, type the model
   ID in the manual field and choose **Use model**. For OpenCode, prefer the loaded list so
   the profile records whether the model is pay-as-you-go or Go.
4. Tick the consent checkbox. It names the selected provider; path redaction is enabled by
   default and can be turned off.
5. Choose **Test connection** to verify the key, model and endpoint.
6. Enable the assistant with the switch.

The switch stays disabled until consent is recorded, a model is selected and, for keyed
providers, a key is saved. The consent checkbox is the only gate; there is no payload
preview. The **Provider** dropdown switches the active profile; **Add provider**, **Edit**
and **Delete** manage profiles. Removing a key clears that profile's cached models, selected
model and model plan, and turns the assistant off when that profile was active.

## Provider profiles

A profile exposes these fields (stored configuration plus two public-only flags):

| Field | Meaning |
| --- | --- |
| `id` | Stable profile id; `opencode` is reserved for the OpenCode profile. |
| `name` | Display name used in Settings, the details panel (`Uses <name>`) and the answer footer (`<name> · <model>`). |
| `kind` | `open_code`, `open_ai_compatible` or `open_ai_responses`. |
| `baseUrl` | Endpoint root; normalized without a trailing slash. |
| `auth` | `bearer`, `api_key` or `none`. |
| `model` | Selected model id, or `null`. |
| `modelPlan` | OpenCode only: `opencode` (pay-as-you-go) or `opencode-go`. |
| `models` | Cached chat models returned by the last discovery. |
| `modelsFetchedAt` | Unix timestamp of the last discovery; internal cache metadata. |
| `isLocal` | Set for localhost/private-LAN endpoints or when the Local/LAN box is ticked; informational in the UI. |
| `hasKey` | Public only: whether a credential exists for the profile. |
| `keyHint` | Public only: masked key prefix/suffix, never the key. |

Provider kinds:

| Kind | Requests | Authentication | Typical use |
| --- | --- | --- | --- |
| `open_code` | `POST` plan-specific OpenCode chat endpoint; Console/inference model discovery | Bearer | OpenCode pay-as-you-go and Go in one profile |
| `open_ai_compatible` | `POST {baseUrl}/chat/completions`; `GET {baseUrl}/models` | Bearer, `api-key` header or none | OpenAI, OpenRouter, DeepSeek, Groq, Mistral, xAI, Ollama, LM Studio, custom endpoints |
| `open_ai_responses` | `POST {baseUrl}/responses`; `GET {baseUrl}/models` | Bearer, `api-key` header or none | OpenAI Codex/Responses preset |

The add-provider dialog offers these presets; they only fill the form. Most fields can be
edited afterwards; the OpenCode endpoint, authentication and profile id are fixed.

| Preset | Kind | Base URL | Auth |
| --- | --- | --- | --- |
| OpenCode (pay-as-you-go + Go) | `open_code` | `https://opencode.ai/inference` | Bearer |
| OpenAI | `open_ai_compatible` | `https://api.openai.com/v1` | Bearer |
| OpenAI Codex / Responses | `open_ai_responses` | `https://api.openai.com/v1` | Bearer |
| OpenRouter | `open_ai_compatible` | `https://openrouter.ai/api/v1` | Bearer |
| DeepSeek | `open_ai_compatible` | `https://api.deepseek.com/v1` | Bearer |
| Groq | `open_ai_compatible` | `https://api.groq.com/openai/v1` | Bearer |
| Mistral | `open_ai_compatible` | `https://api.mistral.ai/v1` | Bearer |
| xAI (Grok) | `open_ai_compatible` | `https://api.x.ai/v1` | Bearer |
| Ollama (local) | `open_ai_compatible` | `http://localhost:11434/v1` | None |
| LM Studio (local) | `open_ai_compatible` | `http://localhost:1234/v1` | None |
| Custom OpenAI-compatible | `open_ai_compatible` | — | Bearer |

The Ollama and LM Studio presets set `auth: none` and `isLocal: true`; no credential is
sent. OpenCode is special: only one OpenCode profile can exist, its id is always `opencode`,
and the profile stores `https://opencode.ai/inference`; the chat URL is chosen from
`modelPlan`.

| Plan | Chat endpoint |
| --- | --- |
| `opencode` | `https://opencode.ai/inference/openai/v1/chat/completions` |
| `opencode-go` | `https://opencode.ai/inference/go/openai/v1/chat/completions` |

Generic providers use `POST {baseUrl}/chat/completions` with `messages`, `stream: false` and
an optional token limit. The Responses kind uses `POST {baseUrl}/responses` with `input`,
`max_output_tokens` when a limit is set, and `store: false`; it parses `output_text` or
`output[].content[].text`. The Codex/Responses preset requires an OpenAI API key;
ChatGPT/Codex subscription sign-in (OAuth) is **not** supported.

Authentication headers:

| `auth` | Header |
| --- | --- |
| `bearer` | `Authorization: Bearer <key>` |
| `api_key` | `api-key: <key>` |
| `none` | No credential header |

### URL rules

Remote providers must use HTTPS. HTTP is accepted only for `localhost`, `127.0.0.1`, `::1`,
`*.local`, and private LAN ranges (`10/8`, `172.16/12`, `192.168/16`). A base URL without a
scheme is inferred as `https://` for remote hosts and `http://` for local hosts. The client
appends `/chat/completions`, `/responses` or `/models` without duplicating the matching
suffix; for model discovery, a trailing `/chat/completions` or `/responses` is removed before
`/models` is appended.

## Model discovery

**OpenCode.** Discovery tries `GET https://opencode.ai/console/api/v1/models`, a
provider-keyed object; only the `opencode` and `opencode-go` providers are flattened. If that
request fails or returns no models, it falls back to
`GET https://opencode.ai/inference/v1/models` and
`GET https://opencode.ai/inference/go/v1/models` (OpenAI list shape).

Models with a `type` other than `chat` are dropped (a missing `type` is treated as `chat`).
Models whose id ends in `-free` and zero-priced pay-as-you-go models are filtered out:
free-tier chat models only work inside OpenCode, and other clients receive HTTP 403.
Zero-priced Go models are kept because their cost is included in the subscription.

**Generic providers and Responses.** Discovery calls `GET {baseUrl}/models` with the
configured authentication and expects an OpenAI-style `data` array. Obvious non-chat IDs
(`embedding`, `tts`, `whisper`, `dall-e`, `moderation`, `transcribe`, `realtime`,
`audio-preview`) are filtered out. Context size comes from `limit.context` or
`context_length` when reported. If `/models` is unavailable or returns no chat models, the
UI keeps the manual model-ID field available and the profile accepts that ID.

The list is cached per profile in `ai.json` and returned inside the profile as `models`.
OpenCode model entries carry `provider: "opencode"` or `"opencode-go"`; generic entries carry
the profile id.

## Data sent

File metadata leaves the machine only when the assistant is enabled, consent is recorded,
and the user asks a question. The request contains a fixed system prompt, the user's
question and a metadata block for one item:

- name, path, kind (file or directory), logical size, category and modified time;
- file extension, file/dir counts, parent chain (up to 8 levels) and the 6 largest siblings;
- location flags (scan root, Windows, Program Files, AppData, Temp);
- smart group (kind, name, size) when the item belongs to one;
- the local risk level, reasons and signals;
- scan root and total scanned bytes.

The JSON context is capped at 6 KB; larger payloads are reduced to the item, local risk and
scan summary (then truncated if still larger). If **Redact my Windows user name** is on,
`C:\Users\<name>` becomes `C:\Users\<user>` in every path in the payload. File contents are
never read or sent. OpenCode chat requests (including the connection test) also carry a
random per-process `x-opencode-session` header; other providers do not receive it. It is not
tied to an account and does not carry conversation history.

Loading models sends the configured key (if any) to that provider but no file metadata.
Testing the connection sends a small fixed prompt ("Reply with the single word OK.") and no
file metadata. For a hosted provider these actions contact that provider only. The Ollama
and LM Studio presets use `auth: none`, so no key is sent to them.

## What is never sent

- File contents, previews or hashes.
- An API key to the frontend, to `settings.json` or to logs. It travels only in the
  configured authentication header to the selected provider.
- Any file metadata while the assistant is disabled or when no question is asked.
- Conversation history or previous answers; each request is self-contained.
- Metadata to a provider other than the active profile.

## Key storage and migration

Each provider key is stored in Windows Credential Manager through the `keyring` crate under
`ai-key:<provider-id>`. It is never returned to the frontend: about the key, the UI only
receives `hasKey` and a masked hint such as `oc_sk_…abcd`. Deleting a provider deletes its
credential; the last remaining profile cannot be deleted.

The first AI version stored one OpenCode key under the fixed account `opencode-api-key`.
That credential is still read as a fallback for the `opencode` profile. Saving a new OpenCode
key, or clearing it, removes the legacy entry. Other profiles never use it.

Non-secret configuration lives in `%APPDATA%\DiskManager\ai.json`:

```json
{
  "enabled": false,
  "consent": false,
  "redactPaths": true,
  "activeProvider": "opencode",
  "providers": [
    {
      "id": "opencode",
      "name": "OpenCode",
      "kind": "open_code",
      "baseUrl": "https://opencode.ai/inference",
      "auth": "bearer",
      "model": null,
      "modelPlan": null,
      "models": [],
      "modelsFetchedAt": null,
      "isLocal": false
    }
  ]
}
```

The default config always includes an OpenCode profile. Files written by the first AI
version have no `providers` key; on load they are migrated into that profile, preserving
`enabled`, `consent`, `redactPaths`, the selected `model`, `modelProvider` (as `modelPlan`)
and the cached `models`.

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
`providerName`, `cached` and `localRisk`. Local enforcement runs after parsing and can only
move the verdict towards more caution.

## Caching

Answers are cached in memory for the lifetime of the process, bounded to 128 entries and
evicted in insertion order. The key includes the prompt version, provider id, provider kind,
base URL, model, model plan, mode, question, path, size, modified time, local risk level and
the full metadata context. A repeated identical request returns the cached answer with
`cached: true`. The cache is not persisted and is cleared when the configuration or a key
changes.

## Privacy

- Local by default. The assistant is opt-in, off by default, and never runs in the background.
- Only file metadata is sent, only to the active provider, and only when the user asks.
- The Ollama/LM Studio presets keep metadata on the user's machine or LAN and use no key.
- Paths can be redacted before sending.
- Keys are stored per profile in Windows Credential Manager and never reach the webview,
  application logs or `settings.json`.
- No telemetry and no automatic uploads.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The enable switch stays disabled | Consent, a model or a keyed provider's key is missing. | Tick the notice, select a model and save the key (local providers need no key). |
| HTTP 401 | The provider rejected the key. | Re-enter the key for that profile, save it and test again. |
| HTTP 403 | The key cannot use the selected model, or OpenCode rejected a free-tier model. | Select a paid/available model; OpenCode free models are filtered from the list. |
| HTTP 404 | The model or endpoint was not found. | Check the model ID and base URL, including any `/v1` segment. |
| HTTP 429 | Rate limit or quota reached. | Wait and retry, or check the provider account. |
| HTTP 5xx | Provider server error. | Retry later; try another model if it persists. |
| No models | Discovery is unavailable or returned no chat models. | Type the model ID manually, or check the key and provider plan. |
| HTTP URL rejected | A remote base URL uses `http://`. | Use `https://`; HTTP is only for localhost and private LAN addresses. |
| Local server unreachable | Ollama/LM Studio is not running or the port is wrong. | Start the server, load a model, and check the base URL. |
| Credential Manager error | Windows Credential Manager is locked or blocked by policy. | Unlock it, verify the policy and retry. |
| Codex sign-in fails | ChatGPT/Codex subscription OAuth is not supported. | Create an OpenAI API key and use the Codex/Responses preset with that key. |

## Limitations

- Answers are metadata-only guesses; the model can be wrong.
- No streaming, chat history, tool calling or file upload.
- No subscription OAuth, Azure-native `api-version` path or bundled model. The
  Codex/Responses preset uses an OpenAI API key.
- Local models require a separately installed OpenAI-compatible server and adequate
  hardware; quality and latency depend on the model.
- Free-tier OpenCode models are unavailable outside OpenCode.
- API usage is billed by the selected provider to the user's account.
- The Recycle Bin is finite; moving items does not guarantee immediate space reclamation.
- The AI cannot override local safety rules; it can only add context.

## Why not a bundled local model?

A bundled model would add hundreds of megabytes to a roughly 7 MB application and require a
CPU/GPU runtime, model downloads and updates. Local servers are supported instead: Ollama, LM
Studio or any OpenAI-compatible server on localhost or the LAN can be added as a keyless
profile. The Rust client stays behind the `src-tauri/src/ai/` modules, and the app remains
small; the server is installed and managed separately.

## Commands and DTOs

| Command | Args | Returns |
| --- | --- | --- |
| `get_ai_config` | — | `AiConfigPublic` |
| `save_ai_config` | `{ input }` | `AiConfigPublic` |
| `save_ai_provider` | `{ input }` | `AiConfigPublic` |
| `delete_ai_provider` | `{ providerId }` | `AiConfigPublic` |
| `clear_ai_key` | `{ providerId }` | `AiConfigPublic` |
| `list_ai_models` | `{ providerId? }` | `AiModel[]` |
| `test_ai_connection` | `{ providerId? }` | `AiTestResult` |
| `ask_ai` | `{ nodeId, question?, mode }` | `AiAnswer` |

`providerId` defaults to the active profile. Modes: `explain`, `delete_advice` and `custom`.
`question` is used with `custom` and can accompany the other modes.

```ts
type AiProviderKind = 'open_code' | 'open_ai_compatible' | 'open_ai_responses';
type AiAuthKind = 'bearer' | 'api_key' | 'none';

interface AiModel {
  id: string;
  name: string;
  provider: string;        // OpenCode plan or the provider profile id
  context: number | null;
  free: boolean;
}

interface AiProvider {
  id: string;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  auth: AiAuthKind;
  model: string | null;
  modelPlan: string | null; // OpenCode only: 'opencode' | 'opencode-go'
  models: AiModel[];
  isLocal: boolean;
  hasKey: boolean;
  keyHint: string | null;   // masked, e.g. "oc_sk_…abcd"
}

interface AiConfigPublic {
  enabled: boolean;
  consent: boolean;
  redactPaths: boolean;
  activeProvider: string;
  providers: AiProvider[];
}

interface AiConfigInput {
  enabled: boolean;
  consent: boolean;
  redactPaths: boolean;
  activeProvider: string;
}

interface AiProviderInput {
  id?: string | null;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  auth: AiAuthKind;
  model?: string | null;
  modelPlan?: string | null;
  isLocal: boolean;
  apiKey?: string | null;   // write-only; never returned
}

interface AiAnswer {
  verdict: 'safe' | 'caution' | 'risky' | 'unknown';
  confidence: number;      // 0..1
  purpose: string;
  explanation: string;
  evidence: string[];
  suggestedAction: string;
  model: string;
  providerName: string;
  cached: boolean;
  localRisk: 'safe' | 'caution' | 'risky' | 'unknown';
}

interface AiTestResult {
  ok: boolean;
  providerName: string;
  model: string;
  latencyMs: number;
  message: string;
}
```

The full wire contract is in [API.md](API.md).
