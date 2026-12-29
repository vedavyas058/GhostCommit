# GhostCommit

GhostCommit turns a bug report or feature request into a reviewable change across files. Use the hosted browser workbench for GitHub, the terminal for a local checkout, or the desktop app for offline AI, recordings and test replays.

[Open GhostCommit](https://ghostcommit.vercel.app) · [Render mirror](https://ghostcommit-rw4s.onrender.com) · [Terminal](#terminal) · [Desktop setup](#rebuild-from-source-on-windows-x64) · [Deployment](#deploy-your-own-copy)

**Start with GitHub.** Sign in, pick a repository and describe a change. Choose **Scan & draft** to get a tested proposal, **Find issues** to review the code first, or **Run tests & repair** to start from a failing project. The default AI runs on the deployment. No local server, model download or Gemini key is required.

## Features

| Capability | Browser | Terminal | Windows desktop |
| --- | --- | --- | --- |
| Source | Public repositories and projects granted to the GitHub App | Local project directory | Local path, GitHub, ZIP and built-in demo |
| GitHub access | Sign in with GitHub and select repositories | Uses local Git only | GitHub CLI sign-in and issue picker |
| Scanning | Static checks and request-to-handler hints | Full local scanner, JSON output and optional deep AI review | Repository scan, code explorer, import graph and deep AI review |
| Repairs | Automatic Qwen and Gemini routing, file selection, rules and manual edits | Rules, exact replacements and local Qwen | Rules, exact replacements and local Qwen |
| Requested features | Update files or request new source files by path | `--feature` | Edit or create files in feature mode |
| Review | Diff, revisions, discard, destination-specific approval | Diff, diagnostics and typed confirmation | Per-file review, typed feedback, test evidence and patch download |
| Testing | Real repository commands in isolated servers, failure-driven AI repair and retesting | Trusted test runners in temporary directories | Trusted test runners and sample browser replays |
| Publication | New branch or direct commit on GitHub | Apply or commit locally | Local apply, local commit, GitHub branch, pull request, direct commit and eligible forks |
| Voice and video | — | — | Local voice transcription and browser OCR |

## Hosted app

### Sign in without creating a token

1. Open [GhostCommit](https://ghostcommit.vercel.app) and select **Sign in with GitHub**. The Render mirror continues sign-in on Vercel. GitHub handles passwords, passkeys and any two-factor checks.
2. On first use, authorize **GhostCommit Workbench**. Open **Manage access → Choose repositories on GitHub** to [install the GitHub App](https://github.com/apps/ghostcommit-workbench/installations/new). Select **Only select repositories** and choose the projects you want. The app requests read-only metadata and read/write repository contents. Organizations may require an owner’s approval.
3. Return to GhostCommit and select **Refresh**. The prompt appears immediately. The picker combines public projects owned by your account, repositories visible to your sign-in and connected GitHub App installations. It fetches additional pages automatically. A single connected project is selected by default. Choose any other project from the list. The default branch is used unless you choose **Manage access → Advanced**. GitHub enforces each user's own permissions.
4. Use **Sign out & clear** in the repository picker when finished. To change or remove repository permissions, visit [installed GitHub Apps](https://github.com/settings/installations). Manage account authorization under [GitHub applications](https://github.com/settings/applications).

Each person signs in with their own account and controls access to their own projects. GitHub’s **Danger zone** lets you temporarily suspend or uninstall the app. Leave **Only select repositories** enabled for narrower access. Other public repositories are readable. Signing in to GhostCommit does not grant write access to them. GitHub sign-in is required. Public projects without installation access appear as **View only**. Use **Manage repository access** to include the projects where you want to commit, then refresh and reopen the project. Unselected private repositories stay hidden.

### Ask for a change

- **Find issues** scans eligible source and shows static findings before any AI request. Leave the box empty or ask for a review. After entering an edit request, **Find issues first** runs the same scan. Findings can include false positives.
- **Scan & draft** scans the repository and ranks files by the request, named functions, paths and scan results. It selects relevant files or excerpts and sends them, your request and relevant prior proposals to the hosted model. Review the selected paths above the findings. For precise control, open **Choose files or edit by hand**. You can also use **Draft repairs** for supported mistakes and **View & edit** for manual changes.
- To introduce a source file, include a path in the prompt, for example “Create src/welcome.ts with an exported function that greets a customer by name.” Up to four requested paths can be added. Hidden paths, existing paths, incomplete repository trees and certain deployment, dependency and script names are blocked for creation. Work in an initialized repository.
- **Revise draft** uses feedback typed into the same prompt. **Discard draft** drops the proposal. No code is published during scanning or inference. Once server checks pass, read every changed line, inspect the test coverage and choose a destination. A new branch is the default. **Direct commit** updates the branch you opened. Check the box naming the exact destination and select **Commit to …**. Changing destinations clears approval. The app rechecks the starting revision and requests a non-forced Git update. It shows a commit link after publication.

### Run repository tests and repair failures

1. Sign in with GitHub and choose a connected project you can write to or one of your own public projects. Only connected projects with write permission can publish. Use **Run tests & repair** with a blank prompt to check the current revision. If you already have a draft, the button checks that draft. You can also type “Run the tests and fix failures” or describe a change. New drafts automatically enter verification, including manual edits.
2. Keep this tab open. The browser coordinates the attempts. The server checks the GitHub revision and overlays the draft on a fresh copy inside an isolated [Vercel Sandbox](https://vercel.com/docs/sandbox). Expand each run to see the commands, exit codes, time and log excerpts.
3. When a test fails, GhostCommit uses the output, changed paths and request to identify a likely implementation file. The selected model receives a focused excerpt and a filtered failure report. Each retry can revise one implementation file while retaining other changes. Recognized test and configuration files are excluded from automatic repairs.
4. The runner repeats the original test commands in a fresh machine after each repair. It stops on success, a repeated patch, unavailable evidence, a setup error or **two AI repairs**. Stop cancels further attempts. A running machine may take until its timeout to exit.
5. Approval stays locked on failed or incomplete checks. A pass is tied to the repository, branch, revision and exact patch. Changing the draft requires new checks. If there are no remaining edits, there is nothing to commit. Review the diff and approve the destination yourself. A pass only covers the commands shown. Keep required CI checks and branch protections on GitHub.

#### Which tests run

- **Node.js** uses the root `npm test` script first. Without a root script the runner detects npm workspaces, up to eight independent test packages or conventional Node test files. Dependencies require a compatible public npm lockfile (version 2 or later). Installation uses `npm ci --ignore-scripts`.
- **Python** uses pytest or unittest discovery based on the project. It can install public wheels from simple `requirements.txt` entries. It also detects standalone `check_module.py` checks next to `module.py`. With a root npm suite, separate Python discovery runs for pytest, a Python project manifest or a Python change without a matching module check. The report flags additional Python test files when discovery is omitted.
- **Boundaries** include ten commands per attempt, 75 seconds per install, 105 seconds per test command and 205 seconds per machine. A test request accepts up to 24 changed files and 3.5 MB of JSON. The server allows 12 searches or checks per user per ten minutes per running instance. Large builds, private packages, browser installations, network-dependent fixtures and services needing credentials may require your own CI. Unsupported suites, manifest edits and setup errors can block publication.
- **Data flow** uses a GitHub archive of the selected revision. The server filters common credential paths, dotenv files, local dependencies and unsupported links. Dependency installation receives manifests and registry access. The runner turns off outbound access before uploading the remaining checkout and executing repository scripts. No GitHub token or application secrets are supplied to the test commands. Only test code you trust. Committed credentials can still appear in source or output, and filtering is imperfect.

### How the hosted AI works

Qwen2.5 Coder 1.5B Instruct runs inside the Vercel function on CPU. The browser reads files directly from GitHub. The function verifies your GitHub App session with GitHub, then hands only the request and selected source data to the model. It reuses model weights and disposes of each request’s inference context. The model has no GitHub credentials or write tools. Proposed replacements must match the original code uniquely and must not overlap. The browser also checks against the complete originals before constructing the diff.

On writable projects and your own public projects with GitHub App sign-in, scans above 160 eligible files or 24 MB search a revision-pinned GitHub archive. Search ranks paths, identifiers, source matches and common errors. Up to 60 files within 5 MB go through the browser’s deeper static checks. The report distinguishes search coverage from those checks. A 12,001-file synthetic test exercises retrieval near the end of a project. The model receives a much smaller selection.

Archive limits are 64 MB compressed, 200 MB expanded, 60,000 entries and 16 MB per stored file. Source indexing accepts up to 512 KB per file. Direct browser scans use a 24 MB budget and can consume one GitHub request per uncached file. Binary data, common dependency folders and sensitive filenames are filtered. GitHub can truncate large trees. Static checks include JavaScript and TypeScript syntax, selected control-flow and async mistakes, literal client and server routes, Python patterns, SQL comparisons, JSON, YAML, markup and merge markers.

Hosted Qwen targets focused changes. Automatic selection typically uses up to five files, with a 16,000-character request limit including earlier drafts, a 6,144-token context and up to 1,024 generated tokens. Requests can take several minutes. The function allows one active generation and up to six requests per GitHub user per ten minutes **per running instance**. This limit resets on cold starts and is not a shared quota across instances. Hosting allowances still apply. Specify the function, expected behavior and examples for best results.

**Automatic model selection** uses hosted Qwen for focused edits. When the deployment has a Gemini key, public multi-file and integration requests can use Gemini 3.1 Flash-Lite. Public project requests can send selected source, prompts and filtered test failures to Google. Private projects stay on the hosted Qwen path. The server rejects edits that fail validation and tries the other available provider. After a test failure, the repair step prefers the alternate provider when available. The review identifies the model used. This is a routing rule, not a guarantee of correctness. Run your CI and inspect the patch.

**For deployment owners** set `GEMINI_API_KEY` in Vercel as a Production Secret and redeploy to enable Gemini. Use a restricted key with quotas. End users never supply this value. Never put credentials in a Git commit, browser bundle or client-side configuration. A GitHub Actions secret is only available to the workflows that explicitly use it. The hosted function reads its own server environment. Without the server key, the app continues with Qwen.

### Handling secrets

Use environment variable names in requests. Never paste a password, sign-in code, private key or token into prompts, code or commit messages. The review highlights common new environment variable references. Set their values in the **target project’s** server-side hosting settings. GhostCommit does not provision credentials for other applications. Git ignores local `.env*` files in this project. Ignoring a file cannot undo a past secret leak. Rotate exposed values. Check every diff because the filters cannot recognize every credential.

### Try a real draft

The [order policy](examples/orders/policy.py) already checks for pending orders after the [original fix](https://github.com/vedavyas058/GhostCommit/pull/1). Open an authorized copy of this project and enter the following request.

> Update can_cancel to accept pending orders regardless of capitalization. Keep rejecting shipped and delivered orders.

Check that the diff preserves the original behavior for lowercase inputs. The [independent checks](examples/orders/check_policy.py) cover lowercase pending, shipped and delivered orders. Run additional mixed-case tests in a trusted checkout before merging. A model can suggest incorrect changes or return no usable patch.

In a live test on `7b9d66a`, a deliberately broken, uncommitted draft inverted the cancellation rule. All 14 Node tests passed while all three order cases failed. Hosted Qwen used the failure output and the request for case-insensitive matching to correct the implementation. The first retry passed both commands, including all three order cases. The approval box stayed unchecked and the test draft was never published.

During a live test on revision `5c871cf`, GitHub sign-in opened the repository picker and prompt. GhostCommit scanned 62 indexed files, selected the order policy and its checks, then proposed one changed line in the policy. A second request created a TypeScript greeting function in a draft. The two proposals passed eight status checks and three greeting checks in a separate validation step. Neither test draft was committed. These two cases illustrate the workflow. They do not measure general model accuracy.

## Terminal

Install Git, Python 3.12 and Node.js 20 or later. The basic scanner and rule-based repairs use the Python standard library and npm dependencies. Start in the directory where you want to clone GhostCommit.

```sh
git clone https://github.com/vedavyas058/GhostCommit.git
cd GhostCommit
npm ci
python ghostcommit.py --help
python ghostcommit.py scan examples/orders
python ghostcommit.py scan ../my-app --json
python ghostcommit.py fix ../my-app
```

Replace `../my-app` with a local project path. In PowerShell, `.\ghostcommit.cmd` can replace `python ghostcommit.py`. Use quotes around paths containing spaces. Run from the GhostCommit directory and target a separate project or an example subdirectory.

| Command or flag | What it does |
| --- | --- |
| `scan PATH` | Show file counts, skipped paths, locations and findings |
| `scan PATH --json` | Write structured results to standard output |
| `scan PATH --deep` | Review indexed sections with the installed local model |
| `fix PATH` | Preview repairs for recognized rules, with model fallback when available |
| `fix PATH "request"` | Describe the bug and expected behavior, including examples |
| `--feature` | Request a feature instead of a repair |
| `--file PATH` | Select one project-relative path. Repeat for multiple files |
| `--test node`, `--test npm`, `--test unittest`, `--test pytest` | Run the selected trusted test command on baseline and candidate copies |
| `--apply` | Show a diff, then require the word `apply` before writing |
| `--commit` | Show a diff, then require the word `commit` before creating a local Git commit |
| `bridge` | Start the optional desktop companion on 127.0.0.1 port 5181. Stop with Ctrl+C |

These commands assume a trusted checkout with the matching files and dependencies installed.

```sh
python ghostcommit.py fix ../my-app 'Replace "Confirmd" with "Confirmed" across all files' --apply
python ghostcommit.py fix ../my-app "Correct the empty cart state" --file src/cart.ts --file src/Cart.tsx --test npm
python ghostcommit.py fix ../my-app "Add a clear cart button" --feature --file src/Cart.tsx --commit
python ghostcommit.py scan ../my-app --deep
python ghostcommit.py bridge
```

A plain `fix` is a preview. Each invocation prepares a fresh proposal. The terminal never pushes to GitHub. Exit code 0 indicates completion, 1 covers cancellation or a setup error and 2 indicates a blocked change or failed candidate suite. Real test commands require a clean tracked Git checkout and run with your account permissions. Only use trusted code.

## Deploy your own copy

1. Build the frontend with `npm ci`, `npm run check` and `npm run build:hosted`. Use Vercel’s **Other** framework preset with the included `vercel.json` and Fluid compute. Deploy `api`, `runner`, `cloud`, `hosted`, `web`, `scripts`, `package.json`, `package-lock.json` and `vercel.json`. Enable `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` for older projects. Vercel installs pinned Linux CPU dependencies and downloads the checksum-verified 1.12 GB model at build time. Set `GHOSTCOMMIT_SMOKE=1` at build time to test a synthetic edit. Use Node 24 and enable Vercel Sandbox access for the project. The SDK uses the deployment’s identity. Monitor sandbox usage and spending limits. Keep local history, credentials, private source and `.runtime` out of uploads.
2. [Register a GitHub App](https://github.com/settings/apps/new) for your own HTTPS domain. Use the domain root with a trailing slash as the OAuth callback. Disable webhooks. Set the installation setup URL to the root with `?installed=1`. Grant contents read/write and metadata read. Choose public installation if other accounts should be able to install it.
3. Set `GHOSTCOMMIT_ORIGIN` to your HTTPS origin without a trailing slash at build time and in the function environment. Store `GHOSTCOMMIT_GITHUB` as a **sensitive production variable** containing one JSON object with string fields `client_id`, `client_secret` and `slug`. Never commit that value, expose it in a build define or include it in a screenshot. Redeploy after configuration.
4. For a Render mirror, publish `dist` with the same origin setting and build command `npm ci && npm run build:hosted`. Authentication continues on the canonical Vercel deployment. Only add an origin to the local companion allowlist in `engine/bridge.py` if you control and trust it.

OAuth uses a random state, PKCE and a ten-minute secure HttpOnly cookie. The Vercel function exchanges the authorization code, discards refresh credentials and supports revocation on sign-out. The browser keeps the GitHub user token in tab memory. Only the server can read the Gemini key. The app token is sent to GitHub and to GhostCommit’s same-origin functions for session checks, archive retrieval and sign-out. Reloading clears local state. The browser fetches selected blobs from GitHub. Server tests and large scans also download the revision archive. Check files for secrets before sharing code with any model. Filename and credential filters cannot catch everything.

### Troubleshooting

- **Empty project list** — check the installation, repository selection and organization approval. Refresh access after changing permissions.
- **Sign-in expired** — restart the login in the same browser with cookies enabled. Avoid starting several logins in parallel.
- **Blocked commit or changed branch** — reopen the latest revision, review a fresh diff and use a new branch if direct updates are protected. Check GitHub before retrying a write after a network error.
- **Hosted AI busy or unavailable** — wait and retry with a smaller task. For self-hosting, check that the model checksum passed and the draft function was deployed with the Linux inference dependencies.
- **Approval locked** — expand the failed command. If dependencies or test discovery failed, correct the project setup and reopen the project. For an unsupported environment, run your own CI. Passing tests only establish the behavior they cover.

## Windows desktop app

Double-click **Start GhostCommit.cmd** and open [GhostCommit](http://127.0.0.1:5178/). The launcher reuses the existing server. Use Chrome or Edge. Google Chrome is needed for the sample browser tests.

### Try it in five minutes

1. Open **GitHub**. Your active GitHub CLI account appears at the top. Use **Sign in with GitHub** if necessary. Complete the GitHub CLI prompts in the separate window and approve access in your browser. Return to the app and click **Refresh** if needed. Keep device codes private. Switching accounts changes the CLI account on this computer.
2. Select **Open** on a repository you can access, or enter an owner and repository. **Issues** loads recent open issues. Selecting one creates an editable draft. Review the issue text before using it. To run your own tests, use **Repositories → Add repository → Local path** on a trusted Git checkout with dependencies already installed.
3. Search **Code explorer** for a behavior such as `validate product price`. Inspect the highlighted lines, routes, symbols, imports, dependents and linked test files. Select files and choose **Draft with … selected**, or leave the selection to GhostCommit in **New investigation**.
4. Choose **Fix a bug** or **Add or change a feature**. Give expected behavior and an example. **Choose files** lets you specify up to 24 paths, mix edits and creations, and add per-file instructions. **Voice** captures up to 45 seconds of English speech locally. **Attach video** accepts a browser-readable clip up to 250 MB and reads text from four frames. Review the transcript or OCR before submitting.
5. Inspect every file in **Changes**. Open **Change impact** for related files. **Refine request** brings back the original request, extracted text, file choices and instructions for a new attempt. A failed proposal doesn't change source files.

For a demonstration without GitHub, click **Cart total stays the same** in the sample store. The replay removes an $80 bag item and checks that the total drops from $140 to $60. Switch to feature mode and try **Add a Clear bag button** to check the empty state. **Fresh sample** makes a new disposable demo repository.

### Example requests

- In orders.py, allow pending orders to be cancelled. Check can_cancel('pending') = true and can_cancel('shipped') = false.
- Replace "Confirmd" with "Confirmed" across all files.
- In src/cart.ts, add a clearCart function that empties the list. In src/CartView.tsx, call it from a keyboard-accessible Clear cart button. The total should become zero.
- Create src/discount.ts. Export a named function discount(price, percent) that rejects percentages outside 0–100.

Use project-relative paths. Quoted replacements spanning multiple files replace matching text throughout the selected files. Review the full diff for other matches. Separate file instructions help with larger changes.

## Review a draft in your own words

Each pending proposal lists the files it would change, the reason for each edit, and the checks that ran. A draft stays in memory and local review history until you approve an action. The feedback box accepts typed corrections. Press **Enter** to send or **Shift + Enter** for another line.

- Try `Change "Reusable bottle" to "Water bottle"` to update wording introduced in the previous draft. Quoted replacements operate on matching text in the proposed files. Review every match.
- In a multi-file review, type `Leave src/config.ts unchanged` to exclude that file and retain the other proposed edits.
- Describe a different behavior and give a concrete example. The local model uses the earlier proposal as context and prepares a new diff against the original source.
- Type `No thanks` or click **Reject proposal** to close a draft. A follow-up such as “No, use a different label” is treated as a revision.

The original draft stays in history. A revision or rejection withdraws its approval and prevents applying or publishing that version. The replacement is checked again and needs separate approval. Rerun any repository tests you need on that version. A new proposal can still fail or misunderstand a request.

## Desktop tests and publication

**Run repository tests** is available on unapplied proposals in a local Git checkout. It compares disposable copies of the tracked files before and after the proposed edits. Choose Node's test runner, npm test, Python unittest or pytest. Supply dependencies in advance. New recognized test files and a repaired empty root package manifest can be shared by both copies. The UI lists shared paths. Untracked files and dotenv files are excluded.

**Only run code you trust.** The runner uses your Windows permissions with access to files and the network. Temporary copies reduce accidental edits to the working tree. They provide no operating-system isolation. Read the project scripts, dependencies and generated code first. An imported archive cannot run repository tests. Use a trusted checkout for that workflow.

| Result | How to interpret it |
| --- | --- |
| Verified | A targeted check or test command failed on the original and passed on the proposal. Inspect what it actually tested. |
| Needs review | Parsing succeeded or the checks did not establish a before-and-after improvement. |
| Failed checks | A failed repository command or blocking diagnostic prevents application and publication. |
| No patch | GhostCommit could not prepare a usable proposal. Use Refine report. |

**Full patch** downloads the combined diff. **Apply only** writes the reviewed files. **Apply & commit** groups the changes in one local commit, requires a clean tracked tree and Git identity, and checks the original files and revision first. Local commits skip hooks. If your workflow requires hooks or signing, apply the files and use your normal Git client.

**Review GitHub push** checks the signed-in account, repository, default branch, base revision and original source. Publishing uses the saved proposal and is separate from a local commit. Choose a mode.

| Mode | Effect after approval |
| --- | --- |
| New branch | Creates one commit on a new ghostcommit/ branch. |
| New branch and pull request | Also opens a pull request against the default branch. It does not merge it. |
| Default branch · direct commit | Updates the default branch immediately after you type the exact owner/repository@branch destination and explicitly approve. Requires write access. Branch protections can refuse it. |

For public projects without push access, GhostCommit can propose a fork and pull request where permitted. Check the precise target before approving. The approval expires in ten minutes, works once and is invalidated when a new preview or test replaces it. The app rechecks the plan before writing. Direct updates pin the expected branch head. Publishing sends entire changed files and may trigger CI or deployment. Check GitHub before retrying an interrupted write. A fork, branch or commit may already exist.

No passwords or tokens belong in reports. GitHub CLI manages credentials. Review its [login and storage behavior](https://cli.github.com/manual/gh_auth_login). If needed, run the following from PowerShell in the installed directory.

```powershell
.\.runtime\github\bin\gh.exe auth login --hostname github.com --git-protocol https --web
```

## How it works

- **Python and FastAPI** coordinate a local SQLite history, source indexing, inference, application checks, tests and publication.
- **React and TypeScript** provide the review UI. Vosk handles speech on the loopback server. Tesseract reads sampled video frames in the browser.
- **Rust through ast-grep**, Python AST and TypeScript inspect code structures. The explorer follows local imports, CommonJS references and a subset of Python imports. It estimates impact through transitive dependents and flags potential test gaps. Dynamic imports, package aliases, route prefixes and integration coverage can be missed.
- **Repository scan** reports the project areas, skipped paths, code logic, API calls and supported behavior examples found in tests. **Review all files** optionally sends overlapping sections to the local model, which rechecks source quotes and candidate issues with related excerpts. Large projects may take hours. You can stop after a section. A hypothesis still needs a real test.
- **Planning and retrieval** use symbols, filenames and neighboring files. The desktop planner can select up to 12 of 18 ranked candidates. Explicit selections support 24 files. Automatic repairs prioritize known rules and may otherwise propose one focused change.
- **Local inference** uses Qwen2.5 Coder 1.5B with a 12,288-token context. Each generated edit covers a single range of up to 120 source lines with up to 8,500 replacement characters. Actual output depends on the model and token budget. The engine can retry after diagnostics or failed examples.
- **Verification** includes browser tests for sample scenarios and a restricted evaluator for simple Python and JavaScript / TypeScript return values, conditions and string operations. It checks multiple examples from the request and recognized assertions. Passing only covers the examples shown. Consult the project test suite before committing.
- **Limits** include 2,500 indexed files, 24 MB overall, 512 KB per file and 24 MB per downloaded archive. Direct desktop edits cover JS, JSX, MJS, CJS, TS, TSX, Python, HTML, CSS and package.json. Other formats get selected text or configuration checks. Generated outputs, dependencies and likely credential files are skipped. Desktop GitHub snapshots use the default branch.
- **Privacy**. Keep .local private. It contains imported source, sample repositories, evidence and history.db with requests, source versions, diffs and test logs. Delete run clears a history entry and its images. Imported source folders and any changes already made remain. The app is intended for one user on localhost.

## Rebuild from source on Windows x64

Install Python 3.12, Node.js 20+, Git and Chrome. Run the following in the source directory.

```text
npm ci --ignore-scripts
npm run check
npm run build
python -m pip install --target .packages -r requirements.txt
python setup.py
python launcher.py
```

Setup downloads pinned GitHub CLI, llama.cpp, Qwen and Vosk artifacts and checks their hashes. Allow about 1.3 GB for downloads. The source ZIP omits generated builds, models, dependencies, personal repositories and local history. The installed copy includes the runtimes. For a foreground server, run `python app.py` instead of the launcher. To stop a background instance, verify the app.py process against .local/server.pid in Task Manager. Restart after editing Python. Rebuild after editing TypeScript or CSS.

## Validation

```text
npm run check
npm test
npm run build
npm run build:hosted
node tests/hosted-ui.cjs
python -m unittest discover -s tests -v
node tests/approval-ui.cjs
```

The hosted browser test intercepts provider traffic and checks automatic file selection, review-only scans, credential filtering, the sign-in requirement, read-only public projects, server-side model routing, a failed test followed by an AI repair and retest, blocked stale updates and a simulated direct commit. Runner tests cover archive limits and paths, command selection, isolated installation, redaction, stale patches, retry limits and test preservation. Cloud tests cover authentication, request limits, file creation, context selection and rejected model output. OAuth unit tests check state, origin, the PKCE exchange and sign-out. The final desktop browser check needs the running app and replaces API calls with test responses. The Python tests cover multi-file edits, partial-write rollback, stale files, import diagnostics, model retries, approval expiry, fork routing and direct commits with a pinned head. The order walkthrough above is a separate live-model exercise. Performance varies by CPU.

The public [ecommerce-api pull request](https://github.com/vedavyas058/ecommerce-api/pull/1) demonstrates one reviewed change across three files. Codex prepared that patch. GhostCommit ran the original and candidate HTTP tests and published the approved branch. Four of eight tests passed on the original route with the shared test setup. All eight passed on the proposed route and on a fresh checkout of the branch. This measures one fix. It is not an accuracy benchmark for the model.

## Third-party software

Upstream sources include [Qwen2.5 Coder 1.5B Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF), [llama.cpp](https://github.com/ggml-org/llama.cpp), [node-llama-cpp](https://github.com/withcatai/node-llama-cpp), [Vosk](https://alphacephei.com/vosk/models), [ast-grep](https://github.com/ast-grep/ast-grep), [Tesseract.js](https://github.com/naptha/tesseract.js), [Playwright](https://github.com/microsoft/playwright) and [Inter](https://github.com/rsms/inter). See the upstream packages for their licenses. Keep dependencies, private source, downloaded models and history out of any public portfolio repository.
