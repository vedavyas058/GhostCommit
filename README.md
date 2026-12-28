# GhostCommit

GhostCommit turns a bug report or feature request into a reviewable change across files. Use the hosted browser workbench for GitHub, the terminal for a local checkout, or the desktop app for offline AI, recordings and test replays.

## Hosted app

Follow the website in this repository’s About section. **Try sample → Scan all files → Draft repairs** works without credentials. The sample has two repairable JavaScript / TypeScript mistakes and a frontend request to compare with its backend handler.

1. Choose **Connect GitHub**. Sign in on GitHub and follow the link to create a short-lived [fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens). Grant access only to the projects you want. Choose Contents read for analysis, read and write for commits. Never paste a password.
2. Choose a repository and branch. The app reads the file list at one commit. **Scan all files** reads eligible text from GitHub, up to 2,500 files and 24 MB. GitHub API limits and tree truncation may reduce coverage. Static checks include JS/TS syntax, selected logic patterns, API method mismatches, JSON and text rules. No project scripts run in the browser.
3. Select up to 24 existing files. Use **View & edit** for manual changes or **Draft repairs** for supported rules. For natural-language requests, choose **AI key**, enter your own [Gemini API key](https://aistudio.google.com/apikey) and choose a compatible model. Review the selected paths before sending source to Google. Provider terms, usage limits and charges apply. Refine the request and choose **Revise with AI** or discard the draft.
4. Inspect every diff. Choose a new branch or direct commit and explicitly approve the destination. The app rechecks the base commit and requests a non-forced Git update. Repository permissions and branch rules still apply. Run real project tests locally before merging.

The browser calls GitHub and Google directly. Credentials live in memory. Reload or sign out to clear the session. Revoke tokens with the provider when finished. Only use a trusted deployment or your own build. Exclusion rules and credential patterns can miss sensitive data. Check your selection carefully. No application server receives project code or runs untrusted repositories.

## Terminal

Install Git, Python 3.12 and Node.js 20 or later. The basic scanner and rules use the standard Python library and npm dependencies. Run from the GhostCommit folder. Substitute your own target directory for ../my-app.

```sh
npm ci
python ghostcommit.py scan ../my-app
python ghostcommit.py fix ../my-app
python ghostcommit.py fix ../my-app --apply
python ghostcommit.py fix ../my-app 'Replace "Confirmd" with "Confirmed" across all files' --commit
```

On Windows, use `./ghostcommit.cmd` in place of `python ghostcommit.py`. **fix** defaults to a preview. **--apply** and **--commit** ask you to type the action after showing the diff. Neither publishes. Pass **--file** repeatedly to select files. **--test unittest**, **--test pytest**, **--test node** and **--test npm** run code with your permissions, so use them only on trusted Git checkouts. Use the desktop setup below to install Qwen for **scan --deep** and custom fix or feature requests.

## Build the public site

Run `npm ci`, `npm run check`, and `npm run build:hosted`. Publish only the generated **dist** directory. Use the same build on Render Static Sites and Vercel. There are no deployment secrets. Keep **app.py** on localhost. The desktop app has filesystem access and is designed for a single local user.

For a browser integration test with Chrome and simulated provider responses, run `node tests/hosted-ui.cjs` after building. The test intercepts network traffic and checks that changing destinations cancels approval and a stale branch prevents writes.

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

## Test and publish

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
npm test
python -m unittest discover -s tests -v
node tests/approval-ui.cjs
```

The final browser check needs the running app and replaces all API calls with mock responses. The backend tests cover multi-file edits, partial-write rollback, stale files, import diagnostics, a model retry fixture, approval expiry, fork routing and direct commits with a pinned head. Live model performance varies by CPU.

The public [ecommerce-api pull request](https://github.com/vedavyas058/ecommerce-api/pull/1) demonstrates one reviewed change across three files. Codex prepared that patch. GhostCommit ran the original and candidate HTTP tests and published the approved branch. Four of eight tests passed on the original route with the shared test setup. All eight passed on the proposed route and on a fresh checkout of the branch. This measures one fix. It is not an accuracy benchmark for the model.

## Third-party software

Upstream sources include [Qwen2.5 Coder 1.5B Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF), [llama.cpp](https://github.com/ggml-org/llama.cpp), [Vosk](https://alphacephei.com/vosk/models), [ast-grep](https://github.com/ast-grep/ast-grep), [Tesseract.js](https://github.com/naptha/tesseract.js), [Playwright](https://github.com/microsoft/playwright) and [Inter](https://github.com/rsms/inter). See the upstream packages for their licenses. Keep dependencies, private source, downloaded models and history out of any public portfolio repository.
