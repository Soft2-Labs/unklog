// Write the Krew plugin manifest for a release, for the Soft2-Labs/krew-index custom index:
//   node scripts/krew.ts <tag> <dir>     e.g. node scripts/krew.ts v1.2.3 build/bin > plugins/unklog.yaml
// <dir> holds the release's .sha256 files (see compile.ts); every archive found there becomes a platform.
import { existsSync, readFileSync } from 'node:fs';

const [tag, dir] = process.argv.slice(2);
if (!/^v\d/.test(tag ?? '') || !dir) throw new Error('usage: node scripts/krew.ts <tag> <dir>');
const version = tag.slice(1);

const PLATFORMS: Record<string, { os: string; arch: string }> = {
  'linux-x64': { os: 'linux', arch: 'amd64' },
  'linux-arm64': { os: 'linux', arch: 'arm64' },
  'darwin-x64': { os: 'darwin', arch: 'amd64' },
  'darwin-arm64': { os: 'darwin', arch: 'arm64' },
  'windows-x64': { os: 'windows', arch: 'amd64' },
};

const platforms = Object.entries(PLATFORMS).flatMap(([target, { os, arch }]) => {
  const name = `unklog-${version}-${target}`;
  const archive = `${name}.${os === 'windows' ? 'zip' : 'tar.gz'}`;
  const sumFile = `${dir}/${archive}.sha256`;
  if (!existsSync(sumFile)) return [];
  const sha256 = readFileSync(sumFile, 'utf8').split(/\s/)[0];
  const exe = os === 'windows' ? 'unklog.exe' : 'unklog';
  return [
    `  - selector:
      matchLabels:
        os: ${os}
        arch: ${arch}
    uri: https://github.com/Soft2-Labs/unklog/releases/download/${tag}/${archive}
    sha256: ${sha256}
    files:
    - from: ${name}/${exe}
      to: .
    - from: ${name}/LICENSE
      to: .
    bin: ${exe}`,
  ];
});
if (!platforms.length) throw new Error(`no unklog-${version}-*.sha256 files in ${dir}`);

console.log(`apiVersion: krew.googlecontainertools.github.com/v1alpha2
kind: Plugin
metadata:
  name: unklog
spec:
  version: ${tag}
  homepage: https://unklog.soft2.ai
  shortDescription: Debug pods - logs, previous logs, events, hints
  description: |
    unklog shows every container log of a pod side by side, joins previous
    logs after a restart, lists the pod's events, and points out common
    issues (crash loops, OOM kills, bad images, missing Secrets, unschedulable
    pods). For a Deployment or StatefulSet it shows a grid with one panel per pod.
  platforms:
${platforms.join('\n')}`);
