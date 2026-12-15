import { Component, signal } from '@angular/core';
import pkg from '../../../package.json';

const repo = 'https://github.com/Soft2-Labs/unklog';
const pages = 'https://unklog.soft2.ai';

interface Install {
  id: string;
  label: string;
  note: string;
  /** Optional link at the end of the note. */
  link?: { text: string; href: string };
  command: string;
}

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly version = pkg.version;
  protected readonly description = pkg.description;
  protected readonly repo = repo;

  protected readonly installs: Install[] = [
    {
      id: 'krew',
      label: 'krew',
      note: 'kubectl plugin · Linux, macOS, Windows',
      command: ['kubectl krew index add soft2 https://github.com/Soft2-Labs/krew-index.git', 'kubectl krew install soft2/unklog'].join('\n'),
    },
    { id: 'npm', label: 'npm', note: 'Needs Node.js 22 or newer', command: 'npm install -g unklog' },
    {
      id: 'apt',
      label: 'apt',
      note: 'Debian, Ubuntu · includes its own Node.js',
      command: [
        'sudo install -d -m 0755 /etc/apt/keyrings',
        `curl -fsSL ${pages}/gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/unklog.gpg`,
        `echo "deb [signed-by=/etc/apt/keyrings/unklog.gpg] ${pages}/deb ./" | sudo tee /etc/apt/sources.list.d/unklog.list`,
        'sudo apt update && sudo apt install unklog',
      ].join('\n'),
    },
    {
      id: 'dnf',
      label: 'dnf',
      note: 'Fedora, RHEL, Rocky, AlmaLinux · includes its own Node.js',
      command: [`sudo curl -fsSLo /etc/yum.repos.d/unklog.repo ${pages}/unklog.repo`, 'sudo dnf install unklog'].join(
        '\n',
      ),
    },
    {
      id: 'download',
      label: 'download',
      note: 'Linux, macOS · nothing else to install ·',
      link: { text: 'Windows and all files', href: `${repo}/releases/latest` },
      // Picks the archive for this system: linux or darwin, x64 or arm64.
      command: [
        `v=${pkg.version}; t=$(uname -s | tr A-Z a-z)-$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/')`,
        `curl -fsSL ${repo}/releases/download/v$v/unklog-$v-$t.tar.gz | tar -xz`,
        'sudo install unklog-$v-$t/unklog /usr/local/bin/ && sudo ln -sf unklog /usr/local/bin/unk',
      ].join('\n'),
    },
  ];

  protected readonly features = [
    { title: 'Every container, one screen', text: 'Logs side by side with the pod’s events, for a pod, deployment or statefulset.' },
    { title: 'Restarts included', text: 'Previous logs are joined to the current ones, so the crash is never lost.' },
    { title: 'Tells you what broke', text: 'Common failures are recognised, the telling line highlighted and explained.' },
  ];

  protected readonly selected = signal(this.installs[0]);
  protected readonly copied = signal(false);
  private copyTimer?: ReturnType<typeof setTimeout>;

  protected select(install: Install): void {
    this.selected.set(install);
    this.copied.set(false);
  }

  protected async copy(): Promise<void> {
    await navigator.clipboard.writeText(this.selected().command);
    this.copied.set(true);
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => this.copied.set(false), 1600);
  }
}
