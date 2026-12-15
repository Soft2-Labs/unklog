# unklog

[![npm version](https://img.shields.io/npm/v/unklog)](https://www.npmjs.com/package/unklog)
[![npm downloads](https://img.shields.io/npm/dm/unklog)](https://www.npmjs.com/package/unklog)
[![CI](https://github.com/Soft2-Labs/unklog/actions/workflows/ci.yml/badge.svg)](https://github.com/Soft2-Labs/unklog/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)

**A terminal tool that shows all of a pod's logs at a glance and tells you what's wrong and why.**

![unklog finding a crash-looping pod, an OOM kill and a failing readiness probe](docs/unklog-demo.gif)

Debugging a broken Kubernetes pod usually means a string of `kubectl logs`, `kubectl logs --previous`,
`kubectl describe` and `kubectl get events` calls, then reading through all of it. unklog puts every
container's logs and the pod's events on one screen, brings in the previous logs of containers that
restarted, and recognises common failures. It highlights the line that gave each one away and explains it.

## Install

**npm** (needs Node.js 22 or newer):

```sh
npm install -g unklog        # installs the commands unklog and unk
```

**Debian, Ubuntu** (apt; the package includes its own Node.js):

```sh
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://unklog.soft2.ai/gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/unklog.gpg
echo "deb [signed-by=/etc/apt/keyrings/unklog.gpg] https://unklog.soft2.ai/deb ./" | sudo tee /etc/apt/sources.list.d/unklog.list
sudo apt update && sudo apt install unklog
```

**Fedora, RHEL, Rocky, AlmaLinux** (dnf; the package includes its own Node.js):

```sh
sudo curl -fsSLo /etc/yum.repos.d/unklog.repo https://unklog.soft2.ai/unklog.repo
sudo dnf install unklog       # first install asks to trust the unklog signing key
```

Packages are signed: apt checks the repository signature, and dnf checks both the repository and
each package against the key at `https://unklog.soft2.ai/gpg.key`.

**kubectl plugin** ([Krew](https://krew.sigs.k8s.io); Linux, macOS, Windows):

```sh
kubectl krew index add soft2 https://github.com/Soft2-Labs/krew-index.git
kubectl krew install soft2/unklog    # then run it as kubectl unklog
```

Then `kubectl unklog completion kubectl` adds `kubectl unk` and Tab completion of pod names for
`kubectl unklog` and `kubectl unk` (Linux and macOS; needs kubectl's own completion, see below).

**Standalone executable** (Linux, macOS, Windows; nothing else to install): download the archive for
your system from the [latest release](https://github.com/Soft2-Labs/unklog/releases/latest), unpack it
and put `unklog` (`unklog.exe` on Windows) on your `PATH`:

```sh
# e.g. Linux x64; also linux-arm64, darwin-arm64 (Apple silicon), darwin-x64 and windows-x64 (.zip)
curl -fsSL https://github.com/Soft2-Labs/unklog/releases/download/v<version>/unklog-<version>-linux-x64.tar.gz | tar -xz
sudo install unklog-*-linux-x64/unklog /usr/local/bin/ && sudo ln -sf unklog /usr/local/bin/unk
```

Each archive has a `.sha256` file next to it. On macOS, a file downloaded with a browser is quarantined:
run `xattr -d com.apple.quarantine unklog` once, or download it with `curl`.

**Download**: `.deb` and `.rpm` files for amd64 and arm64 are attached to every
[GitHub release](https://github.com/Soft2-Labs/unklog/releases), e.g. `sudo apt install ./unklog_<version>_amd64.deb`.

## Usage

```sh
unklog api                  # pods whose name contains "api", in any namespace
unk -n prod api             # the same, only in namespace prod
unk deploy/api              # a deployment (also: sts/<name> for statefulsets)
unk --context staging api   # another kubeconfig context
unk --once deploy/api       # print what is wrong, then OK or NOK, and exit (for scripts and CI)
```

- **Finding the target.** The query is any part of the name. One match opens directly;
  several open a picker (unhealthy first, type to filter). An exact name always wins.
- **Namespaces.** Without `-n`, unklog searches every namespace in one request. If you
  may not list across the cluster, it searches each namespace you can read, or the
  namespace of your kubeconfig context.
- **Credentials** are found like kubectl finds them: `--kubeconfig`, then `$KUBECONFIG`,
  then `~/.kube/config`, then the in-cluster service account.

**Tab completion** of pod names (`deploy/`, `sts/` and their names too), namespaces, contexts and flags:

```sh
source <(unklog completion bash)        # in ~/.bashrc; zsh: unklog completion zsh in ~/.zshrc
kubectl unklog completion kubectl       # Krew plugin: kubectl unk, and completion for kubectl unklog / unk
source <(kubectl completion bash)       # (kubectl completes plugins only when its own completion is on)
```

If unklog can't connect (expired login, missing credential plugin, unreachable server, wrong
context…), it says what went wrong and which context, server and kubeconfig it used.

| Flag | |
| --- | --- |
| `-n, --namespace <ns>` | namespace to search (default: all you can read) |
| `--context <name>` | kubeconfig context |
| `--kubeconfig <path>` | kubeconfig file |
| `--tail <lines>` | log lines per container (default 500) |
| `--since <duration>` | only logs newer than e.g. `30s`, `10m`, `2h` |
| `--rules <dir>` | extra issue rules; can be repeated |
| `--once` | look once without the screen, print what is wrong and exit (see below) |
| `-o, --output text\|json` | how `--once` prints; implies `--once` |

**In scripts and CI**, `--once` prints the pods and their containers' states, warning events, the
issues found in logs, events and statuses (with why and what to check), then **OK** or **NOK**:

```
$ unklog --once -n unklog-demo api
unklog unklog-demo/api · ctx staging
pods
  ● api  CrashLoopBackOff · 3 restarts
      ✔ init:migrate         Completed · exit 0
      ✖ app                  CrashLoopBackOff · ↻ 3
      ✔ proxy                running
warnings
  ⚠ BackOff Back-off restarting failed container app in pod api_unklog-demo(0cc9fdf3-…) (×4)
issues
  ✖ Database connection failed  app:4
      ERROR dial tcp 10.0.4.7:5432: connect: connection refused
      why: The application can't reach its database. …
      check: • The database pod is running and its Service has endpoints (kubectl get endpoints)
             • Host and port in the app's config or Secret

NOK  pod api is CrashLoopBackOff · 2 errors: Database connection failed, Container keeps crashing (CrashLoopBackOff)
```

It is **OK** when every pod is healthy, a deployment or statefulset has all its replicas ready, and no
issue of severity error was found; warnings don't make it NOK. The exit status is 0 for OK, 1 for NOK,
and 2 when unklog couldn't look (no match, several matches, no permission…). `-o json` prints the same
as JSON: `ok`, `problems` (why it is NOK), `workload`, `pods` (with each container's `state` and
`level`: `ok`, `warning` or `error`), `warnings` and `issues`; an error as `{"ok": false, "error": "…"}`.

This is what a crash-looping pod looks like:

```
 unklog  prod/api   ● CrashLoopBackOff   ↻ 55   4h   r restart pod
╭──────────────────────────────────────────────────────────────────────────────────────╮
│ PANELS │  1 init:migrate ✓  │  2 app ✖  │  3 proxy ✓  │  e events ●  │  i info ✖     │
╰──────────────────────────────────────────────────────────────────────────────────────╯
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓╭──────────────────────────────────────────╮
┃ 2 app  CrashLoopBackOff · ↻ 55          X┃│ e events  1 warning                     X│
┃ 16:09:43 INFO starting server on :8080   ┃│▌16:10:17 ⚠ BackOff Back-off restarting f…│
┃ 16:09:43 INFO connecting to postgres hos…┃│                                          │
┃▌16:09:46 ERROR dial tcp 10.0.4.7:5432: c…┃│                                          │
┃ 16:09:46 FATAL shutting down             ┃│                                          │
┃          ── restart #55 · Error · exit 1…┃│                                          │
┃▌         waiting: CrashLoopBackOff — bac…┃│                                          │
┃                                          ┃│                                          │
┃                                          ┃│                                          │
┃                                          ┃│                                          │
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛╰──────────────────────────────────────────╯
 ISSUES  ✖ Database connection failed app·prev:3   ✖ Container keeps crashing (CrashLoo…
────────────────────────────────────────────────────────────────────────────────────────
 ↑ ↓ ← → scroll  w a s d move between panels  enter fullscreen  f follow on/off
 1-9 e i open/focus/close panel  / search  ? help  q quit
```

## Features

- **Every container side by side.** Init containers, app containers and events, each in its own
  panel, streaming live. Open, close, fullscreen and move between panels from the keyboard.
- **Previous logs joined in.** A container that restarted shows the logs of its previous run, a
  `── restart #3 · OOMKilled · exit 137 ──` separator, then the current logs.
- **Issues detected and explained.** Image pull errors, OOM kills, crash loops, missing ConfigMaps
  and Secrets, why a pod stays Pending (not enough CPU or memory, node selectors, taints, affinity,
  missing or unbound PersistentVolumeClaims, missing StorageClasses), volume mounts, failing probes,
  database, DNS and TLS errors, and more.
  The triggering line is highlighted, and each issue says why it happens and what to check.
- **Rules you can extend.** Issue detection is driven by plain YAML files: add your own, or override
  the built-in ones.
- **The right panels first.** unklog opens what matters for the pod's state: the failing containers
  of a crashing pod, the unfinished init containers of a pod that is initialising.
- **Pod and workload info.** Node and IPs, QoS class, images, ports, resources, replicas, strategy,
  revision and failing conditions in one panel.
- **Deployments and statefulsets.** Every pod is in the panels menu: open any of them side by side.
- **Find pods by part of their name.** In any namespace, with a picker when several match.
- **Restart a pod, roll out, scale.** Restart the focused pod, rollout-restart or scale a deployment or statefulset. Each asks first.
- **Network diagnostics with kdiag.** `D` opens [kdiag](https://github.com/Soft2-Labs/kdiag) on the
  focused pod, since a crash loop is often a connection problem; unklog comes back when kdiag quits.
- **Files with file2pod.** `F` opens [file2pod](https://github.com/Soft2-Labs/file2pod) on the focused
  container, to look at or fix a config file or copy a dump out; unklog comes back when file2pod quits.
- **Works like kubectl.** Same kubeconfig, contexts and credentials. Only reads, except for a restart or scale you confirm.

## What you see

| Panels opened first | |
| --- | --- |
| healthy pod | the first container |
| failing (crashed, restarted, image or config errors) | the failing containers, plus events if they warn |
| initialising | the init containers that haven't finished |
| starting | the first container and events |
| not ready or not scheduled | the containers that aren't ready, and events |
| deployment or statefulset | one panel of the least healthy pod, and events unless every replica is ready |

The defaults follow the pod until you open or close a panel yourself. The menu bar at the top
lists every panel with its key; the bottom of the screen shows the detected issues and the
essential keys. Press `?` for all keys.

## Keys

| Key | |
| --- | --- |
| `↑` `↓` (`k` `j`) | scroll a line; scrolling up pauses following and shows a scrollbar on the left, and at the top older lines are loaded |
| `←` `→` (`pgup` `pgdn`) | scroll a page |
| `b` | back to the bottom, following again |
| `w` `a` `s` `d`, `tab` | move between panels (in fullscreen: `a` `d` switch panel) |
| `1`–`9`, `e`, `i` | a container panel, the events panel, the info panel: opens it, focuses it if it is open, closes it if it is focused |
| `x` | close the focused panel |
| `enter` | fullscreen the panel; `esc` goes back |
| `f` | follow on / off |
| `/`, `n`, `N` | search (while typing: `tab`/`↓` next match, `shift-tab`/`↑` previous); next / previous match |
| `]`, `[` | jump to the next / previous issue |
| `W`, `t`, `l`, `C` | wrap lines, timestamps, layout (grid, rows, columns), log colours (off by default) |
| `r` | restart the focused panel's pod, and only that pod (the orange `r restart pod` in the header): asks first, then deletes it so its controller starts a new one |
| `D` | diagnose the focused panel's pod's network with [kdiag](https://github.com/Soft2-Labs/kdiag), in the same terminal, on the same cluster; unklog comes back when kdiag quits. kdiag must be on the `PATH` (`npm install -g @soft2labs/kdiag`, or its krew plugin) |
| `F` | the focused panel's container's files with [file2pod](https://github.com/Soft2-Labs/file2pod), beside your own: copy, view, edit; in the same terminal, on the same cluster; unklog comes back when file2pod quits. file2pod must be on the `PATH` (`npm install -g @soft2labs/file2pod`, or its krew plugin) |
| `R`, `S` | deployments and statefulsets: rollout restart (the orange `R rollout` in the header); scale to the number of replicas you type. Both ask first |
| `?`, `q` | help, quit |

## Issue rules

Issues come from rules in YAML files. unklog loads, in this order:

1. the built-in rules in [`rules/`](rules)
2. `~/.config/unklog/rules/*.yaml` (or `$XDG_CONFIG_HOME/unklog/rules`)
3. every `--rules <dir>`

A later rule with the same `id` replaces an earlier one, so you can tune a built-in rule
or add your own patterns (your app's typical failures, for example).

```yaml
- id: image-pull                # unique; reuse an id to override a rule
  title: Image can't be pulled  # shown in the issue bar
  severity: error               # error (default) or warning
  sources: [status, events]     # where to look: logs, events, status (default: all three)
  priority: 0                   # higher is tried first when several rules match a line
  match:                        # regular expressions, case-insensitive
    - ImagePullBackOff|ErrImagePull
    - manifest (for \S+ )?(is )?unknown
  why: The kubelet can't fetch the image.
  check:
    - The image name and tag exist in the registry
    - imagePullSecrets are set on the pod or its service account
```

The sources are:

- **`logs`**: container log lines
- **`events`**: Kubernetes events, as `⚠ <Reason> <message>`
- **`status`**: what the API reports about containers and pods. This covers waiting reasons,
  how the previous run ended (the restart separator, e.g. `OOMKilled · exit 137`), and pod conditions.

Each line gets at most one issue: the first rule that matches, by priority. Generic rules
like `connection-refused` have a low priority, so specific ones like `db-connection` win.

## Development

```sh
git clone https://github.com/Soft2-Labs/unklog.git && cd unklog
npm install
npm run build && node dist/cli.js <query>   # or: npm run dev (tsc --watch)
npm test                                    # unit tests (node:test, no build needed)
```

To try unklog on typical failures, use a local cluster and the example namespace:

```sh
minikube start                              # or: kind create cluster
kubectl apply -f examples/broken.yaml       # crash loop, OOM, bad image, missing Secret, unschedulable…
node dist/cli.js -n unklog-demo api
```

The code is small on purpose. Its only dependencies are `ink`, `react`, `@kubernetes/client-node` and `yaml`.

| Path | |
| --- | --- |
| `src/cli.ts` | flags, finding the target, starting the UI |
| `src/kube.ts` | kubeconfig loading and API clients |
| `src/help.ts` | explaining connection failures |
| `src/targets.ts` | finding pods, deployments and statefulsets by name |
| `src/watch.ts` | live lists of pods, events and workloads |
| `src/logs.ts` | log streams: previous run, restart separator, current logs, reconnects |
| `src/rules.ts` | loading rules and matching lines |
| `src/actions.ts` | restarting pods |
| `src/ui/` | Ink components; `model.ts` and `info.ts` hold the pure logic behind them |
| `packaging/` | .deb/.rpm packages (`build.sh`) and the signed apt/rpm repositories (`repo.sh`) |
| `scripts/bundle.ts` | bundles unklog into one file for the Linux packages |
| `.github/workflows/ci.yml` | build, test, scan, release and publish pipeline |
| `rules/` | built-in issue rules |
| `examples/` | manifests for trying unklog |

## Contributing

Contributions are welcome: bug reports, new issue rules, fixes and features.

- **Report a bug or ask for a feature** by opening an [issue](https://github.com/Soft2-Labs/unklog/issues). For bugs, include the unklog and
  Kubernetes versions, the command you ran, and what you saw (a screenshot helps).
- **Add an issue rule.** Rules for common failures are the easiest and most useful contribution.
  Add it to the matching file in `rules/` and a test case with a real log or event line to
  `src/rules.test.ts`. Keep patterns specific, so they don't match healthy output.
- **Send a pull request.**
  1. Fork the repository and create a branch.
  2. Make your change; keep it small and focused.
  3. Run `npm run build && npm test`, and try it on a cluster (`examples/broken.yaml` helps).
  4. Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org) format (see below).
  5. Describe what changed and why in the pull request.

### Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): description`.
CI checks every commit, and the types decide the next version:

| Type | Use for | Version bump |
| --- | --- | --- |
| `feat` | a new feature | minor (0.**x**.0) |
| `fix` | a bug fix | patch (0.0.**x**) |
| `perf` | a performance improvement | patch |
| `feat!`, `fix!`, or a `BREAKING CHANGE:` footer | an incompatible change | minor before 1.0, major after |
| `docs`, `test`, `refactor`, `build`, `ci`, `chore`, `style`, `revert` | everything else | none |

```text
feat(rules): detect Kafka broker connection failures
fix(logs): keep the scroll position when a container restarts
docs: explain how to override a built-in rule
```

Guidelines:

- Keep the code small and the dependencies few; prefer a short, clear function over a new package.
- Put logic that doesn't need the terminal in plain modules (like `src/ui/model.ts`) and test it.
- unklog only reads from the cluster. Anything that changes the cluster must ask the user first.

## CI and releases

Every push and pull request runs [the pipeline](.github/workflows/ci.yml): commit message check,
build, tests, and a [Trivy](https://trivy.dev) scan for vulnerable dependencies, secrets and
misconfigurations (HIGH and CRITICAL fail the build).

Releases are automated with [release-please](https://github.com/googleapis/release-please):

1. On every push to `main`, release-please opens or updates a **release pull request**. It contains
   the next version, computed from the commit types, and the `CHANGELOG.md` entries.
2. **Merging** that pull request tags the version, creates the GitHub release, publishes the
   package to npm, attaches `.deb` and `.rpm` packages (amd64 and arm64) to the release, and
   updates the signed apt and rpm repositories on GitHub Pages.

The Linux packages bundle unklog into a single file and ship it with an official Node.js runtime,
so they work on systems without Node.js. To build them locally (needs `bun` and `docker`):
`./packaging/build.sh`.

Publishing uses npm [trusted publishing](https://docs.npmjs.com/trusted-publishers): npm trusts
the workflow itself, so no npm token is stored anywhere, and each version gets a provenance statement.

## License

[Apache License 2.0](LICENSE)
