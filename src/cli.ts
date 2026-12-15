#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type Target, type Where, completer, connect, connectionHelp, errorMessage, expandHome, findTargets, kubeconfigSource, parseDuration, spin } from 'k2ools-commons';
import { type Handoff, findKdiag, runKdiag } from './kdiag.ts';
import { classifier, loadRules } from './rules.ts';

const { completeWithin, completion } = completer({
  name: 'unklog',
  aliases: ['unk'],
  flags: ['--namespace', '--context', '--kubeconfig', '--tail', '--since', '--rules', '--help', '--version'],
  kinds: ['deploy/', 'sts/'],
});

/** Set when bundled for the Linux packages, which have no package.json. */
declare const UNKLOG_VERSION: string | undefined;

const USAGE = `unklog: debug a Kubernetes pod at a glance (alias: unk)

Usage
  unklog [flags] <query>
  unklog completion bash|zsh   print shell completion for unklog and unk
  unklog completion kubectl    add kubectl unk, and pod completion for kubectl unklog / unk

  <query> is part of a pod name, or deploy/<name> or sts/<name> for a deployment or
  statefulset. Without -n every namespace is searched. Several matches open a picker.

Examples
  unklog api                  pods whose name contains "api", in any namespace
  unklog -n prod api          the same, in namespace prod
  unklog deploy/api           a deployment (each pod is in the panels menu; R rollout restart, S scale)
  unklog sts/postgres -n data a statefulset

Flags
  -n, --namespace <ns>     namespace to search (default: all you can read)
      --context <name>     kubeconfig context to use
      --kubeconfig <path>  kubeconfig file (default: $KUBECONFIG, then ~/.kube/config)
      --tail <lines>       log lines per container (default 500)
      --since <duration>   only logs newer than this, e.g. 30s, 10m, 2h
      --rules <dir>        extra issue rules (*.yaml); can be repeated
  -h, --help               show this help
  -v, --version            show the version

Press ? inside the viewer for keys.`;

/** Connection details, filled in as they become known, for error messages. */
const where: Where = {};

async function main() {
  const [command, ...words] = process.argv.slice(2);
  if (command === '__complete') return process.stdout.write(await completeWithin(words));
  if (command === 'completion') return console.log(completion(words[0]));

  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      namespace: { type: 'string', short: 'n' },
      context: { type: 'string' },
      kubeconfig: { type: 'string' },
      tail: { type: 'string', default: '500' },
      since: { type: 'string' },
      rules: { type: 'string', multiple: true, default: [] },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.version) {
    const bundled = typeof UNKLOG_VERSION === 'string' ? UNKLOG_VERSION : undefined;
    return console.log(bundled ?? JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  }
  if (values.help || positionals.length !== 1) return console.log(USAGE);

  const query = positionals[0]!;
  const tail = Number(values.tail);
  if (!Number.isInteger(tail) || tail < 0) throw new Error(`invalid --tail "${values.tail}"`);
  const sinceSeconds = values.since ? parseDuration(values.since) : undefined;
  const classify = classifier(loadRules(values.rules));
  const kubeconfig = values.kubeconfig && expandHome(values.kubeconfig);
  Object.assign(where, { source: kubeconfigSource(kubeconfig), context: values.context });
  const kube = connect({ kubeconfig, context: values.context });
  Object.assign(where, { context: kube.context, server: kube.server });

  const targets = await spin(`connecting to ${kube.context}`, findTargets(kube, query, values.namespace));
  if (targets.length === 0) {
    const where = values.namespace ? `namespace "${values.namespace}"` : 'any namespace';
    throw new Error(`nothing matching "${query}" in ${where} (context ${kube.context})`);
  }

  // Load the UI only now, after choosing React's production build (much faster than development).
  process.env.NODE_ENV ??= 'production';
  const [{ createElement }, { render }, { App }] = await Promise.all([import('react'), import('ink'), import('./ui/App.tsx')]);
  // D leaves the screen for kdiag; when kdiag quits, unklog comes back showing the same target.
  let shown = targets;
  let notice: { text: string; color: string } | undefined;
  for (;;) {
    let handoff: (Handoff & { command: string; target: Target }) | undefined;
    const onKdiag = (namespace: string, pod: string, target: Target) => {
      handoff = { namespace, pod, target, context: kube.context, kubeconfig, command: findKdiag()! };
    };
    const app = render(createElement(App, { kube, classify, query, targets: shown, tail, sinceSeconds, onKdiag, notice }), { alternateScreen: true });
    await app.waitUntilExit();
    if (!handoff) break;
    const failed = runKdiag(handoff.command, handoff);
    shown = [handoff.target];
    notice = failed ? { text: failed, color: 'red' } : undefined;
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(connectionHelp(err, where, 'unklog') ?? `unklog: ${errorMessage(err)}`);
  process.exit(1);
});
